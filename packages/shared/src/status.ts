import { addDays, daysBetween, weekdayMon0 } from './dates';
import type {
  Commitment,
  CommitmentView,
  DashboardStats,
  EffectiveStatus,
  PersonReliability,
  Project,
  ProjectSummary,
  ScheduleConflict,
} from './types';

export const DEFAULT_DUE_SOON_DAYS = 3;

/**
 * Derive the display status. Completion is never inferred: only a stored `completed`
 * status (set by the user) yields `completed`.
 */
export function effectiveStatus(
  c: Pick<Commitment, 'status' | 'deadline'>,
  today: string,
  dueSoonDays: number = DEFAULT_DUE_SOON_DAYS,
): EffectiveStatus {
  if (c.status === 'completed') return 'completed';
  if (c.status === 'cancelled') return 'cancelled';
  if (!c.deadline) return 'pending';
  const diff = daysBetween(today, c.deadline);
  if (diff < 0) return 'overdue';
  if (diff <= dueSoonDays) return 'due_soon';
  return 'pending';
}

export function toView(c: Commitment, today: string, dueSoonDays: number = DEFAULT_DUE_SOON_DAYS): CommitmentView {
  return {
    ...c,
    effectiveStatus: effectiveStatus(c, today, dueSoonDays),
    daysUntilDue: c.deadline ? daysBetween(today, c.deadline) : null,
  };
}

export function isOpen(s: EffectiveStatus): boolean {
  return s === 'pending' || s === 'due_soon' || s === 'overdue';
}

export function computeStats(views: CommitmentView[]): DashboardStats {
  const stats: DashboardStats = {
    total: views.length,
    pending: 0,
    dueSoon: 0,
    overdue: 0,
    completed: 0,
    cancelled: 0,
    completionRate: 0,
  };
  for (const v of views) {
    switch (v.effectiveStatus) {
      case 'pending':
        stats.pending++;
        break;
      case 'due_soon':
        stats.dueSoon++;
        break;
      case 'overdue':
        stats.overdue++;
        break;
      case 'completed':
        stats.completed++;
        break;
      case 'cancelled':
        stats.cancelled++;
        break;
    }
  }
  const denominator = stats.total - stats.cancelled;
  stats.completionRate = denominator > 0 ? stats.completed / denominator : 0;
  return stats;
}

