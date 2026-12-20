export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const badRequest = (message: string, details?: unknown) => new HttpError(400, 'bad_request', message, details);
export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`);
export const unauthorized = () => new HttpError(401, 'unauthorized', 'Authentication required');
export const conflict = (message: string) => new HttpError(409, 'conflict', message);

/** Error raised by an AI provider. Surfaced to the user honestly instead of being replaced by fake output. */
export class AiProviderError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
  }
}
