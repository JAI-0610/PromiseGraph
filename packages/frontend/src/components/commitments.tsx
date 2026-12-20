import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Ban, CalendarPlus, Check, Copy, Mail, Quote, RotateCcw, Send, Sparkles, Trash2 } from 'lucide-react';
import type { CommitmentView, FollowUpChannel, FollowUpDraft, FollowUpTone, StoredStatus } from '@promisegraph/shared';
import { api } from '../lib/api';
import { downloadCommitmentsIcs } from '../lib/calendar';
import { formatDate, formatLongDate, relativeDue } from '../lib/format';
import { useInvalidateAll, useProjects, useSetStatus } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Avatar, Badge, Button, ConfidenceMeter, Drawer, Input, Label, Modal, ProviderBadge, Select, StatusBadge, Textarea, cx } from './ui';

export function CompleteToggle({ c }: { c: CommitmentView }) {
  const setStatus = useSetStatus();
  const done = c.status === 'completed';
  const disabled = c.status === 'cancelled' || setStatus.isPending;
  return (
    <button
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        setStatus.mutate({ id: c.commitmentId, status: done ? 'pending' : 'completed' });
      }}
      title={done ? 'Reopen' : 'Mark as completed'}
      aria-label={done ? 'Reopen commitment' : 'Mark commitment as completed'}
      className={cx(
        'flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-all',
        done ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-zinc-300 text-transparent hover:border-emerald-500 hover:text-emerald-500',
        disabled && 'opacity-40',
      )}
    >
      <Check className="size-3" strokeWidth={3} />
    </button>
  );
}

export function DueLabel({ c }: { c: CommitmentView }) {
  if (!c.deadline) return <span className="text-xs text-zinc-400">No deadline</span>;
  const tone =
    c.effectiveStatus === 'overdue' ? 'text-rose-600 font-medium' : c.effectiveStatus === 'due_soon' ? 'text-amber-700 font-medium' : 'text-zinc-500';
  return (
    <span className={cx('text-xs whitespace-nowrap', tone)} title={formatLongDate(c.deadline)}>
      {c.status === 'completed' || c.status === 'cancelled' ? formatDate(c.deadline) : `${formatDate(c.deadline)} · ${relativeDue(c.deadline)}`}
    </span>
  );
}

export function People({ c }: { c: CommitmentView }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-600">
      <Avatar name={c.person} size="sm" />
      <span className="font-medium text-zinc-800">{c.person}</span>
      {c.recipient && (
        <>
          <ArrowRight className="size-3 text-zinc-300" />
          <span>{c.recipient}</span>
        </>
      )}
    </span>
  );
}

export function CommitmentRow({ c, onOpen, compact }: { c: CommitmentView; onOpen?: (c: CommitmentView) => void; compact?: boolean }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen?.(c)}
      onKeyDown={(e) => e.key === 'Enter' && onOpen?.(c)}
      className={cx(
        'group flex cursor-pointer items-center gap-3 px-4 transition-colors hover:bg-zinc-50/80',
        compact ? 'py-2.5' : 'py-3',
        c.effectiveStatus === 'overdue' && 'bg-rose-50/30',
      )}
    >
      <CompleteToggle c={c} />
      <div className="min-w-0 flex-1">
        <p className={cx(compact ? 'line-clamp-2 leading-snug' : 'truncate', 'text-sm text-zinc-900', (c.status === 'completed' || c.status === 'cancelled') && 'text-zinc-400 line-through')}>
          {c.description}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <People c={c} />
          {!compact && c.project && <Badge>{c.project}</Badge>}
          {compact && <DueLabel c={c} />}
        </div>
      </div>
      {compact ? (
        <StatusBadge status={c.effectiveStatus} />
      ) : (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <StatusBadge status={c.effectiveStatus} />
          <DueLabel c={c} />
        </div>
      )}
    </div>
  );
}

