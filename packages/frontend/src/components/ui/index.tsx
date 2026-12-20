import { useEffect, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert, CircleCheck, Cpu, Info, LoaderCircle, X } from 'lucide-react';
import { STATUS_LABELS, type AiProviderName, type EffectiveStatus } from '@promisegraph/shared';
import { avatarColor, initials } from '../../lib/format';
import { dismiss, subscribe, type ToastItem } from '../../lib/toast';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ---------------------------------------------------------------- Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
const variants: Record<Variant, string> = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm shadow-brand-600/20 disabled:bg-brand-300',
  secondary: 'bg-white text-zinc-800 border border-zinc-200 hover:bg-zinc-50 hover:border-zinc-300 shadow-card disabled:text-zinc-400',
  ghost: 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:text-zinc-300',
  subtle: 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200 disabled:text-zinc-400',
  danger: 'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50 disabled:text-rose-300',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; loading?: boolean; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed whitespace-nowrap',
        size === 'sm' ? 'h-7 px-2.5 text-xs' : size === 'lg' ? 'h-11 px-5 text-sm' : 'h-9 px-3.5 text-sm',
        variants[variant],
        className,
      )}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" /> : icon}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- Card
export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cx('rounded-xl border border-zinc-200/80 bg-white shadow-card', className)}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, icon }: { title: ReactNode; subtitle?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-5 py-3.5">
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && <span className="text-zinc-400">{icon}</span>}
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-zinc-900">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

// ---------------------------------------------------------------- Badges
const statusStyles: Record<EffectiveStatus, string> = {
  pending: 'bg-zinc-100 text-zinc-700 ring-zinc-200',
  due_soon: 'bg-amber-50 text-amber-800 ring-amber-200',
  overdue: 'bg-rose-50 text-rose-700 ring-rose-200',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  cancelled: 'bg-zinc-50 text-zinc-400 ring-zinc-200 line-through',
};
const statusDot: Record<EffectiveStatus, string> = {
  pending: 'bg-zinc-400',
  due_soon: 'bg-amber-500',
  overdue: 'bg-rose-500',
  completed: 'bg-emerald-500',
  cancelled: 'bg-zinc-300',
};

export function StatusBadge({ status }: { status: EffectiveStatus }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset', statusStyles[status])}>
      <span className={cx('size-1.5 rounded-full', statusDot[status])} />
      {STATUS_LABELS[status]}
    </span>
  );
}
export const statusColorHex: Record<EffectiveStatus, string> = {
  pending: '#a1a1aa',
  due_soon: '#f59e0b',
  overdue: '#f43f5e',
  completed: '#10b981',
  cancelled: '#d4d4d8',
};

export function Badge({ children, className, color }: { children: ReactNode; className?: string; color?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-600', className)}>
      {color && <span className="size-2 rounded-sm" style={{ background: color }} />}
      {children}
    </span>
  );
}

export function ProviderBadge({ provider, modelId, compact }: { provider: AiProviderName | 'manual' | 'seed'; modelId?: string | null; compact?: boolean }) {
  if (provider === 'bedrock') {
    return (
      <span title={modelId ?? undefined} className="inline-flex items-center gap-1.5 rounded-md bg-orange-50 px-2 py-0.5 text-[11px] font-medium text-orange-800 ring-1 ring-inset ring-orange-200">
        <Cpu className="size-3" /> Amazon Bedrock{!compact && modelId ? <span className="font-mono text-orange-600/80">· {modelId}</span> : null}
      </span>
    );
  }
  if (provider === 'local-rules') {
    return (
      <span title="Local rule-based extractor — not an LLM. Configure Amazon Bedrock for AI extraction." className="inline-flex items-center gap-1.5 rounded-md bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-800 ring-1 ring-inset ring-sky-200">
        <Cpu className="size-3" /> Local rules{!compact && <span className="text-sky-600/80">· not Bedrock</span>}
      </span>
    );
  }
  return <Badge>{provider === 'seed' ? 'Demo data' : 'Manual'}</Badge>;
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        size === 'sm' ? 'size-5 text-[9px]' : size === 'lg' ? 'size-10 text-sm' : 'size-7 text-[11px]',
        avatarColor(name),
      )}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

export function ConfidenceMeter({ value }: { value: number }) {
  const color = value >= 0.8 ? 'bg-emerald-500' : value >= 0.5 ? 'bg-amber-500' : 'bg-rose-500';
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500" title={`Confidence ${Math.round(value * 100)}%`}>
      <span className="h-1.5 w-10 overflow-hidden rounded-full bg-zinc-100">
        <span className={cx('block h-full rounded-full', color)} style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
      {Math.round(value * 100)}%
    </span>
  );
}

