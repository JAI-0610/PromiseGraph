import { daysBetween, parseIso, todayInTimezone } from '@promisegraph/shared';
import { browserTimezone } from './api';

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const longFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const today = () => todayInTimezone(browserTimezone);

export function formatDate(iso: string | null | undefined): string {
  return iso ? dateFmt.format(parseIso(iso)) : 'No deadline';
}

export function formatLongDate(iso: string): string {
  return longFmt.format(parseIso(iso));
}

export function relativeDue(iso: string | null, ref: string = today()): string {
  if (!iso) return 'No deadline';
  const d = daysBetween(ref, iso);
  if (d === 0) return 'Due today';
  if (d === 1) return 'Due tomorrow';
  if (d === -1) return '1 day overdue';
  if (d < 0) return `${-d} days overdue`;
  if (d < 7) return `Due in ${d} days`;
  if (d < 14) return 'Due next week';
  return `Due in ${Math.round(d / 7)} weeks`;
}

export function timeAgo(isoDateTime: string): string {
  const diff = (Date.now() - new Date(isoDateTime).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return new Date(isoDateTime).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

const AVATAR_COLORS = ['bg-indigo-100 text-indigo-700', 'bg-sky-100 text-sky-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-800', 'bg-pink-100 text-pink-700', 'bg-violet-100 text-violet-700', 'bg-teal-100 text-teal-700', 'bg-orange-100 text-orange-700'];
export function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

export const pct = (n: number) => `${Math.round(n * 100)}%`;
