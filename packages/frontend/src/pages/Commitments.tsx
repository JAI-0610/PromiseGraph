import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { CalendarPlus, ListChecks, Plus, Search } from 'lucide-react';
import { STATUS_LABELS, type CommitmentView, type EffectiveStatus } from '@promisegraph/shared';
import { api } from '../lib/api';
import { downloadCommitmentsIcs } from '../lib/calendar';
import { useCommitments, useConversations, useInvalidateAll, useProjects } from '../lib/hooks';
import { today } from '../lib/format';
import { toast } from '../lib/toast';
import { Button, Card, Drawer, EmptyState, ErrorState, Input, Label, Select, Skeleton } from '../components/ui';
import { CommitmentDrawer, CommitmentRow, EMPTY_FILTERS, FilterBar, applyFilters, type FilterState } from '../components/commitments';

type GroupBy = 'none' | 'status' | 'person' | 'project';
const STATUS_ORDER: EffectiveStatus[] = ['overdue', 'due_soon', 'pending', 'completed', 'cancelled'];

function NewCommitment({ open, onClose }: { open: boolean; onClose: () => void }) {
  const invalidate = useInvalidateAll();
  const { data: projects = [] } = useProjects();
  const [f, setF] = useState({ person: '', recipient: '', description: '', project: '', deadline: '' });
  const create = useMutation({
    mutationFn: () =>
      api.createCommitment({
        person: f.person.trim(),
        recipient: f.recipient.trim() || null,
        description: f.description.trim(),
        project: f.project.trim() || null,
        deadline: f.deadline || null,
      }),
    onSuccess: () => {
      invalidate();
      toast.success('Commitment added');
      setF({ person: '', recipient: '', description: '', project: '', deadline: '' });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="New commitment"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!f.person.trim() || !f.description.trim()} loading={create.isPending} onClick={() => create.mutate()}>
            Add commitment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <Label htmlFor="nc-desc">What was promised?</Label>
          <Input id="nc-desc" autoFocus value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Send the Q4 report" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="nc-person">Promised by</Label>
            <Input id="nc-person" value={f.person} onChange={(e) => setF({ ...f, person: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="nc-to" hint="optional">Promised to</Label>
            <Input id="nc-to" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="nc-deadline" hint="optional">Deadline</Label>
            <Input id="nc-deadline" type="date" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="nc-project" hint="optional">Project</Label>
            <Input id="nc-project" list="nc-projects" value={f.project} onChange={(e) => setF({ ...f, project: e.target.value })} />
            <datalist id="nc-projects">
              {projects.map((p) => (
                <option key={p.projectId} value={p.name} />
              ))}
            </datalist>
          </div>
        </div>
      </div>
    </Drawer>
  );
}

export function Commitments() {
  const [params, setParams] = useSearchParams();
  const { data, isLoading, error, refetch } = useCommitments();
  const { data: conversations = [] } = useConversations();
  const [filters, setFilters] = useState<FilterState>(() => ({
    ...EMPTY_FILTERS,
    status: params.get('status') ?? '',
    person: params.get('person') ?? '',
    project: params.get('project') ?? '',
    conversation: params.get('conversation') ?? '',
  }));
  const [groupBy, setGroupBy] = useState<GroupBy>('status');
  const [open, setOpen] = useState<CommitmentView | null>(null);
  const [creating, setCreating] = useState(false);

  // Keep the URL in sync so filtered views are shareable / linkable from the dashboard.
  useEffect(() => {
    const next = new URLSearchParams();
    for (const k of ['status', 'person', 'project', 'conversation'] as const) if (filters[k]) next.set(k, filters[k]);
    const focusId = new URLSearchParams(window.location.search).get('focus');
    if (focusId) next.set('focus', focusId);
    setParams(next, { replace: true });
  }, [filters, setParams]);

  // Deep link from a reminder: /app/commitments?focus=<id>
  const focus = params.get('focus');
  useEffect(() => {
    if (focus && data) {
      const c = data.find((x) => x.commitmentId === focus);
      if (c) setOpen(c);
    }
  }, [focus, data]);

  const items = useMemo(() => applyFilters(data ?? [], filters, today()), [data, filters]);
  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ key: 'all', label: 'All', items }];
    const m = new Map<string, CommitmentView[]>();
    for (const c of items) {
      const key = groupBy === 'status' ? c.effectiveStatus : groupBy === 'person' ? c.person : c.project ?? 'No project';
      m.set(key, [...(m.get(key) ?? []), c]);
    }
    const keys = [...m.keys()].sort((a, b) =>
      groupBy === 'status' ? STATUS_ORDER.indexOf(a as EffectiveStatus) - STATUS_ORDER.indexOf(b as EffectiveStatus) : a.localeCompare(b),
    );
    return keys.map((k) => ({ key: k, label: groupBy === 'status' ? STATUS_LABELS[k as EffectiveStatus] : k, items: m.get(k)! }));
  }, [items, groupBy]);

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Commitments</h2>
          <p className="mt-1 text-sm text-zinc-500">Every promise across your conversations. Completion is only ever set by you.</p>
        </div>
        <div className="flex items-center gap-2">
          {items.some((c) => Boolean(c.deadline)) && (
            <Button
              icon={<CalendarPlus className="size-4" />}
              onClick={() => {
                const count = downloadCommitmentsIcs(items);
                toast.success(`Exported ${count} deadline${count === 1 ? '' : 's'} to .ics`);
              }}
            >
              Export .ics
            </Button>
          )}
          <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>
            New commitment
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
          <Input value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} placeholder="Search commitments, people, source text…" className="pl-9" />
        </div>
        <Select value={groupBy} onChange={(e) => setGroupBy(e.target.value as GroupBy)} className="w-auto" aria-label="Group by">
          <option value="status">Group: status</option>
          <option value="person">Group: person</option>
          <option value="project">Group: project</option>
          <option value="none">No grouping</option>
        </Select>
      </div>
      <FilterBar value={filters} onChange={setFilters} items={data ?? []} conversations={conversations} />

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <Skeleton className="h-80 rounded-xl" />
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListChecks className="size-5" />}
            title={(data?.length ?? 0) === 0 ? 'No commitments yet' : 'No commitments match these filters'}
            body={(data?.length ?? 0) === 0 ? 'Capture a conversation or add one manually.' : 'Try clearing a filter.'}
          />
        </Card>
      ) : (
        <div className="space-y-4">
          <p className="text-xs text-zinc-400">
            {items.length} of {data?.length} commitments
          </p>
          {groups.map((g) => (
            <Card key={g.key} className="overflow-hidden">
              {groupBy !== 'none' && (
                <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/60 px-4 py-2">
                  <span className="text-xs font-semibold text-zinc-700">{g.label}</span>
                  <span className="text-xs tabular-nums text-zinc-400">{g.items.length}</span>
                </div>
              )}
              <div className="divide-y divide-zinc-100">
                {g.items.map((c) => (
                  <CommitmentRow key={c.commitmentId} c={c} onOpen={setOpen} />
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
      <CommitmentDrawer
        commitment={open}
        onClose={() => {
          setOpen(null);
          if (focus) {
            params.delete('focus');
            setParams(params, { replace: true });
          }
        }}
      />
      <NewCommitment open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