/** Drawer for inspecting and editing a commitment. */
export function CommitmentDrawer({ commitment, onClose }: { commitment: CommitmentView | null; onClose: () => void }) {
  const invalidate = useInvalidateAll();
  const { data: projects = [] } = useProjects();
  const [form, setForm] = useState({ person: '', recipient: '', description: '', project: '', deadline: '' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [tone, setTone] = useState<FollowUpTone>('polite');
  const [channel, setChannel] = useState<FollowUpChannel>('chat');
  const [followUp, setFollowUp] = useState<FollowUpDraft | null>(null);
  const [draftMessage, setDraftMessage] = useState('');

  useEffect(() => {
    if (commitment) {
      setForm({
        person: commitment.person,
        recipient: commitment.recipient ?? '',
        description: commitment.description,
        project: commitment.project ?? '',
        deadline: commitment.deadline ?? '',
      });
      setFollowUp(null);
      setDraftMessage('');
    }
  }, [commitment]);

  const generateFollowUp = useMutation({
    mutationFn: () => api.draftFollowUp(commitment!.commitmentId, { tone, channel }),
    onSuccess: (d) => {
      setFollowUp(d);
      setDraftMessage(d.message);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const save = useMutation({
    mutationFn: () =>
      api.updateCommitment(commitment!.commitmentId, {
        person: form.person.trim(),
        recipient: form.recipient.trim() || null,
        description: form.description.trim(),
        project: form.project.trim() || null,
        deadline: form.deadline || null,
      }),
    onSuccess: () => {
      invalidate();
      toast.success('Commitment updated');
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const status = useMutation({
    mutationFn: (s: StoredStatus) => api.updateCommitment(commitment!.commitmentId, { status: s }),
    onSuccess: (c) => {
      invalidate();
      toast.success(c.status === 'completed' ? 'Marked completed' : c.status === 'cancelled' ? 'Cancelled' : 'Reopened');
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: () => api.deleteCommitment(commitment!.commitmentId),
    onSuccess: () => {
      invalidate();
      toast.success('Commitment deleted');
      setConfirmDelete(false);
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const c = commitment;
  const dirty =
    c &&
    (form.person !== c.person ||
      form.recipient !== (c.recipient ?? '') ||
      form.description !== c.description ||
      form.project !== (c.project ?? '') ||
      form.deadline !== (c.deadline ?? ''));

  return (
    <>
      <Drawer
        open={Boolean(c)}
        onClose={onClose}
        title="Commitment"
        footer={
          c && (
            <>
              <Button variant="ghost" className="mr-auto text-rose-600 hover:bg-rose-50 hover:text-rose-700" icon={<Trash2 className="size-4" />} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
              <Button onClick={onClose}>Close</Button>
              <Button variant="primary" disabled={!dirty || !form.person.trim() || !form.description.trim()} loading={save.isPending} onClick={() => save.mutate()}>
                Save changes
              </Button>
            </>
          )
        }
      >
        {c && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={c.effectiveStatus} />
              <ProviderBadge provider={c.provider} compact />
              {c.provider !== 'manual' && <ConfidenceMeter value={c.confidence} />}
            </div>

            <div className="flex flex-wrap gap-2">
              {c.status !== 'completed' && c.status !== 'cancelled' && (
                <Button variant="primary" size="sm" icon={<Check className="size-3.5" />} loading={status.isPending} onClick={() => status.mutate('completed')}>
                  Mark completed
                </Button>
              )}
              {c.status !== 'pending' && (
                <Button size="sm" icon={<RotateCcw className="size-3.5" />} onClick={() => status.mutate('pending')}>
                  Reopen
                </Button>
              )}
              {c.status === 'pending' && (
                <Button size="sm" variant="ghost" icon={<Ban className="size-3.5" />} onClick={() => status.mutate('cancelled')}>
                  Cancel commitment
                </Button>
              )}
              {c.deadline && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<CalendarPlus className="size-3.5" />}
                  onClick={() => {
                    downloadCommitmentsIcs([c], `promise-${c.commitmentId}.ics`);
                    toast.success('Calendar event downloaded');
                  }}
                >
                  Export .ics
                </Button>
              )}
            </div>

            {c.sourceText && (
              <figure className="rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3">
                <figcaption className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-zinc-400">
                  <Quote className="size-3" /> Original statement
                </figcaption>
                <blockquote className="text-sm italic leading-relaxed text-zinc-700">“{c.sourceText}”</blockquote>
                {c.conversationId && (
                  <Link to={`/app/conversations/${c.conversationId}`} className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
                    View source conversation <ArrowRight className="size-3" />
                  </Link>
                )}
              </figure>
            )}

            <div className="grid gap-4">
              <div>
                <Label htmlFor="cd-desc">Commitment</Label>
                <Input id="cd-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="cd-person">Promised by</Label>
                  <Input id="cd-person" value={form.person} onChange={(e) => setForm({ ...form, person: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="cd-recipient" hint="optional">Promised to</Label>
                  <Input id="cd-recipient" value={form.recipient} onChange={(e) => setForm({ ...form, recipient: e.target.value })} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="cd-deadline" hint={c.deadlinePhrase ? `“${c.deadlinePhrase}”` : undefined}>Deadline</Label>
                  <Input id="cd-deadline" type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor="cd-project">Project</Label>
                  <Input id="cd-project" list="cd-projects" value={form.project} onChange={(e) => setForm({ ...form, project: e.target.value })} placeholder="None" />
                  <datalist id="cd-projects">
                    {projects.map((p) => (
                      <option key={p.projectId} value={p.name} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-3 border-t border-zinc-100 pt-4 text-xs">
              <div>
                <dt className="text-zinc-400">Created</dt>
                <dd className="mt-0.5 text-zinc-700">{new Date(c.createdAt).toLocaleString()}</dd>
              </div>
              {c.completedAt && (
                <div>
                  <dt className="text-zinc-400">Completed</dt>
                  <dd className="mt-0.5 text-zinc-700">{new Date(c.completedAt).toLocaleString()}</dd>
                </div>
              )}
              <div>
                <dt className="text-zinc-400">Deadline source</dt>
                <dd className="mt-0.5 text-zinc-700">
                  {{ rule: 'Resolved from text', model: 'AI model', user: 'Set by you', none: '—' }[c.deadlineSource]}
                </dd>
              </div>
            </dl>

            {c.status === 'pending' && (
              <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                      <Send className="size-3.5 text-brand-600" /> Follow-up nudge
                    </p>
                    <p className="text-[11px] text-zinc-500">Draft a context-aware check-in message from this commitment.</p>
                  </div>
                  {followUp && <ProviderBadge provider={followUp.provider} modelId={followUp.modelId} compact />}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={tone} onChange={(e) => setTone(e.target.value as FollowUpTone)} className="h-8 w-auto text-xs" aria-label="Follow-up tone">
                    <option value="polite">Tone: Polite</option>
                    <option value="friendly">Tone: Friendly</option>
                    <option value="direct">Tone: Direct</option>
                  </Select>
                  <Select value={channel} onChange={(e) => setChannel(e.target.value as FollowUpChannel)} className="h-8 w-auto text-xs" aria-label="Follow-up channel">
                    <option value="chat">Channel: Chat</option>
                    <option value="email">Channel: Email</option>
                  </Select>
                  <Button size="sm" variant="primary" icon={<Sparkles className="size-3.5" />} loading={generateFollowUp.isPending} onClick={() => generateFollowUp.mutate()}>
                    {followUp ? 'Regenerate' : 'Draft follow-up'}
                  </Button>
                </div>
                {followUp && (
                  <div className="space-y-2 pt-1">
                    {channel === 'email' && (
                      <p className="text-xs text-zinc-600">
                        <span className="font-medium text-zinc-800">Subject:</span> {followUp.subject}
                      </p>
                    )}
                    <Textarea rows={4} value={draftMessage} onChange={(e) => setDraftMessage(e.target.value)} className="bg-white text-xs leading-relaxed" />
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        icon={<Copy className="size-3.5" />}
                        onClick={() => {
                          navigator.clipboard.writeText(channel === 'email' ? `Subject: ${followUp.subject}\n\n${draftMessage}` : draftMessage);
                          toast.success('Copied follow-up draft');
                        }}
                      >
                        Copy
                      </Button>
                      <a
                        href={`mailto:?subject=${encodeURIComponent(followUp.subject)}&body=${encodeURIComponent(draftMessage)}`}
                        className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                      >
                        <Mail className="size-3.5" /> Open in email
                      </a>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Drawer>
      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this commitment?"
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Keep it</Button>
            <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
              Delete permanently
            </Button>
          </>
        }
      >
        “{c?.description}” will be removed permanently. If the promise was kept, mark it completed instead so it counts toward your completion rate.
      </Modal>
    </>
  );
}

export interface FilterState {
  status: string;
  person: string;
  project: string;
  conversation: string;
  deadline: string;
  q: string;
}
export const EMPTY_FILTERS: FilterState = { status: '', person: '', project: '', conversation: '', deadline: '', q: '' };

/** Client-side filtering shared by the dashboard, commitments list and graph. */
export function applyFilters(items: CommitmentView[], f: FilterState, todayIso: string): CommitmentView[] {
  const q = f.q.trim().toLowerCase();
  return items.filter((c) => {
    if (f.status === 'open' && !['pending', 'due_soon', 'overdue'].includes(c.effectiveStatus)) return false;
    if (f.status && f.status !== 'open' && c.effectiveStatus !== f.status) return false;
    if (f.person && c.person !== f.person && c.recipient !== f.person) return false;
    if (f.project && (c.project ?? '__none') !== f.project) return false;
    if (f.conversation && c.conversationId !== f.conversation) return false;
    if (f.deadline) {
      const d = c.daysUntilDue;
      if (f.deadline === 'none' && c.deadline) return false;
      if (f.deadline === 'overdue' && !(d !== null && d < 0)) return false;
      if (f.deadline === 'today' && d !== 0) return false;
      if (f.deadline === 'week' && !(d !== null && d >= 0 && d <= 7)) return false;
      if (f.deadline === 'month' && !(d !== null && d >= 0 && d <= 31)) return false;
      if (f.deadline === 'later' && !(d !== null && d > 31)) return false;
    }
    if (q && !`${c.description} ${c.person} ${c.recipient ?? ''} ${c.project ?? ''} ${c.sourceText}`.toLowerCase().includes(q)) return false;
    void todayIso;
    return true;
  });
}

export function FilterBar({
  value,
  onChange,
  items,
  conversations,
  show = ['status', 'person', 'project', 'deadline', 'conversation'],
}: {
  value: FilterState;
  onChange: (f: FilterState) => void;
  items: CommitmentView[];
  conversations?: { conversationId: string; title: string }[];
  show?: (keyof FilterState)[];
}) {
  const people = [...new Set(items.flatMap((c) => [c.person, c.recipient]).filter(Boolean) as string[])].sort();
  const projects = [...new Set(items.map((c) => c.project).filter(Boolean) as string[])].sort();
  const set = (k: keyof FilterState) => (e: React.ChangeEvent<HTMLSelectElement>) => onChange({ ...value, [k]: e.target.value });
  const active = Object.entries(value).some(([k, v]) => v && show.includes(k as keyof FilterState));
  return (
    <div className="flex flex-wrap items-center gap-2">
      {show.includes('status') && (
        <Select value={value.status} onChange={set('status')} className="w-auto min-w-32" aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="overdue">Overdue</option>
          <option value="due_soon">Due soon</option>
          <option value="pending">Pending</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </Select>
      )}
      {show.includes('person') && (
        <Select value={value.person} onChange={set('person')} className="w-auto min-w-32" aria-label="Filter by person">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </Select>
      )}
      {show.includes('project') && (
        <Select value={value.project} onChange={set('project')} className="w-auto min-w-32" aria-label="Filter by project">
          <option value="">All projects</option>
          {projects.map((p) => (
            <option key={p}>{p}</option>
          ))}
          <option value="__none">No project</option>
        </Select>
      )}
      {show.includes('deadline') && (
        <Select value={value.deadline} onChange={set('deadline')} className="w-auto min-w-32" aria-label="Filter by deadline">
          <option value="">Any deadline</option>
          <option value="overdue">Past due</option>
          <option value="today">Due today</option>
          <option value="week">Next 7 days</option>
          <option value="month">Next 31 days</option>
          <option value="later">Later</option>
          <option value="none">No deadline</option>
        </Select>
      )}
      {show.includes('conversation') && conversations && conversations.length > 0 && (
        <Select value={value.conversation} onChange={set('conversation')} className="w-auto min-w-40 max-w-56" aria-label="Filter by source conversation">
          <option value="">All conversations</option>
          {conversations.map((c) => (
            <option key={c.conversationId} value={c.conversationId}>
              {c.title}
            </option>
          ))}
        </Select>
      )}
      {active && (
        <Button variant="ghost" size="sm" onClick={() => onChange({ ...EMPTY_FILTERS, q: value.q })}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
