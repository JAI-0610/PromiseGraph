import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Braces, CircleCheck, CircleX, Plus, Quote, RotateCcw, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { detectScheduleConflicts, type CommitmentCandidate, type CommitmentView, type Conversation, type ScheduleConflict } from '@promisegraph/shared';
import { api } from '../lib/api';
import { formatDate, formatLongDate } from '../lib/format';
import { qk, useCommitments, useInvalidateAll, useProjects } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Avatar, Badge, Button, Card, CardHeader, ConfidenceMeter, EmptyState, ErrorState, Input, Label, Modal, ProviderBadge, Skeleton, cx } from '../components/ui';
import { CommitmentDrawer, CommitmentRow } from '../components/commitments';

type Draft = CommitmentCandidate & { include: boolean; edited: boolean };

const REASON_LABEL: Record<string, string> = {
  question: 'Question',
  suggestion: 'Suggestion',
  hypothetical: 'Hypothetical',
  conditional: 'Conditional',
  plan: 'Personal plan',
  past: 'Already done',
  other: 'Not a commitment',
};

function Highlighted({ text, highlights }: { text: string; highlights: string[] }) {
  const parts = useMemo(() => {
    const ranges: [number, number][] = [];
    const lower = text.toLowerCase();
    for (const h of highlights) {
      const i = lower.indexOf(h.toLowerCase().trim());
      if (i >= 0) ranges.push([i, i + h.trim().length]);
    }
    ranges.sort((a, b) => a[0] - b[0]);
    const out: { t: string; hl: boolean }[] = [];
    let pos = 0;
    for (const [s, e] of ranges) {
      if (s < pos) continue;
      out.push({ t: text.slice(pos, s), hl: false }, { t: text.slice(s, e), hl: true });
      pos = e;
    }
    out.push({ t: text.slice(pos), hl: false });
    return out;
  }, [text, highlights]);
  return (
    <pre className="whitespace-pre-wrap break-words font-sans text-[13px] leading-relaxed text-zinc-600">
      {parts.map((p, i) => (p.hl ? <mark key={i} className="rounded bg-brand-100/80 px-0.5 text-zinc-900">{p.t}</mark> : <span key={i}>{p.t}</span>))}
    </pre>
  );
}

function Analyzing({ conversation }: { conversation: Conversation }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, 3)), 1200);
    return () => clearInterval(t);
  }, []);
  const steps = [
    conversation.sourceType === 'audio' ? 'Transcribing audio with Amazon Transcribe' : 'Reading the conversation',
    'Identifying who promised what',
    'Resolving deadlines from ' + formatDate(conversation.conversationDate),
    'Validating structured output',
  ];
  return (
    <Card className="p-6">
      <div className="space-y-3">
        {steps.map((s, i) => (
          <div key={s} className={cx('flex items-center gap-3 text-sm transition-opacity', i > step ? 'opacity-30' : 'opacity-100')}>
            {i < step ? <CircleCheck className="size-4 text-emerald-500" /> : <span className={cx('size-4 rounded-full border-2', i === step ? 'animate-pulse border-brand-500' : 'border-zinc-300')} />}
            <span className={i === step ? 'font-medium text-zinc-900' : 'text-zinc-500'}>{s}</span>
          </div>
        ))}
      </div>
      <div className="mt-6 space-y-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-24" />
      </div>
    </Card>
  );
}