/** Sort: overdue first (most overdue on top), then by soonest deadline, undated last. */
export function compareByUrgency(a: CommitmentView, b: CommitmentView): number {
  const rank = (v: CommitmentView) =>
    v.effectiveStatus === 'overdue' ? 0 : v.effectiveStatus === 'due_soon' ? 1 : v.effectiveStatus === 'pending' ? 2 : 3;
  const r = rank(a) - rank(b);
  if (r !== 0) return r;
  if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
  if (a.deadline) return -1;
  if (b.deadline) return 1;
  return b.createdAt.localeCompare(a.createdAt);
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function summarizeProjects(projects: Project[], views: CommitmentView[]): ProjectSummary[] {
  return projects.map((p) => {
    const items = views.filter((v) => v.projectId === p.projectId);
    const stats = computeStats(items);
    return {
      ...p,
      total: stats.total,
      open: stats.pending + stats.dueSoon + stats.overdue,
      overdue: stats.overdue,
      dueSoon: stats.dueSoon,
      completed: stats.completed,
      completionRate: stats.completionRate,
      people: [...new Set(items.map((i) => i.person))].sort(),
    };
  });
}

export const STATUS_LABELS: Record<EffectiveStatus, string> = {
  pending: 'Pending',
  due_soon: 'Due soon',
  overdue: 'Overdue',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

/** Deterministic project colour palette (hex) so projects keep their colour across sessions. */
export const PROJECT_COLORS = ['#6366F1', '#0EA5E9', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6', '#F97316'];

export function colorForName(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PROJECT_COLORS[h % PROJECT_COLORS.length];
}

function weekKey(isoDate: string): string {
  return addDays(isoDate, -weekdayMon0(isoDate));
}

function suggestLighterDate(
  deadline: string,
  dayCounts: Map<string, number>,
  weekCounts: Map<string, number>,
): string | null {
  for (let offset = 1; offset <= 10; offset++) {
    const candidate = addDays(deadline, offset);
    if (weekdayMon0(candidate) >= 5) continue; // skip Sat/Sun
    if ((dayCounts.get(candidate) ?? 0) === 0 && (weekCounts.get(weekKey(candidate)) ?? 0) < 3) {
      return candidate;
    }
  }
  for (let offset = 1; offset <= 10; offset++) {
    const candidate = addDays(deadline, offset);
    if (weekdayMon0(candidate) < 5 && (dayCounts.get(candidate) ?? 0) === 0) return candidate;
  }
  return null;
}

/**
 * Detects same-day and weekly commitment overloads for review candidates against existing open commitments
 * and sibling included candidates.
 */
export function detectScheduleConflicts(
  candidates: { candidateId: string; person: string; deadline: string | null; include?: boolean }[],
  existing: CommitmentView[],
): ScheduleConflict[] {
  const dayMap = new Map<string, Map<string, number>>();
  const weekMap = new Map<string, Map<string, number>>();
  const bump = (personKey: string, deadline: string) => {
    const dMap = dayMap.get(personKey) ?? new Map<string, number>();
    dMap.set(deadline, (dMap.get(deadline) ?? 0) + 1);
    dayMap.set(personKey, dMap);

    const wKey = weekKey(deadline);
    const wMap = weekMap.get(personKey) ?? new Map<string, number>();
    wMap.set(wKey, (wMap.get(wKey) ?? 0) + 1);
    weekMap.set(personKey, wMap);
  };

  for (const c of existing) {
    if (!isOpen(c.effectiveStatus) || !c.deadline) continue;
    bump(normalizeName(c.person), c.deadline);
  }
  for (const d of candidates) {
    if (d.include === false || !d.deadline || !d.person.trim()) continue;
    bump(normalizeName(d.person), d.deadline);
  }

  const out: ScheduleConflict[] = [];
  for (const d of candidates) {
    if (d.include === false || !d.deadline || !d.person.trim()) continue;
    const pKey = normalizeName(d.person);
    const dCounts = dayMap.get(pKey) ?? new Map<string, number>();
    const wCounts = weekMap.get(pKey) ?? new Map<string, number>();
    const sameDayCount = dCounts.get(d.deadline) ?? 0;
    const sameWeekCount = wCounts.get(weekKey(d.deadline)) ?? 0;
    if (sameDayCount >= 2 || sameWeekCount >= 4) {
      const kind = sameDayCount >= 2 ? 'same_day' : 'heavy_week';
      const suggestedDeadline = suggestLighterDate(d.deadline, dCounts, wCounts);
      const message =
        kind === 'same_day'
          ? `${d.person} already has ${sameDayCount} open promises due on ${d.deadline}.`
          : `${d.person} has ${sameWeekCount} open promises due that week.`;
      out.push({
        candidateId: d.candidateId,
        person: d.person,
        deadline: d.deadline,
        sameDayCount,
        sameWeekCount,
        kind,
        message,
        suggestedDeadline,
      });
    }
  }
  return out;
}

/** Computes per-person follow-through and timeliness metrics across stored commitments. */
export function summarizeReliability(views: CommitmentView[]): PersonReliability[] {
  const byPerson = new Map<string, { label: string; items: CommitmentView[] }>();
  for (const v of views) {
    const key = normalizeName(v.person);
    const entry = byPerson.get(key) ?? { label: v.person, items: [] };
    entry.items.push(v);
    byPerson.set(key, entry);
  }

  const rows: PersonReliability[] = [];
  for (const { label, items } of byPerson.values()) {
    const stats = computeStats(items);
    let onTimeCompleted = 0;
    let lateCompleted = 0;
    let offsetSum = 0;
    let offsetCount = 0;

    for (const c of items) {
      if (c.status !== 'completed' || !c.deadline) continue;
      const doneDate = (c.completedAt ?? c.updatedAt).slice(0, 10);
      const diff = daysBetween(doneDate, c.deadline); // >0 early, 0 on due date, <0 late
      offsetSum += diff;
      offsetCount++;
      if (diff >= 0) onTimeCompleted++;
      else lateCompleted++;
    }

    rows.push({
      person: label,
      total: stats.total,
      open: stats.pending + stats.dueSoon + stats.overdue,
      overdue: stats.overdue,
      completed: stats.completed,
      cancelled: stats.cancelled,
      onTimeCompleted,
      lateCompleted,
      onTimeRate: offsetCount > 0 ? onTimeCompleted / offsetCount : null,
      avgDaysOffset: offsetCount > 0 ? Math.round((offsetSum / offsetCount) * 10) / 10 : null,
      completionRate: stats.completionRate,
    });
  }

  return rows.sort((a, b) => b.total - a.total || b.completionRate - a.completionRate || a.person.localeCompare(b.person));
}
