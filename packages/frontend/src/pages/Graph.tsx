import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowRight, CalendarClock, CircleAlert, FolderKanban, Network, User, X } from 'lucide-react';
import { STATUS_LABELS, isOpen, type CommitmentView, type EffectiveStatus } from '@promisegraph/shared';
import { useCommitments, useConversations, useProjects } from '../lib/hooks';
import { formatDate, relativeDue, today } from '../lib/format';
import { Avatar, Button, Card, EmptyState, ErrorState, Skeleton, StatusBadge, cx, statusColorHex } from '../components/ui';
import { CommitmentDrawer, CommitmentRow, CompleteToggle, EMPTY_FILTERS, FilterBar, applyFilters, type FilterState } from '../components/commitments';
import { Link } from 'react-router-dom';

// ------------------------------------------------------------------ node data
type PersonData = { kind: 'person'; name: string; made: number; received: number; open: number; overdue: number; dim?: boolean; selected?: boolean };
type CommitData = { kind: 'commitment'; c: CommitmentView; dim?: boolean; selected?: boolean };
type ProjectData = { kind: 'project'; name: string; color: string; open: number; overdue: number; total: number; dim?: boolean; selected?: boolean };
type BucketData = { kind: 'bucket'; key: Bucket; label: string; count: number; dim?: boolean; selected?: boolean };
type AnyData = PersonData | CommitData | ProjectData | BucketData;

type Bucket = 'overdue' | 'this_week' | 'next_week' | 'later' | 'none' | 'closed';
const BUCKETS: { key: Bucket; label: string }[] = [
  { key: 'overdue', label: 'Overdue' },
  { key: 'this_week', label: 'Due within 7 days' },
  { key: 'next_week', label: 'Due in 8–14 days' },
  { key: 'later', label: 'Due later' },
  { key: 'none', label: 'No deadline' },
  { key: 'closed', label: 'Closed' },
];
function bucketOf(c: CommitmentView): Bucket {
  if (!isOpen(c.effectiveStatus)) return 'closed';
  if (c.daysUntilDue === null) return 'none';
  if (c.daysUntilDue < 0) return 'overdue';
  if (c.daysUntilDue <= 7) return 'this_week';
  if (c.daysUntilDue <= 14) return 'next_week';
  return 'later';
}

const handle = '!size-2 !border-0 !bg-zinc-300';

const PersonNode = memo(({ data }: NodeProps<Node<PersonData>>) => (
  <div
    className={cx(
      'flex w-[190px] items-center gap-2.5 rounded-full border bg-white py-1.5 pl-1.5 pr-4 shadow-card transition-all',
      data.overdue > 0 ? 'border-rose-300 ring-2 ring-rose-100' : 'border-zinc-200',
      data.selected && 'ring-2 ring-brand-400 border-brand-400',
      data.dim && 'opacity-25',
    )}
  >
    <Handle type="source" position={Position.Right} id="out" className={handle} />
    <Handle type="target" position={Position.Right} id="in" className="!size-2 !border-0 !bg-violet-300" style={{ top: '78%' }} />
    <Avatar name={data.name} size="lg" />
    <div className="min-w-0">
      <p className="truncate text-sm font-semibold text-zinc-900">{data.name}</p>
      <p className="text-[11px] text-zinc-500">
        {data.open} open{data.overdue > 0 && <span className="font-medium text-rose-600"> · {data.overdue} overdue</span>}
      </p>
    </div>
  </div>
));

