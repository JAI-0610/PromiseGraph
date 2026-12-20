/**
 * Local development server. Runs the SAME router the Lambda uses, with:
 *  - a fixed local user (AUTH_MODE=local; refused inside Lambda),
 *  - JSON-file storage and local-disk uploads (unless configured for AWS),
 *  - extraction jobs run in-process, and the deadline monitor on an interval.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { config } from '../config';
import { buildRouter } from '../http/routes';
import { toErrorResponse } from '../http/router';
import { errorFields, log } from '../lib/logger';
import { runDeadlineMonitor } from '../services/monitor';
import { LocalDiskStorage, getStorage } from '../storage';
import { getAiProvider } from '../ai';
import { getRepository } from '../repo';

const router = buildRouter();
const MAX_BODY = 2_000_000;

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body?: unknown) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-headers': 'authorization, content-type, x-timezone',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

/** Local dev only: allow the configured origin(s) plus any loopback origin (localhost, 127.0.0.1, [::1]). */
function allowedOrigin(origin: string | undefined): string | null {
  if (!origin) return null;
  const configured = config.corsOrigin.split(',').map((o) => o.trim());
  if (configured.includes('*') || configured.includes(origin)) return origin;
  return /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin) ? origin : null;
}

/**
 * Optional: serve the built web app (packages/frontend/dist) from this same server, so the packaged
 * desktop build is a single process on a single port. Set WEB_DIR to enable. API stays under /api.
 */
const WEB_DIR = process.env.WEB_DIR ? resolve(process.env.WEB_DIR) : null;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json',
};

function fileIfExists(p: string): string | null {
  try {
    return statSync(p).isFile() ? p : null;
  } catch {
    return null;
  }
}

/** Returns true when the request was answered with a static file. */
function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string): boolean {
  if (!WEB_DIR || (req.method !== 'GET' && req.method !== 'HEAD')) return false;
  if (pathname === '/api' || pathname.startsWith('/api/') || pathname.startsWith('/local-uploads/')) return false;
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  const candidate = resolve(join(WEB_DIR, rel));
  const inside = candidate === WEB_DIR || candidate.startsWith(WEB_DIR + sep);
  // Real file → serve it; anything else (client-side routes like /app/graph) → index.html.
  const file = (inside && fileIfExists(candidate)) || (extname(rel) ? null : fileIfExists(join(WEB_DIR, 'index.html')));
  if (!file) return false;
  const hashedAsset = file.startsWith(join(WEB_DIR, 'assets') + sep);
  res.writeHead(200, {
    'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
    'cache-control': hashedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') res.end();
  else createReadStream(file).pipe(res);
  return true;
}

const server = createServer(async (req, res) => {
  const requestId = randomUUID();
  const origin = allowedOrigin(req.headers.origin);
  if (origin) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('vary', 'origin');
  }
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (req.method === 'OPTIONS') return send(res, 204);
    if (serveStatic(req, res, url.pathname)) return;

    // Local stand-in for an S3 presigned PUT.
    if (url.pathname.startsWith('/local-uploads/') && req.method === 'PUT') {
      const storage = getStorage();
      if (!(storage instanceof LocalDiskStorage)) return send(res, 404, { error: { code: 'not_found', message: 'Not found' } });
      const key = decodeURIComponent(url.pathname.slice('/local-uploads/'.length));
      if (!key.startsWith(`uploads/${config.localUserId}/`)) return send(res, 403, { error: { code: 'forbidden', message: 'Forbidden' } });
      storage.writeUpload(key, await readBody(req));
      return send(res, 200, { ok: true });
    }

    const raw = await readBody(req);
    let body: unknown;
    if (raw.length) {
      try {
        body = JSON.parse(raw.toString('utf8'));
      } catch {
        return send(res, 400, { error: { code: 'invalid_json', message: 'Request body must be valid JSON' } });
      }
    }
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
    const result = await router.handle({
      method: req.method ?? 'GET',
      path: url.pathname.replace(/^\/api(?=\/)/, ''),
      query: Object.fromEntries(url.searchParams.entries()),
      headers,
      body,
      user: { userId: config.localUserId, email: 'you@localhost', name: null },
      requestId,
    });
    send(res, result.status, result.body);
  } catch (err) {
    const r = toErrorResponse(err, requestId);
    send(res, r.status, r.body);
  }
});

// HOST=127.0.0.1 keeps the server private to this PC (and avoids a Windows Firewall prompt).
const HOST = process.env.HOST || undefined;

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${config.port} is already in use. Close the other program or set PORT to another number.\n`);
  } else {
    console.error('\n  Server failed to start:', err.message, '\n');
  }
  process.exit(1);
});

server.listen(config.port, HOST, () => {
  const ai = getAiProvider();
  log.info('local.server_started', {
    url: `http://localhost:${config.port}`,
    aiProvider: ai.name,
    modelId: ai.modelId,
    storage: getRepository().kind,
    files: getStorage().kind,
  });
  // The packaged desktop launcher prints its own plain-language banner instead.
  if (ai.name === 'local-rules' && !process.env.PROMISEGRAPH_DESKTOP) {
    console.log('\n  ⚠  AI_PROVIDER=local-rules — extraction uses the LOCAL RULE-BASED extractor, not Amazon Bedrock.\n     Set AI_PROVIDER=bedrock (with AWS credentials) to use Bedrock.\n');
  }
});

// Local equivalent of the EventBridge schedule.
const tick = () => runDeadlineMonitor().catch((err) => log.error('monitor.failed', errorFields(err)));
setTimeout(tick, 2_000);
setInterval(tick, 10 * 60_000);
