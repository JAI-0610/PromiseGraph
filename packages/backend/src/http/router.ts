import { ZodError, type z } from 'zod';
import { formatZodError, isValidTimezone } from '@promisegraph/shared';
import { HttpError, badRequest, unauthorized } from '../lib/errors';
import { errorFields, log } from '../lib/logger';
import type { RequestUser } from '../services/core';
import { AiProviderError } from '../lib/errors';

export interface ApiRequest {
  method: string;
  path: string;
  query: Record<string, string | undefined>;
  headers: Record<string, string | undefined>;
  body: unknown;
  user: RequestUser | null;
  requestId: string;
}

export interface ApiResponse {
  status: number;
  body?: unknown;
}

export interface RouteContext {
  req: ApiRequest;
  params: Record<string, string>;
  user: RequestUser;
  /** Client timezone from the X-Timezone header, if valid. */
  tz: string | undefined;
}

type Handler = (ctx: RouteContext) => Promise<ApiResponse | unknown>;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  handler: Handler;
  public: boolean;
}

export class Router {
  private routes: Route[] = [];

  private add(method: string, path: string, handler: Handler, isPublic = false) {
    const keys: string[] = [];
    const pattern = new RegExp(
      '^' + path.replace(/\/:(\w+)/g, (_m, k: string) => { keys.push(k); return '/([^/]+)'; }) + '/?$',
    );
    this.routes.push({ method, pattern, keys, handler, public: isPublic });
  }

  get(path: string, h: Handler, isPublic = false) { this.add('GET', path, h, isPublic); }
  post(path: string, h: Handler) { this.add('POST', path, h); }
  put(path: string, h: Handler) { this.add('PUT', path, h); }
  patch(path: string, h: Handler) { this.add('PATCH', path, h); }
  delete(path: string, h: Handler) { this.add('DELETE', path, h); }

  async handle(req: ApiRequest): Promise<ApiResponse> {
    const started = Date.now();
    let status = 500;
    try {
      const pathMatches = this.routes.filter((r) => r.pattern.test(req.path));
      if (!pathMatches.length) throw new HttpError(404, 'not_found', `No route for ${req.path}`);
      const route = pathMatches.find((r) => r.method === req.method);
      if (!route) throw new HttpError(405, 'method_not_allowed', `${req.method} is not allowed on ${req.path}`);
      if (!route.public && !req.user) throw unauthorized();

      const m = route.pattern.exec(req.path)!;
      const params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
      const tzHeader = req.headers['x-timezone'];
      const tz = tzHeader && isValidTimezone(tzHeader) ? tzHeader : undefined;
      const user = req.user ? { ...req.user, timezoneHint: tz } : req.user!;
      const out = await route.handler({ req, params, user, tz });
      const res: ApiResponse = out && typeof out === 'object' && 'status' in out && typeof (out as ApiResponse).status === 'number' && Object.keys(out).every((k) => k === 'status' || k === 'body')
        ? (out as ApiResponse)
        : { status: 200, body: out };
      status = res.status;
      return res;
    } catch (err) {
      const res = toErrorResponse(err, req.requestId);
      status = res.status;
      return res;
    } finally {
      log.info('http.request', { method: req.method, path: req.path, status, durationMs: Date.now() - started, userId: req.user?.userId, requestId: req.requestId });
    }
  }
}

export function toErrorResponse(err: unknown, requestId: string): ApiResponse {
  if (err instanceof HttpError) {
    return { status: err.status, body: { error: { code: err.code, message: err.message, details: err.details } } };
  }
  if (err instanceof ZodError) {
    return { status: 400, body: { error: { code: 'validation_error', message: 'Invalid request', details: formatZodError(err) } } };
  }
  if (err instanceof AiProviderError) {
    return { status: 502, body: { error: { code: 'ai_provider_error', message: err.message } } };
  }
  log.error('http.unhandled', { requestId, ...errorFields(err) });
  return { status: 500, body: { error: { code: 'internal_error', message: 'Something went wrong. Please try again.', details: { requestId } } } };
}

export function parseBody<S extends z.ZodTypeAny>(schema: S, body: unknown): z.infer<S> {
  if (body === undefined || body === null) throw badRequest('Request body is required');
  return schema.parse(body);
}
