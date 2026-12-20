// PromiseGraph desktop launcher (copied into the Windows package as app/launch.mjs).
// Started by "Start PromiseGraph.bat" with the bundled runtime/node.exe. It:
//   1. reuses an already-running PromiseGraph (double-clicking twice just opens the browser),
//   2. otherwise picks a free port (4000, 4001, ...) on 127.0.0.1 only — nothing is exposed to the network,
//   3. starts the bundled server (app/server.mjs) with the web app (app/web) and data in ./data,
//   4. opens the default browser once the server answers.
import { connect, createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const appDir = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(appDir);
const firstPort = Number(process.env.PORT) || 4000;

const line = (s = '') => console.log(s);

/** True only for a running PromiseGraph that also serves the web app (not, e.g., a bare developer API server). */
async function isPromiseGraph(port) {
  try {
    const signal = AbortSignal.timeout(1500);
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal });
    const body = await res.json();
    if (!res.ok || body?.service !== 'promisegraph') return false;
    const page = await fetch(`http://127.0.0.1:${port}/`, { signal });
    await page.body?.cancel();
    return page.ok && (page.headers.get('content-type') ?? '').startsWith('text/html');
  } catch {
    return false;
  }
}

/** True when some program already accepts connections on 127.0.0.1:port (e.g. one bound to all interfaces). */
function somethingListens(port) {
  return new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' });
    const done = (result) => {
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(1000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function isFree(port) {
  // On Windows a 127.0.0.1 bind can succeed even when another program owns the port on all
  // interfaces, so first check whether anything is already answering there.
  if (await somethingListens(port)) return false;
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

function openBrowser(url) {
  try {
    const opts = { detached: true, stdio: 'ignore' };
    if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], opts).unref();
    else if (process.platform === 'darwin') spawn('open', [url], opts).unref();
    else spawn('xdg-open', [url], opts).unref();
  } catch {
    // Not fatal: the address is printed in the window.
  }
}

async function main() {
  if (!existsSync(join(appDir, 'server.mjs')) || !existsSync(join(appDir, 'web', 'index.html'))) {
    line('  PromiseGraph files are missing. Please extract the whole ZIP file again.');
    process.exit(1);
  }

  // 1 + 2: find an existing PromiseGraph or a free port.
  let port = null;
  for (let p = firstPort; p < firstPort + 20; p++) {
    if (await isPromiseGraph(p)) {
      const url = `http://127.0.0.1:${p}`;
      line(`\n  PromiseGraph is already running. Opening ${url} ...\n`);
      if (process.env.NO_BROWSER !== '1') openBrowser(url);
      setTimeout(() => process.exit(0), 4000);
      return;
    }
    if (await isFree(p)) {
      port = p;
      break;
    }
  }
  if (port === null) {
    line(`\n  Could not find a free port between ${firstPort} and ${firstPort + 19}. Close some programs and try again.\n`);
    process.exit(1);
  }

  // 3: configure and start the server in this process.
  // run.bat (project folder) points this at <project>/data so rebuilding the app never touches user data.
  const dataDir = process.env.PROMISEGRAPH_DATA_DIR || join(rootDir, 'data');
  mkdirSync(dataDir, { recursive: true });
  const url = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    PORT: String(port),
    HOST: '127.0.0.1',
    PUBLIC_BASE_URL: url,
    WEB_DIR: join(appDir, 'web'),
    LOCAL_DATA_DIR: dataDir,
    NODE_ENV: 'production',
    PROMISEGRAPH_DESKTOP: '1',
    LOG_LEVEL: process.env.LOG_LEVEL || 'warn',
  });

  line('');
  line('  Starting PromiseGraph ...');
  await import(pathToFileURL(join(appDir, 'server.mjs')).href);

  // 4: wait until it answers, then open the browser.
  const deadline = Date.now() + 30_000;
  while (!(await isPromiseGraph(port))) {
    if (Date.now() > deadline) {
      line('\n  PromiseGraph did not start in time. See the messages above.\n');
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  const provider = process.env.AI_PROVIDER === 'bedrock' ? 'Amazon Bedrock' : 'built-in rules (offline, no AI service)';
  line('');
  line('  ==============================================================');
  line('   PromiseGraph is running.');
  line('');
  line(`   Address:   ${url}`);
  line(`   Your data: ${dataDir}`);
  line(`   Extraction engine: ${provider}`);
  line('');
  line('   Your browser should open by itself. If it does not, copy the');
  line('   address above into Chrome, Edge or Firefox.');
  line('');
  line('   Keep this window open while you use PromiseGraph.');
  line('   To stop PromiseGraph, close this window.');
  line('  ==============================================================');
  line('');
  if (process.env.NO_BROWSER !== '1') openBrowser(url);
}

main().catch((err) => {
  console.error('\n  PromiseGraph could not start:', err?.message ?? err, '\n');
  process.exit(1);
});