const CommitmentNode = memo(({ data }: NodeProps<Node<CommitData>>) => {
  const c = data.c;
  const closed = c.status === 'completed' || c.status === 'cancelled';
  return (
    <div
      className={cx(
        'w-[260px] rounded-lg border bg-white px-3 py-2 shadow-card transition-all',
        c.effectiveStatus === 'overdue' ? 'border-rose-200' : 'border-zinc-200',
        data.selected && 'ring-2 ring-brand-400 border-brand-400',
        data.dim && 'opacity-25',
      )}
      style={{ borderLeft: `3px solid ${statusColorHex[c.effectiveStatus]}` }}
    >
      <Handle type="target" position={Position.Left} id="in" className={handle} />
      <Handle type="source" position={Position.Left} id="to" className="!size-2 !border-0 !bg-violet-300" style={{ top: '80%' }} />
      <Handle type="source" position={Position.Right} id="out" className={handle} />
      <p className={cx('line-clamp-2 text-[12.5px] font-medium leading-snug', closed ? 'text-zinc-400 line-through' : 'text-zinc-800')}>{c.description}</p>
      <p className={cx('mt-1 text-[10.5px]', c.effectiveStatus === 'overdue' ? 'font-medium text-rose-600' : c.effectiveStatus === 'due_soon' ? 'text-amber-700' : 'text-zinc-400')}>
        {closed ? STATUS_LABELS[c.effectiveStatus] : c.deadline ? `${formatDate(c.deadline)} · ${relativeDue(c.deadline)}` : 'No deadline'}
      </p>
    </div>
  );
});

const ProjectNode = memo(({ data }: NodeProps<Node<ProjectData>>) => (
  <div
    className={cx(
      'w-[200px] rounded-xl border border-zinc-200 bg-white px-3 py-2.5 shadow-card transition-all',
      data.selected && 'ring-2 ring-brand-400 border-brand-400',
      data.dim && 'opacity-25',
    )}
  >
    <Handle type="target" position={Position.Left} id="in" className={handle} />
    <Handle type="source" position={Position.Right} id="out" className={handle} />
    <div className="flex items-center gap-2">
      <span className="flex size-6 items-center justify-center rounded-md" style={{ background: `${data.color}1f`, color: data.color }}>
        <FolderKanban className="size-3.5" />
      </span>
      <p className="truncate text-sm font-semibold text-zinc-900">{data.name}</p>
    </div>
    <p className="mt-1 text-[11px] text-zinc-500">
      {data.open} open of {data.total}
      {data.overdue > 0 && <span className="font-medium text-rose-600"> · {data.overdue} overdue</span>}
    </p>
  </div>
));

const BucketNode = memo(({ data }: NodeProps<Node<BucketData>>) => (
  <div
    className={cx(
      'flex w-[170px] items-center gap-2 rounded-lg border border-dashed px-3 py-2 transition-all',
      data.key === 'overdue' ? 'border-rose-300 bg-rose-50 text-rose-700' : 'border-zinc-300 bg-zinc-50 text-zinc-600',
      data.selected && 'ring-2 ring-brand-400',
      data.dim && 'opacity-25',
    )}
  >
    <Handle type="target" position={Position.Left} id="in" className={handle} />
    <CalendarClock className="size-3.5 shrink-0" />
    <span className="text-xs font-medium">{data.label}</span>
    <span className="ml-auto text-xs tabular-nums opacity-70">{data.count}</span>
  </div>
));

const nodeTypes = { person: PersonNode, commitment: CommitmentNode, project: ProjectNode, bucket: BucketNode };

// ------------------------------------------------------------------ layout
const COL = { person: 0, commitment: 300, project: 680, bucket: 960 };

function spread(desired: { id: string; y: number }[], gap: number): Map<string, number> {
  const sorted = [...desired].sort((a, b) => a.y - b.y);
  const out = new Map<string, number>();
  let last = -Infinity;
  for (const d of sorted) {
    const y = Math.max(d.y, last + gap);
    out.set(d.id, y);
    last = y;
  }
  return out;
}

