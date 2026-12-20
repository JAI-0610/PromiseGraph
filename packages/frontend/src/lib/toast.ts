/** Minimal toast store (no dependency). */
export interface ToastItem {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

type Listener = (items: ToastItem[]) => void;
let items: ToastItem[] = [];
const listeners = new Set<Listener>();
let seq = 0;

function push(kind: ToastItem['kind'], message: string) {
  const id = ++seq;
  items = [...items, { id, kind, message }].slice(-4);
  listeners.forEach((l) => l(items));
  setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 3500);
}

export function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  listeners.forEach((l) => l(items));
}

export function subscribe(l: Listener) {
  listeners.add(l);
  l(items);
  return () => {
    listeners.delete(l);
  };
}

export const toast = {
  success: (m: string) => push('success', m),
  error: (m: string) => push('error', m),
  info: (m: string) => push('info', m),
};
