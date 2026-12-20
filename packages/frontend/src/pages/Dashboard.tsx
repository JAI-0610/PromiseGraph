import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight,
  CalendarClock,
  CircleAlert,
  CircleCheck,
  FolderKanban,
  History,
  Inbox,
  ListChecks,
  MessageSquareText,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { addDays, compareByUrgency, computeStats, isOpen, summarizeProjects, summarizeReliability, type Activity, type CommitmentView } from '@promisegraph/shared';
import { api } from '../lib/api';
import { formatDate, formatLongDate, pct, relativeDue, timeAgo, today } from '../lib/format';
import { useActivity, useCommitments, useConversations, useInvalidateAll, useMe, useProjects } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Avatar, Button, Card, CardHeader, EmptyState, ErrorState, Skeleton, cx } from '../components/ui';
import { CommitmentDrawer, CommitmentRow, EMPTY_FILTERS, FilterBar, applyFilters, type FilterState } from '../components/commitments';

function Stat({ label, value, tone, icon, hint, onClick }: { label: string; value: string | number; tone?: string; icon: React.ReactNode; hint?: string; onClick?: () => void }) {
  return (
    <button onClick={onClick} className="group rounded-xl border border-zinc-200/80 bg-white p-4 text-left shadow-card transition hover:border-zinc-300">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-500">{label}</span>
        <span className={cx('text-zinc-300 transition group-hover:text-zinc-400', tone)}>{icon}</span>
      </div>
      <div className={cx('mt-2 text-2xl font-semibold tabular-nums tracking-tight text-zinc-900', tone)}>{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-zinc-400">{hint}</div>}
    </button>
  );
}

const ACTIVITY_DOT: Partial<Record<Activity['action'], string>> = {
  status_changed: 'bg-emerald-500',
  overdue_detected: 'bg-rose-500',
  reminder_due_soon: 'bg-amber-500',
  conversation_analyzed: 'bg-brand-500',
  commitment_created: 'bg-sky-500',
  commitment_deleted: 'bg-zinc-400',
};

function ActivityFeed({ items }: { items: Activity[] }) {
  if (!items.length) return <EmptyState icon={<History className="size-5" />} title="No activity yet" />;
  return (
    <ol className="relative space-y-4 px-5 py-4">
      <span className="absolute bottom-6 left-[23px] top-6 w-px bg-zinc-100" />
      {items.slice(0, 9).map((a) => (
        <li key={a.activityId} className="relative flex gap-3">
          <span className={cx('relative z-10 mt-1.5 size-2 shrink-0 rounded-full ring-4 ring-white', ACTIVITY_DOT[a.action] ?? 'bg-zinc-300')} />
          <div className="min-w-0">
            <p className="text-[13px] leading-snug text-zinc-700">{a.summary}</p>
            <p className="mt-0.5 text-[11px] text-zinc-400">{timeAgo(a.timestamp)}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function UpcomingTimeline({ items, onOpen }: { items: CommitmentView[]; onOpen: (c: CommitmentView) => void }) {
  const t = today();
  const horizon = addDays(t, 14);
  const upcoming = items.filter((c) => isOpen(c.effectiveStatus) && c.deadline && c.deadline >= t && c.deadline <= horizon).sort((a, b) => a.deadline!.localeCompare(b.deadline!));
  if (!upcoming.length)
    return <EmptyState icon={<CalendarClock className="size-5" />} title="Nothing due in the next two weeks" body="Deadlines you capture will appear here." />;
  const groups = new Map<string, CommitmentView[]>();
  for (const c of upcoming) groups.set(c.deadline!, [...(groups.get(c.deadline!) ?? []), c]);
  return (
    <div className="divide-y divide-zinc-100">
      {[...groups.entries()].map(([date, list]) => (
        <div key={date} className="flex gap-4 px-5 py-3">
          <div className="w-20 shrink-0 pt-0.5">
            <p className="text-xs font-semibold text-zinc-800">{formatDate(date)}</p>
            <p className="text-[11px] text-zinc-400">{relativeDue(date).replace('Due ', '')}</p>
          </div>
          <div className="min-w-0 flex-1 space-y-1.5">
            {list.map((c) => (
              <button key={c.commitmentId} onClick={() => onOpen(c)} className="flex w-full items-center gap-2 rounded-md text-left hover:text-brand-700">
                <Avatar name={c.person} size="sm" />
                <span className="truncate text-sm text-zinc-700">{c.description}</span>
                {c.recipient && <span className="shrink-0 text-xs text-zinc-400">→ {c.recipient}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Onboarding() {
  const invalidate = useInvalidateAll();
  const navigate = useNavigate();
  const seed = useMutation({
    mutationFn: api.seedDemo,
    onSuccess: (r) => {
      invalidate();
      toast.success(`Loaded ${r.commitments} demo commitments from ${r.conversations} conversations`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Card className="overflow-hidden">
      <div className="grid gap-8 p-8 md:grid-cols-[1.2fr_1fr] md:p-10">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700">
            <Sparkles className="size-3.5" /> Welcome to PromiseGraph
          </span>
          <h2 className="mt-4 text-2xl font-semibold tracking-tight text-zinc-900">Every promise, in one place.</h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-zinc-600">
            Paste a chat, meeting notes or a transcript. PromiseGraph finds who promised what, to whom and by when — then keeps track so nothing slips.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button variant="primary" size="lg" icon={<MessageSquareText className="size-4" />} onClick={() => navigate('/app/capture')}>
              Capture a conversation
            </Button>
            <Button size="lg" loading={seed.isPending} onClick={() => seed.mutate()}>
              Load demo workspace
            </Button>
          </div>
          <p className="mt-3 text-xs text-zinc-400">Demo data is clearly marked and can be removed from Settings.</p>
        </div>
        <ol className="space-y-4 self-center">
          {[
            ['Capture', 'Paste or upload any conversation.'],
            ['Understand', 'AI extracts commitments, owners and deadlines.'],
            ['Review', 'Confirm or correct before anything is saved.'],
            ['Follow through', 'Track deadlines, explore the graph, ask questions.'],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-[11px] font-semibold text-white">{i + 1}</span>
              <div>
                <p className="text-sm font-medium text-zinc-900">{t}</p>
                <p className="text-sm text-zinc-500">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

export function Dashboard() {
  const navigate = useNavigate();
  const { data: me } = useMe();
  const { data: all, isLoading, error, refetch } = useCommitments();
  const { data: projectRecords = [] } = useProjects();
  const { data: conversations = [] } = useConversations();
  const { data: activity = [] } = useActivity();
  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [open, setOpen] = useState<CommitmentView | null>(null);

  const items = useMemo(() => applyFilters(all ?? [], filters, today()), [all, filters]);
  const stats = useMemo(() => computeStats(items), [items]);
  const reliability = useMemo(() => summarizeReliability(items), [items]);
  const projectSummaries = useMemo(
    () => summarizeProjects(projectRecords, items).filter((p) => p.total > 0).sort((a, b) => b.open - a.open),
    [projectRecords, items],
  );
  const attention = useMemo(() => items.filter((c) => c.effectiveStatus === 'overdue' || c.effectiveStatus === 'due_soon').sort(compareByUrgency), [items]);
  const overdue = attention.filter((c) => c.effectiveStatus === 'overdue');
  const recent = useMemo(() => [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6), [items]);
  const open$ = stats.pending + stats.dueSoon + stats.overdue;
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const go = (q: string) => navigate(`/app/commitments?${q}`);

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-zinc-400">{formatLongDate(today())}</p>
          <h2 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">
            {greeting}
            {me?.settings.displayName ? `, ${me.settings.displayName}` : ''}
          </h2>
          {!isLoading && (all?.length ?? 0) > 0 && (
            <p className="mt-1 text-sm text-zinc-500">
              You're tracking <span className="font-medium text-zinc-800">{open$} open promises</span> across {projectSummaries.length} project{projectSummaries.length === 1 ? '' : 's'}
              {stats.overdue > 0 ? (
                <>
                  {' '}— <span className="font-medium text-rose-600">{stats.overdue} overdue</span>.
                </>
              ) : (
                '. Nothing overdue — nice.'
              )}
            </p>
          )}
        </div>
        {(all?.length ?? 0) > 0 && <FilterBar value={filters} onChange={setFilters} items={all ?? []} show={['person', 'project']} />}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[92px] rounded-xl" />
          ))}
        </div>
      ) : (all?.length ?? 0) === 0 ? (
        <Onboarding />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Total commitments" value={stats.total} icon={<ListChecks className="size-4" />} onClick={() => go('')} />
            <Stat label="Pending" value={stats.pending} icon={<Inbox className="size-4" />} hint="not yet due soon" onClick={() => go('status=pending')} />
            <Stat label="Due soon" value={stats.dueSoon} tone={stats.dueSoon ? 'text-amber-600' : undefined} icon={<CalendarClock className="size-4" />} hint={`within ${me?.settings.dueSoonDays ?? 3} days`} onClick={() => go('status=due_soon')} />
            <Stat label="Overdue" value={stats.overdue} tone={stats.overdue ? 'text-rose-600' : undefined} icon={<CircleAlert className="size-4" />} onClick={() => go('status=overdue')} />
            <Stat label="Completed" value={stats.completed} tone={stats.completed ? 'text-emerald-600' : undefined} icon={<CircleCheck className="size-4" />} onClick={() => go('status=completed')} />
            <Stat label="Completion rate" value={pct(stats.completionRate)} icon={<Target className="size-4" />} hint="completed ÷ not cancelled" />
          </div>

          {overdue.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-gradient-to-r from-rose-50 to-white px-5 py-3.5">
              <CircleAlert className="size-5 text-rose-500" />
              <p className="flex-1 text-sm text-rose-900">
                <span className="font-semibold">{overdue.length} forgotten promise{overdue.length === 1 ? '' : 's'}.</span>{' '}
                The oldest — “{overdue[0].description}” by {overdue[0].person} — is {Math.abs(overdue[0].daysUntilDue ?? 0)} days late.
              </p>
              <Button size="sm" onClick={() => go('status=overdue')}>
                Review overdue
              </Button>
            </div>
          )}

          <div className="grid gap-6 xl:grid-cols-3">
            <div className="space-y-6 xl:col-span-2">
              <Card>
                <CardHeader
                  title="Needs attention"
                  subtitle="Overdue and due-soon promises, most urgent first"
                  icon={<CircleAlert className="size-4" />}
                  action={
                    <Link to="/app/commitments?status=open" className="text-xs font-medium text-brand-600 hover:text-brand-700">
                      All open →
                    </Link>
                  }
                />
                {attention.length ? (
                  <div className="divide-y divide-zinc-100">
                    {attention.slice(0, 7).map((c) => (
                      <CommitmentRow key={c.commitmentId} c={c} onOpen={setOpen} />
                    ))}
                  </div>
                ) : (
                  <EmptyState icon={<CircleCheck className="size-5" />} title="You're all caught up" body="Nothing is overdue or due in the next few days." />
                )}
              </Card>

              <div className="grid gap-6 lg:grid-cols-2">
                <Card>
                  <CardHeader title="Upcoming deadlines" subtitle="Next 14 days" icon={<CalendarClock className="size-4" />} />
                  <UpcomingTimeline items={items} onOpen={setOpen} />
                </Card>
                <Card>
                  <CardHeader title="Recently captured" icon={<MessageSquareText className="size-4" />} />
                  <div className="divide-y divide-zinc-100">
                    {recent.map((c) => (
                      <CommitmentRow key={c.commitmentId} c={c} onOpen={setOpen} compact />
                    ))}
                  </div>
                </Card>
              </div>

              {reliability.length > 0 && (
                <Card>
                  <CardHeader
                    title="Reliability & follow-through"
                    subtitle="Completion rate, overdue count, and average timeliness per person"
                    icon={<TrendingUp className="size-4" />}
                  />
                  <div className="divide-y divide-zinc-100">
                    {reliability.slice(0, 6).map((r) => (
                      <button
                        key={r.person}
                        onClick={() => go(`person=${encodeURIComponent(r.person)}`)}
                        className="flex w-full items-center gap-4 px-5 py-3 text-left hover:bg-zinc-50"
                      >
                        <Avatar name={r.person} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-medium text-zinc-900">{r.person}</span>
                            <span className="text-xs font-medium tabular-nums text-zinc-700">{pct(r.completionRate)} kept</span>
                          </div>
                          <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-zinc-100">
                            <span className="bg-emerald-500" style={{ width: `${(r.completed / Math.max(1, r.total)) * 100}%` }} />
                            <span className="bg-rose-400" style={{ width: `${(r.overdue / Math.max(1, r.total)) * 100}%` }} />
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-zinc-400">
                            <span>{r.completed}/{r.total} completed</span>
                            <span>{r.open} open</span>
                            {r.overdue > 0 && <span className="text-rose-600">{r.overdue} overdue</span>}
                            {r.onTimeRate !== null && <span>{pct(r.onTimeRate)} on-time</span>}
                            {r.avgDaysOffset !== null && (
                              <span className={r.avgDaysOffset >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                                {r.avgDaysOffset > 0
                                  ? `${r.avgDaysOffset}d early avg`
                                  : r.avgDaysOffset < 0
                                    ? `${Math.abs(r.avgDaysOffset)}d late avg`
                                    : 'on due date'}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </Card>
              )}
            </div>

            <div className="space-y-6">
              <Card>
                <CardHeader
                  title="Projects"
                  icon={<FolderKanban className="size-4" />}
                  action={
                    <Link to="/app/projects" className="text-xs font-medium text-brand-600 hover:text-brand-700">
                      Manage →
                    </Link>
                  }
                />
                {projectSummaries.length ? (
                  <ul className="divide-y divide-zinc-100">
                    {projectSummaries.slice(0, 6).map((p) => (
                      <li key={p.projectId}>
                        <button onClick={() => go(`project=${encodeURIComponent(p.name)}`)} className="w-full px-5 py-3 text-left hover:bg-zinc-50">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-2 text-sm font-medium text-zinc-800">
                              <span className="size-2.5 rounded-sm" style={{ background: p.color }} />
                              {p.name}
                            </span>
                            <span className="text-xs tabular-nums text-zinc-500">
                              {p.completed}/{p.total} kept
                            </span>
                          </div>
                          <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-zinc-100">
                            <span className="bg-emerald-500" style={{ width: `${(p.completed / Math.max(1, p.total)) * 100}%` }} />
                            <span className="bg-rose-400" style={{ width: `${(p.overdue / Math.max(1, p.total)) * 100}%` }} />
                            <span className="bg-amber-400" style={{ width: `${(p.dueSoon / Math.max(1, p.total)) * 100}%` }} />
                          </div>
                          <div className="mt-1.5 flex gap-3 text-[11px] text-zinc-400">
                            <span>{p.open} open</span>
                            {p.overdue > 0 && <span className="text-rose-500">{p.overdue} overdue</span>}
                            <span className="ml-auto flex -space-x-1">
                              {p.people.slice(0, 4).map((n) => (
                                <Avatar key={n} name={n} size="sm" />
                              ))}
                            </span>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState icon={<FolderKanban className="size-5" />} title="No projects yet" />
                )}
              </Card>
              <Card>
                <CardHeader title="Activity" icon={<History className="size-4" />} />
                <ActivityFeed items={activity} />
              </Card>
              {conversations.length > 0 && (
                <Card>
                  <CardHeader title="Sources" subtitle={`${conversations.length} conversation${conversations.length === 1 ? '' : 's'}`} icon={<MessageSquareText className="size-4" />} />
                  <ul className="divide-y divide-zinc-100">
                    {conversations.slice(0, 4).map((c) => (
                      <li key={c.conversationId}>
                        <Link to={`/app/conversations/${c.conversationId}`} className="flex items-center justify-between px-5 py-2.5 text-sm hover:bg-zinc-50">
                          <span className="truncate text-zinc-700">{c.title}</span>
                          <ArrowRight className="size-3.5 shrink-0 text-zinc-300" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          </div>
        </>
      )}
      <CommitmentDrawer commitment={open} onClose={() => setOpen(null)} />
    </div>
  );
}