function buildGraph(items: CommitmentView[], projectColors: Map<string, string>, showBuckets: boolean) {
  const nodes: Node<AnyData>[] = [];
  const edges: Edge[] = [];
  // Order commitments by maker (makers with more commitments first) so edges stay mostly horizontal.
  const byMaker = new Map<string, CommitmentView[]>();
  for (const c of items) byMaker.set(c.person, [...(byMaker.get(c.person) ?? []), c]);
  const makers = [...byMaker.keys()].sort((a, b) => byMaker.get(b)!.length - byMaker.get(a)!.length || a.localeCompare(b));
  const ordered = makers.flatMap((m) => byMaker.get(m)!.sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999')));

  const CY = 78;
  const cy = new Map<string, number>();
  ordered.forEach((c, i) => {
    const y = i * CY;
    cy.set(c.commitmentId, y);
    nodes.push({ id: `c:${c.commitmentId}`, type: 'commitment', position: { x: COL.commitment, y }, data: { kind: 'commitment', c } });
  });

  // People: makers and recipients
  const people = new Map<string, { ys: number[]; made: number; received: number; open: number; overdue: number }>();
  const touch = (n: string) => people.get(n) ?? people.set(n, { ys: [], made: 0, received: 0, open: 0, overdue: 0 }).get(n)!;
  for (const c of ordered) {
    const p = touch(c.person);
    p.ys.push(cy.get(c.commitmentId)!);
    p.made++;
    if (isOpen(c.effectiveStatus)) p.open++;
    if (c.effectiveStatus === 'overdue') p.overdue++;
    if (c.recipient) {
      const r = touch(c.recipient);
      r.received++;
      if (r.made === 0) r.ys.push(cy.get(c.commitmentId)!);
    }
  }
  const avg = (ys: number[]) => ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length);
  const py = spread([...people.entries()].map(([id, p]) => ({ id, y: avg(p.ys) })), 64);
  for (const [name, p] of people) {
    nodes.push({ id: `p:${name}`, type: 'person', position: { x: COL.person, y: py.get(name)! }, data: { kind: 'person', name, made: p.made, received: p.received, open: p.open, overdue: p.overdue } });
  }

  // Projects
  const projects = new Map<string, { name: string; ys: number[]; open: number; overdue: number; total: number }>();
  for (const c of ordered) {
    const key = c.projectId ?? '__none';
    const p = projects.get(key) ?? projects.set(key, { name: c.project ?? 'No project', ys: [], open: 0, overdue: 0, total: 0 }).get(key)!;
    p.ys.push(cy.get(c.commitmentId)!);
    p.total++;
    if (isOpen(c.effectiveStatus)) p.open++;
    if (c.effectiveStatus === 'overdue') p.overdue++;
  }
  const jy = spread([...projects.entries()].map(([id, p]) => ({ id, y: avg(p.ys) })), 80);
  for (const [id, p] of projects) {
    nodes.push({
      id: `j:${id}`,
      type: 'project',
      position: { x: COL.project, y: jy.get(id)! },
      data: { kind: 'project', name: p.name, color: projectColors.get(id) ?? '#a1a1aa', open: p.open, overdue: p.overdue, total: p.total },
    });
  }

  // Deadline buckets
  if (showBuckets) {
    const counts = new Map<Bucket, CommitmentView[]>();
    for (const c of ordered) counts.set(bucketOf(c), [...(counts.get(bucketOf(c)) ?? []), c]);
    const total = Math.max(1, ordered.length - 1) * CY;
    const present = BUCKETS.filter((b) => counts.has(b.key));
    present.forEach((b, i) => {
      const y = present.length === 1 ? total / 2 : (i * total) / (present.length - 1);
      nodes.push({ id: `d:${b.key}`, type: 'bucket', position: { x: COL.bucket, y }, data: { kind: 'bucket', key: b.key, label: b.label, count: counts.get(b.key)!.length } });
    });
  }

  for (const c of ordered) {
    const color = statusColorHex[c.effectiveStatus];
    edges.push({
      id: `e:p-c:${c.commitmentId}`,
      source: `p:${c.person}`,
      sourceHandle: 'out',
      target: `c:${c.commitmentId}`,
      targetHandle: 'in',
      animated: c.effectiveStatus === 'overdue',
      style: { stroke: color, strokeWidth: c.effectiveStatus === 'overdue' ? 2 : 1.5 },
    });
    if (c.recipient) {
      edges.push({
        id: `e:c-r:${c.commitmentId}`,
        source: `c:${c.commitmentId}`,
        sourceHandle: 'to',
        target: `p:${c.recipient}`,
        targetHandle: 'in',
        style: { stroke: '#a78bfa', strokeWidth: 1.25, strokeDasharray: '4 3' },
      });
    }
    edges.push({
      id: `e:c-j:${c.commitmentId}`,
      source: `c:${c.commitmentId}`,
      sourceHandle: 'out',
      target: `j:${c.projectId ?? '__none'}`,
      targetHandle: 'in',
      style: { stroke: projectColors.get(c.projectId ?? '') ?? '#d4d4d8', strokeWidth: 1.25, opacity: 0.7 },
    });
    if (showBuckets) {
      edges.push({
        id: `e:c-d:${c.commitmentId}`,
        source: `c:${c.commitmentId}`,
        sourceHandle: 'out',
        target: `d:${bucketOf(c)}`,
        targetHandle: 'in',
        style: { stroke: '#e4e4e7', strokeWidth: 1, strokeDasharray: '2 4' },
      });
    }
  }
  return { nodes, edges };
}