// ---------------------------------------------------------------- Form controls
const fieldBase =
  'rounded-lg border border-zinc-200 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 shadow-sm transition focus:border-brand-400 focus:outline-none focus:ring-3 focus:ring-brand-100 disabled:bg-zinc-50';

/** Fields are full-width unless the caller sets its own width (w-auto, w-40, …). */
const width = (className?: string) => (/(^|\s)(w-|max-w-|flex-1)/.test(className ?? '') ? '' : 'w-full');

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(fieldBase, width(className), 'h-9', className)} />;
}
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(fieldBase, width(className), 'py-2.5 leading-relaxed', className)} />;
}
export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(fieldBase, width(className), 'h-9 pr-8 cursor-pointer', className)}>
      {children}
    </select>
  );
}
export function Label({ children, hint, htmlFor }: { children: ReactNode; hint?: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline justify-between text-xs font-medium text-zinc-700">
      {children}
      {hint && <span className="font-normal text-zinc-400">{hint}</span>}
    </label>
  );
}

// ---------------------------------------------------------------- Feedback
export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cx('size-4 animate-spin text-zinc-400', className)} />;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-md bg-zinc-100', className)} />;
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-zinc-100 text-zinc-400">{icon}</div>
      <p className="text-sm font-semibold text-zinc-800">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-zinc-500">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <div className="flex-1">{error instanceof Error ? error.message : 'Something went wrong.'}</div>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Overlays
function useEscape(onClose: () => void) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
}

export function Drawer({ open, onClose, title, children, footer, width = 'max-w-lg' }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: string }) {
  useEscape(onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-zinc-900/20 backdrop-blur-[1px] animate-fade-in" onClick={onClose} />
      <aside className={cx('relative flex h-full w-full flex-col bg-white shadow-pop animate-slide-in', width)}>
        <header className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label="Close">
            <X className="size-4" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex justify-end gap-2 border-t border-zinc-100 px-5 py-3">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEscape(onClose);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-zinc-900/30 animate-fade-in" onClick={onClose} />
      <div className="relative w-full max-w-md rounded-xl bg-white shadow-pop animate-fade-in">
        <div className="px-5 pt-5">
          <h2 className="text-base font-semibold">{title}</h2>
          <div className="mt-2 text-sm text-zinc-600">{children}</div>
        </div>
        <div className="mt-5 flex justify-end gap-2 rounded-b-xl border-t border-zinc-100 bg-zinc-50/60 px-5 py-3">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => subscribe(setItems), []);
  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-3 text-sm shadow-pop animate-fade-in"
        >
          {t.kind === 'success' ? (
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" />
          ) : t.kind === 'error' ? (
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-rose-500" />
          ) : (
            <Info className="mt-0.5 size-4 shrink-0 text-brand-500" />
          )}
          <span className="flex-1 text-zinc-700">{t.message}</span>
          <button onClick={() => dismiss(t.id)} className="text-zinc-300 hover:text-zinc-600" aria-label="Dismiss">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Very small markdown renderer for assistant answers: paragraphs, bullet lists, **bold**, _italic_, `code`. */
export function MiniMarkdown({ text }: { text: string }) {
  const inline = (s: string, key: number) => {
    const parts = s.split(/(\*\*[^*]+\*\*|_[^_]+_|`[^`]+`)/g);
    return (
      <span key={key}>
        {parts.map((p, i) =>
          p.startsWith('**') ? <strong key={i} className="font-semibold text-zinc-900">{p.slice(2, -2)}</strong>
          : p.startsWith('_') && p.endsWith('_') && p.length > 2 ? <em key={i}>{p.slice(1, -1)}</em>
          : p.startsWith('`') ? <code key={i} className="rounded bg-zinc-100 px-1 font-mono text-[12px]">{p.slice(1, -1)}</code>
          : p,
        )}
      </span>
    );
  };
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-zinc-700">
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
          return (
            <ul key={i} className="space-y-1.5">
              {lines.map((l, j) => (
                <li key={j} className="flex gap-2">
                  <span className="mt-2 size-1 shrink-0 rounded-full bg-zinc-400" />
                  {inline(l.replace(/^\s*[-*•]\s+/, ''), j)}
                </li>
              ))}
            </ul>
          );
        }
        return <p key={i}>{lines.map((l, j) => inline(l, j))}</p>;
      })}
    </div>
  );
}
