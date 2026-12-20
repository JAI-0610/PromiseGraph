import { randomUUID } from 'node:crypto';

/** Time-sortable, collision-resistant id: base36 millis + random suffix. */
export function newId(prefix = ''): string {
  const time = Date.now().toString(36).padStart(9, '0');
  const rand = randomUUID().replace(/-/g, '').slice(0, 10);
  return `${prefix}${time}${rand}`;
}

export const nowIso = () => new Date().toISOString();