function CandidateCard({
  d,
  onChange,
  projects,
  conflict,
}: {
  d: Draft;
  onChange: (d: Draft) => void;
  projects: string[];
  conflict?: ScheduleConflict;
}) {
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...d, [k]: v, edited: true });
  return (
    <div className={cx('rounded-xl border bg-white shadow-card transition', d.include ? 'border-zinc-200' : 'border-dashed border-zinc-200 opacity-60')}>
      <div className="flex items-start gap-3 px-4 pt-4">
        <input
          type="checkbox"
          checked={d.include}
          onChange={(e) => onChange({ ...d, include: e.target.checked })}
          className="mt-2.5 size-4 cursor-pointer rounded accent-brand-600"
          aria-label="Include this commitment"
        />
        <div className="@container min-w-0 flex-1 space-y-3">
          <Input value={d.description} onChange={(e) => set('description', e.target.value)} className="h-10 border-transparent px-2 text-[15px] font-medium shadow-none hover:border-zinc-200" aria-label="Commitment description" />
          <div className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
            <div>
              <Label>Promised by</Label>
              <div className="flex items-center gap-1.5">
                <Avatar name={d.person || '?'} size="sm" />
                <Input value={d.person} onChange={(e) => set('person', e.target.value)} className="h-8" />
              </div>
            </div>
            <div>
              <Label>Promised to</Label>
              <Input value={d.recipient ?? ''} onChange={(e) => set('recipient', e.target.value || null)} placeholder="—" className="h-8" />
            </div>
            <div>
              <Label hint={d.deadlinePhrase ? `“${d.deadlinePhrase}”` : undefined}>Deadline</Label>
              <Input type="date" value={d.deadline ?? ''} onChange={(e) => onChange({ ...d, deadline: e.target.value || null, deadlineSource: 'user', edited: true })} className="h-8" />
            </div>
            <div>
              <Label>Project</Label>
              <Input value={d.project ?? ''} list="review-projects" onChange={(e) => set('project', e.target.value || null)} placeholder="—" className="h-8" />
              <datalist id="review-projects">
                {projects.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3 space-y-2 border-t border-zinc-100 px-4 py-3">
        <div className="flex items-start gap-2 text-[13px]">
          <Quote className="mt-0.5 size-3.5 shrink-0 text-zinc-300" />
          <span className="italic text-zinc-600">{d.sourceText}</span>
          {d.sourceVerified ? (
            <span title="Found verbatim in the conversation" className="ml-auto shrink-0 text-[11px] text-emerald-600">verified</span>
          ) : (
            <span title="Not found verbatim in the conversation" className="ml-auto shrink-0 text-[11px] text-rose-600">unverified</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <ConfidenceMeter value={d.confidence} />
          {d.rationale && <span className="text-[11px] text-zinc-400">{d.rationale}</span>}
          {d.edited && <Badge className="bg-brand-50 text-brand-700">Edited</Badge>}
        </div>
        {d.warnings.length > 0 && (
          <ul className="space-y-1">
            {d.warnings.map((w) => (
              <li key={w} className="flex items-start gap-1.5 text-[12px] text-amber-700">
                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                {w}
              </li>
            ))}
          </ul>
        )}
        {conflict && d.include && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[12px] text-amber-900">
            <span className="flex items-center gap-1.5">
              <TriangleAlert className="size-3.5 shrink-0 text-amber-600" />
              <span>
                <strong>Schedule conflict:</strong> {conflict.message}
              </span>
            </span>
            {conflict.suggestedDeadline && (
              <button
                type="button"
                onClick={() => onChange({ ...d, deadline: conflict.suggestedDeadline, deadlineSource: 'user', edited: true })}
                className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100"
              >
                Shift to {formatDate(conflict.suggestedDeadline)}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SavedView({ conversation, commitments }: { conversation: Conversation; commitments: CommitmentView[] }) {
  const [open, setOpen] = useState<CommitmentView | null>(null);
  return (
    <Card>
      <CardHeader
        title={`${commitments.length} tracked commitment${commitments.length === 1 ? '' : 's'}`}
        subtitle={conversation.isDemo ? 'Demo data — seeded, not AI-extracted' : 'Saved from this conversation'}
        action={
          <Link to="/app/graph" className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:text-brand-700">
            View in graph <ArrowRight className="size-3" />
          </Link>
        }
      />
      {commitments.length ? (
        <div className="divide-y divide-zinc-100">
          {commitments.map((c) => (
            <CommitmentRow key={c.commitmentId} c={c} onOpen={setOpen} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<CircleX className="size-5" />} title="No commitments saved" body="They may have been deleted." />
      )}
      <CommitmentDrawer commitment={open} onClose={() => setOpen(null)} />
    </Card>
  );
}

export function ConversationReview() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const invalidate = useInvalidateAll();
  const { data: projects = [] } = useProjects();
  const { data: existingCommitments = [] } = useCommitments();
  const { data, error, refetch, isLoading } = useQuery({
    queryKey: qk.conversation(id),
    queryFn: () => api.conversation(id),
    refetchInterval: (q) => (q.state.data?.conversation.status === 'analyzing' ? 1200 : false),
  });
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [showJson, setShowJson] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const conversation = data?.conversation;
  const extraction = conversation?.extraction;

  useEffect(() => {
    if (extraction && conversation?.status === 'analyzed' && drafts === null) {
      setDrafts(extraction.candidates.map((c) => ({ ...c, include: c.confidence >= 0.5, edited: false })));
    }
  }, [extraction, conversation?.status, drafts]);

  const save = useMutation({
    mutationFn: () => {
      const chosen = (drafts ?? []).filter((d) => d.include);
      const invalid = chosen.find((d) => !d.person.trim() || !d.description.trim());
      if (invalid) throw new Error('Every included commitment needs a person and a description');
      return api.saveCandidates(
        id,
        chosen.map((d) => ({
          candidateId: d.candidateId,
          person: d.person.trim(),
          recipient: d.recipient?.trim() || null,
          description: d.description.trim(),
          project: d.project?.trim() || null,
          deadline: d.deadline,
          deadlinePhrase: d.deadlinePhrase,
          deadlineSource: d.deadlineSource,
          confidence: d.confidence,
          sourceText: d.sourceText,
        })),
      );
    },
    onSuccess: (saved) => {
      invalidate();
      toast.success(`Saved ${saved.length} commitment${saved.length === 1 ? '' : 's'}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const retry = useMutation({
    mutationFn: () => api.retry(id),
    onSuccess: () => {
      setDrafts(null);
      refetch();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const del = useMutation({
    mutationFn: () => api.deleteConversation(id, true),
    onSuccess: () => {
      invalidate();
      toast.success('Conversation deleted');
      navigate('/app/capture');
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading || !conversation) return <Skeleton className="mx-auto h-96 max-w-6xl" />;

  const included = (drafts ?? []).filter((d) => d.include).length;
  const conflicts = useMemo(
    () => (conversation.status === 'analyzed' && drafts ? detectScheduleConflicts(drafts, existingCommitments) : []),
    [conversation.status, drafts, existingCommitments],
  );
  const conflictById = useMemo(() => new Map(conflicts.map((c) => [c.candidateId, c])), [conflicts]);
  const addManual = () =>
    setDrafts([
      ...(drafts ?? []),
      {
        candidateId: `manual_${Date.now()}`,
        person: '',
        recipient: null,
        description: '',
        project: conversation.defaultProject,
        deadline: null,
        deadlinePhrase: null,
        deadlineSource: 'user',
        status: 'pending',
        confidence: 1,
        sourceText: '',
        sourceVerified: false,
        rationale: 'Added manually',
        warnings: [],
        include: true,
        edited: true,
      },
    ]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link to="/app/capture" className="text-xs font-medium text-zinc-400 hover:text-zinc-600">
            ← Capture
          </Link>
          <h2 className="mt-1 text-xl font-semibold tracking-tight">{conversation.title}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span>{formatLongDate(conversation.conversationDate)}</span>
            <span>·</span>
            <span>{conversation.timezone}</span>
            {conversation.defaultProject && <Badge>{conversation.defaultProject}</Badge>}
            {conversation.isDemo && <Badge>Demo data</Badge>}
            {extraction && <ProviderBadge provider={extraction.provider} modelId={extraction.modelId} />}
            {extraction && <span className="text-zinc-400">{(extraction.durationMs / 1000).toFixed(1)}s</span>}
          </div>
        </div>
        <Button variant="ghost" size="sm" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmDelete(true)}>
          Delete
        </Button>
      </div>

      {extraction?.warnings.map((w) => (
        <div key={w} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" /> {w}
        </div>
      ))}

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          {conversation.status === 'analyzing' && <Analyzing conversation={conversation} />}
          {conversation.status === 'failed' && (
            <Card className="p-5">
              <div className="flex items-start gap-3">
                <CircleX className="mt-0.5 size-5 text-rose-500" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-zinc-900">Extraction failed</p>
                  <p className="mt-1 text-sm text-zinc-600">{conversation.error}</p>
                  <p className="mt-1 text-xs text-zinc-400">No results were generated — nothing has been saved.</p>
                </div>
                <Button icon={<RotateCcw className="size-4" />} loading={retry.isPending} onClick={() => retry.mutate()}>
                  Retry
                </Button>
              </div>
            </Card>
          )}
          {conversation.status === 'saved' && <SavedView conversation={conversation} commitments={data.commitments} />}
          {conversation.status === 'analyzed' && drafts && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-zinc-600">
                  <span className="font-semibold text-zinc-900">{drafts.length}</span> commitment{drafts.length === 1 ? '' : 's'} found. Review and edit before saving.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" icon={<Braces className="size-3.5" />} onClick={() => setShowJson((s) => !s)}>
                    {showJson ? 'Hide JSON' : 'Structured JSON'}
                  </Button>
                  <Button size="sm" icon={<Plus className="size-3.5" />} onClick={addManual}>
                    Add manually
                  </Button>
                </div>
              </div>
              {showJson && (
                <pre className="max-h-96 overflow-auto rounded-xl bg-zinc-950 p-4 font-mono text-[12px] leading-relaxed text-zinc-200">
                  {JSON.stringify(
                    drafts.filter((d) => d.include).map((d) => ({
                      person: d.person,
                      recipient: d.recipient,
                      commitment: d.description,
                      project: d.project,
                      deadline: d.deadline,
                      status: d.status,
                      confidence: d.confidence,
                      source_text: d.sourceText,
                    })),
                    null,
                    2,
                  )}
                </pre>
              )}
              {conflicts.length > 0 && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-medium">
                      {conflicts.length} scheduling conflict{conflicts.length === 1 ? '' : 's'} detected
                    </p>
                    <p className="mt-0.5 text-xs text-amber-800">
                      One or more people already have multiple commitments due on the same day or week. You can shift deadlines inline below.
                    </p>
                  </div>
                </div>
              )}
              {drafts.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={<Sparkles className="size-5" />}
                    title="No commitments found"
                    body="Nothing in this conversation reads as a promise. You can still add one manually."
                    action={<Button icon={<Plus className="size-4" />} onClick={addManual}>Add manually</Button>}
                  />
                </Card>
              ) : (
                drafts.map((d, i) => (
                  <CandidateCard
                    key={d.candidateId}
                    d={d}
                    projects={projects.map((p) => p.name)}
                    conflict={conflictById.get(d.candidateId)}
                    onChange={(nd) => setDrafts(drafts.map((x, j) => (j === i ? nd : x)))}
                  />
                ))
              )}
              <div className="sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white/95 px-4 py-3 shadow-pop backdrop-blur">
                <span className="text-sm text-zinc-600">
                  {included} of {drafts.length} selected
                </span>
                <Button variant="primary" disabled={included === 0} loading={save.isPending} onClick={() => save.mutate()} icon={<CircleCheck className="size-4" />}>
                  Save {included} commitment{included === 1 ? '' : 's'}
                </Button>
              </div>
            </>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Original conversation"
              subtitle={
                conversation.sourceType === 'audio'
                  ? 'Audio transcript'
                  : conversation.sourceType === 'upload'
                    ? 'Uploaded document'
                    : undefined
              }
            />
            <div className="max-h-[420px] overflow-y-auto px-5 py-4">
              <Highlighted
                text={conversation.originalText}
                highlights={(conversation.status === 'saved' ? data.commitments.map((c) => c.sourceText) : (drafts ?? []).filter((d) => d.include).map((d) => d.sourceText)).filter(Boolean)}
              />
            </div>
          </Card>
          {extraction && extraction.ignored.length > 0 && (
            <Card>
              <CardHeader title="Not counted as commitments" subtitle="Statements that looked like promises but aren’t" />
              <ul className="divide-y divide-zinc-100">
                {extraction.ignored.map((s, i) => (
                  <li key={i} className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      <Badge>{REASON_LABEL[s.reason] ?? s.reason}</Badge>
                      {s.speaker && <span className="text-xs font-medium text-zinc-500">{s.speaker}</span>}
                    </div>
                    <p className="mt-1.5 text-[13px] italic text-zinc-600">“{s.text}”</p>
                    {s.explanation && <p className="mt-1 text-[11px] text-zinc-400">{s.explanation}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Modal
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this conversation?"
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)}>Cancel</Button>
            <Button variant="danger" loading={del.isPending} onClick={() => del.mutate()}>
              Delete permanently
            </Button>
          </>
        }
      >
        The conversation{data.commitments.length ? ` and its ${data.commitments.length} saved commitment${data.commitments.length === 1 ? '' : 's'}` : ''} will be permanently deleted.
      </Modal>
    </div>
  );
}
