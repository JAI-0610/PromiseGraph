/**
 * Structured JSON logging. In Lambda, stdout goes to CloudWatch Logs where these
 * fields can be queried with Logs Insights (e.g. `filter event = "extraction.completed"`).
 */
type Level = 'debug' | 'info' | 'warn' | 'error';

function write(level: Level, event: string, fields: Record<string, unknown> = {}) {
  const line = JSON.stringify({ level, event, time: new Date().toISOString(), ...fields });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (event: string, fields?: Record<string, unknown>) => {
    if (process.env.LOG_LEVEL === 'debug') write('debug', event, fields);
  },
  info: (event: string, fields?: Record<string, unknown>) => {
    if (process.env.LOG_LEVEL !== 'warn' && process.env.LOG_LEVEL !== 'error') write('info', event, fields);
  },
  warn: (event: string, fields?: Record<string, unknown>) => write('warn', event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write('error', event, fields),
};

export function errorFields(err: unknown): Record<string, unknown> {
  if (err instanceof Error) return { errorName: err.name, errorMessage: err.message };
  return { errorMessage: String(err) };
}