/** Nodes related to the selection: depth 1 for a commitment, depth 2 otherwise (through commitments). */
function relatedSet(selected: string | null, edges: Edge[]): Set<string> | null {
  if (!selected) return null;
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    adj.set(e.source, [...(adj.get(e.source) ?? []), e.target]);
    adj.set(e.target, [...(adj.get(e.target) ?? []), e.source]);
  }
  const out = new Set([selected]);
  const first = adj.get(selected) ?? [];
  first.forEach((n) => out.add(n));
  if (!selected.startsWith('c:')) {
    for (const n of first) if (n.startsWith('c:')) (adj.get(n) ?? []).forEach((m) => out.add(m));
  }
  return out;
}

// ------------------------------------------------------------------ side panel
function Inspector({ selected, items, onClose, onOpen }: { selected: string; items: CommitmentView[]; onClose: () => void; onOpen: (c: CommitmentView) => void }) {
  const [kind, ...rest] = selected.split(':');
  const key = rest.join(':');
  let title: React.ReactNode = '';
  let icon: React.ReactNode = null;
  let list: CommitmentView[] = [];
  let received: CommitmentView[] = [];
  let single: CommitmentView | undefined;

  if (kind === 'p') {
    title = key;
    icon = <Avatar name={key} />;
    list = items.filter((c) => c.person === key);
    received = items.filter((c) => c.recipient === key);
  } else if (kind === 'j') {
    list = items.filter((c) => (c.projectId ?? '__none') === key);
    title = list[0]?.project ?? 'No project';
    icon = <FolderKanban className="size-4 text-zinc-400" />;
  } else if (kind === 'd') {
    list = items.filter((c) => bucketOf(c) === key);
    title = BUCKETS.find((b) => b.key === key)?.label;
    icon = <CalendarClock className="size-4 text-zinc-400" />;
  } else {
    single = items.find((c) => c.commitmentId === key);
  }

  const overdue = list.filter((c) => c.effectiveStatus === 'overdue').length;
  const open = list.filter((c) => isOpen(c.effectiveStatus)).length;

  return (
    <Card className="flex max-h-full w-full flex-col overflow-hidden animate-fade-in lg:w-[340px]">
      <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          {icon}
          <h3 className="truncate text-sm font-semibold">{single ? 'Commitment' : title}</h3>
        </div>
        <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-100" aria-label="Close inspector">
          <X className="size-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto">
        {single ? (
          <div className="space-y-3 p-4">
            <div className="flex items-start gap-2.5">
              <CompleteToggle c={single} />
              <p className="text-sm font-medium leading-snug text-zinc-900">{single.description}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={single.effectiveStatus} />
              {single.project && <span className="text-xs text-zinc-500">{single.project}</span>}
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <dt className="text-zinc-400">Promised by</dt>
                <dd className="mt-0.5 font-medium">{single.person}</dd>
              </div>
              <div>
                <dt className="text-zinc-400">Promised to</dt>
                <dd className="mt-0.5 font-medium">{single.recipient ?? '—'}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-zinc-400">Deadline</dt>
                <dd className="mt-0.5 font-medium">{single.deadline ? `${formatDate(single.deadline)} · ${relativeDue(single.deadline)}` : 'None'}</dd>
              </div>
            </dl>
            {single.sourceText && <blockquote className="rounded-md bg-zinc-50 px-3 py-2 text-xs italic text-zinc-600">“{single.sourceText}”</blockquote>}
            <div className="flex gap-2">
              <Button size="sm" onClick={() => onOpen(single!)}>
                Edit details
              </Button>
              {single.conversationId && (
                <Link to={`/app/conversations/${single.conversationId}`} className="inline-flex items-center gap-1 px-2 text-xs font-medium text-brand-600">
                  Source <ArrowRight className="size-3" />
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 border-b border-zinc-100 p-4 text-center">
              <div>
                <p className="text-lg font-semibold tabular-nums">{list.length}</p>
                <p className="text-[11px] text-zinc-400">{kind === 'p' ? 'made' : 'total'}</p>
              </div>
              <div>
                <p className="text-lg font-semibold tabular-nums">{open}</p>
                <p className="text-[11px] text-zinc-400">open</p>
              </div>
              <div>
                <p className={cx('text-lg font-semibold tabular-nums', overdue > 0 && 'text-rose-600')}>{overdue}</p>
                <p className="text-[11px] text-zinc-400">overdue</p>
              </div>
            </div>
            {kind === 'p' && <p className="px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Promised by {key}</p>}
            <div className="divide-y divide-zinc-100">
              {list.map((c) => (
                <CommitmentRow key={c.commitmentId} c={c} onOpen={onOpen} compact />
              ))}
              {list.length === 0 && <p className="px-4 py-3 text-xs text-zinc-400">None</p>}
            </div>
            {kind === 'p' && received.length > 0 && (
              <>
                <p className="border-t border-zinc-100 px-4 pt-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">Promised to {key}</p>
                <div className="divide-y divide-zinc-100">
                  {received.map((c) => (
                    <CommitmentRow key={c.commitmentId} c={c} onOpen={onOpen} compact />
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

// ------------------------------------------------------------------ page
function GraphCanvas() {
  const { data, isLoading, error, refetch } = useCommitments();
  // No `= []` default here: a fresh array each render while projects load would rebuild the graph,
  // re-run the effect below, set state, and loop forever (React error #185).
  const { data: projects } = useProjects();
  const { data: conversations = [] } = useConversations();
  const { fitView } = useReactFlow();
  const [filters, setFilters] = useState<FilterState>({ ...EMPTY_FILTERS });
  const [showClosed, setShowClosed] = useState(false);
  const [showBuckets, setShowBuckets] = useState(true);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<CommitmentView | null>(null);
  const [baseNodes, setBaseNodes] = useState<Node<AnyData>[]>([]);

  const items = useMemo(() => {
    let list = applyFilters(data ?? [], filters, today());
    if (!showClosed && !filters.status) list = list.filter((c) => isOpen(c.effectiveStatus));
    if (overdueOnly) {
      const late = new Set(list.filter((c) => c.effectiveStatus === 'overdue').map((c) => c.person));
      list = list.filter((c) => late.has(c.person));
    }
    return list;
  }, [data, filters, showClosed, overdueOnly]);

  const colors = useMemo(() => new Map((projects ?? []).map((p) => [p.projectId, p.color])), [projects]);
  const graph = useMemo(() => buildGraph(items, colors, showBuckets), [items, colors, showBuckets]);

  useEffect(() => {
    setBaseNodes(graph.nodes);
    setSelected((s) => (s && graph.nodes.some((n) => n.id === s) ? s : null));
    const t = setTimeout(() => fitView({ padding: 0.18, duration: 300 }), 50);
    return () => clearTimeout(t);
  }, [graph, fitView]);

  const related = useMemo(() => relatedSet(selected, graph.edges), [selected, graph.edges]);
  const nodes = useMemo(
    () => baseNodes.map((n) => ({ ...n, data: { ...n.data, dim: related ? !related.has(n.id) : false, selected: n.id === selected } as AnyData })),
    [baseNodes, related, selected],
  );
  const edges = useMemo(
    () =>
      graph.edges.map((e) => {
        const on = !related || (related.has(e.source) && related.has(e.target));
        return { ...e, style: { ...e.style, opacity: on ? (e.style?.opacity ?? 1) : 0.08 } };
      }),
    [graph.edges, related],
  );

  const onNodesChange = useCallback((changes: NodeChange<Node<AnyData>>[]) => setBaseNodes((ns) => applyNodeChanges(changes, ns)), []);

  // Keep the drawer/inspector in sync after mutations refetch data.
  const liveItems = data ?? [];
  useEffect(() => {
    if (drawer) setDrawer(liveItems.find((c) => c.commitmentId === drawer.commitmentId) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading) return <Skeleton className="h-[640px] rounded-xl" />;
  if (!data?.length)
    return (
      <Card>
        <EmptyState icon={<Network className="size-5" />} title="Your graph is empty" body="Capture a conversation to see people, promises, projects and deadlines connected here." />
      </Card>
    );

  const latePeople = [...new Set((data ?? []).filter((c) => c.effectiveStatus === 'overdue').map((c) => c.person))];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterBar value={filters} onChange={setFilters} items={data} conversations={conversations} />
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { on: showClosed, set: setShowClosed, label: 'Show closed' },
            { on: showBuckets, set: setShowBuckets, label: 'Deadline nodes' },
            { on: overdueOnly, set: setOverdueOnly, label: 'People with overdue only', danger: true },
          ].map((t) => (
            <button
              key={t.label}
              onClick={() => t.set(!t.on)}
              className={cx(
                'h-8 rounded-lg border px-3 text-xs font-medium transition',
                t.on ? (t.danger ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-brand-200 bg-brand-50 text-brand-700') : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {latePeople.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
          <CircleAlert className="size-3.5 text-rose-500" />
          People with overdue promises:
          {latePeople.map((p) => (
            <button key={p} onClick={() => setSelected(`p:${p}`)} className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white py-0.5 pl-0.5 pr-2 font-medium text-rose-700 hover:bg-rose-50">
              <Avatar name={p} size="sm" /> {p}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="relative h-[calc(100vh-260px)] min-h-[520px] flex-1 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-card">
          {items.length === 0 ? (
            <EmptyState icon={<Network className="size-5" />} title="Nothing matches these filters" />
          ) : (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onNodeClick={(_, n) => setSelected((s) => (s === n.id ? null : n.id))}
              onPaneClick={() => setSelected(null)}
              fitView
              minZoom={0.2}
              maxZoom={1.75}
              nodesConnectable={false}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={20} size={1} color="#e4e4e7" />
              <Controls showInteractive={false} position="bottom-left" />
              <MiniMap
                className="!hidden md:!block"
                style={{ width: 150, height: 100 }}
                pannable
                zoomable
                position="bottom-right"
                nodeColor={(n) => {
                  const d = n.data as AnyData;
                  if (d.kind === 'commitment') return statusColorHex[d.c.effectiveStatus as EffectiveStatus];
                  if (d.kind === 'person') return d.overdue ? '#f43f5e' : '#6366f1';
                  if (d.kind === 'project') return d.color;
                  return '#d4d4d8';
                }}
              />
            </ReactFlow>
          )}
          <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap gap-3 rounded-lg border border-zinc-200 bg-white/90 px-3 py-2 text-[11px] text-zinc-500 backdrop-blur">
            <span className="flex items-center gap-1.5"><User className="size-3" /> Person</span>
            <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-zinc-400" /> promised</span>
            <span className="flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-violet-400" /> to</span>
            {(['overdue', 'due_soon', 'pending', 'completed'] as EffectiveStatus[]).map((s) => (
              <span key={s} className="flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ background: statusColorHex[s] }} />
                {STATUS_LABELS[s]}
              </span>
            ))}
          </div>
          {!selected && items.length > 0 && (
            <p className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-md bg-zinc-900/80 px-2 py-1 text-[11px] text-white">Click any node to trace its connections</p>
          )}
        </div>
        {selected && <Inspector selected={selected} items={items} onClose={() => setSelected(null)} onOpen={setDrawer} />}
      </div>
      <CommitmentDrawer commitment={drawer} onClose={() => setDrawer(null)} />
    </div>
  );
}

export function Graph() {
  return (
    <div className="mx-auto max-w-[1600px] space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Commitment graph</h2>
        <p className="mt-1 text-sm text-zinc-500">People → promises → projects → deadlines. Select a node to see everything connected to it.</p>
      </div>
      <ReactFlowProvider>
        <GraphCanvas />
      </ReactFlowProvider>
    </div>
  );
}
