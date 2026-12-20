import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';
import type { CommitmentView, ProjectSummary } from '@promisegraph/shared';
import { api } from '../lib/api';
import { pct } from '../lib/format';
import { useCommitments, useInvalidateAll, useProjects } from '../lib/hooks';
import { toast } from '../lib/toast';
import { Avatar, Button, Card, EmptyState, ErrorState, Input, Label, Modal, Skeleton, Textarea, cx } from '../components/ui';
import { CommitmentDrawer, CommitmentRow } from '../components/commitments';

function ProjectForm({ project, open, onClose }: { project: ProjectSummary | null; open: boolean; onClose: () => void }) {
  const invalidate = useInvalidateAll();
  const [name, setName] = useState(project?.name ?? '');
  const [description, setDescription] = useState(project?.description ?? '');
  const save = useMutation({
    mutationFn: () =>
      project ? api.updateProject(project.projectId, { name: name.trim(), description: description.trim() || null }) : api.createProject(name.trim(), description.trim() || null),
    onSuccess: () => {
      invalidate();
      toast.success(project ? 'Project updated' : 'Project created');
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={project ? 'Edit project' : 'New project'}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} loading={save.isPending} onClick={() => save.mutate()}>
            {project ? 'Save' : 'Create project'}
          </Button>
        </>
      }
    >
      <div className="space-y-3 pt-1">
        <div>
          <Label htmlFor="pf-name">Name</Label>
          <Input id="pf-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Project Alpha" />
        </div>
        <div>
          <Label htmlFor="pf-desc" hint="optional">Description</Label>
          <Textarea id="pf-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
}

function ProjectCard({ p, items, onEdit, onDelete, onOpen }: { p: ProjectSummary; items: CommitmentView[]; onEdit: () => void; onDelete: () => void; onOpen: (c: CommitmentView) => void }) {
  const [expanded, setExpanded] = useState(false);
  const shown = items.filter((c) => c.projectId === p.projectId);
  return (
    <Card className="flex flex-col">
      <div className="p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg" style={{ background: `${p.color}1a`, color: p.color }}>
              <FolderKanban className="size-4" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-zinc-900">{p.name}</h3>
              {p.description && <p className="truncate text-xs text-zinc-500">{p.description}</p>}
            </div>
          </div>
          <div className="flex shrink-0">
            <button onClick={onEdit} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700" aria-label={`Edit ${p.name}`}>
              <Pencil className="size-3.5" />
            </button>
            <button onClick={onDelete} className="rounded-md p-1.5 text-zinc-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Delete ${p.name}`}>
              <Trash2 className="size-3.5" />
            </button>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2 text-center">
          {[
            ['Open', p.open, ''],
            ['Due soon', p.dueSoon, p.dueSoon ? 'text-amber-600' : ''],
            ['Overdue', p.overdue, p.overdue ? 'text-rose-600' : ''],
            ['Kept', pct(p.completionRate), p.completed ? 'text-emerald-600' : ''],
          ].map(([l, v, tone]) => (
            <div key={l as string} className="rounded-lg bg-zinc-50 py-2">
              <p className={cx('text-base font-semibold tabular-nums', tone as string)}>{v}</p>
              <p className="text-[10px] font-medium uppercase tracking-wide text-zinc-400">{l}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 flex h-1.5 overflow-hidden rounded-full bg-zinc-100">
          <span className="bg-emerald-500" style={{ width: `${(p.completed / Math.max(1, p.total)) * 100}%` }} />
          <span className="bg-rose-400" style={{ width: `${(p.overdue / Math.max(1, p.total)) * 100}%` }} />
          <span className="bg-amber-400" style={{ width: `${(p.dueSoon / Math.max(1, p.total)) * 100}%` }} />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <div className="flex -space-x-1.5">
            {p.people.slice(0, 6).map((n) => (
              <span key={n} className="rounded-full ring-2 ring-white">
                <Avatar name={n} size="sm" />
              </span>
            ))}
            {p.people.length === 0 && <span className="text-xs text-zinc-400">No commitments yet</span>}
          </div>
          {p.total > 0 && (
            <button onClick={() => setExpanded((e) => !e)} className="text-xs font-medium text-brand-600 hover:text-brand-700">
              {expanded ? 'Hide' : `Show ${p.total} commitment${p.total === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      </div>
      {expanded && (
        <div className="divide-y divide-zinc-100 border-t border-zinc-100">
          {shown.map((c) => (
            <CommitmentRow key={c.commitmentId} c={c} onOpen={onOpen} compact />
          ))}
          <Link to={`/app/commitments?project=${encodeURIComponent(p.name)}`} className="flex items-center justify-center gap-1 py-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-800">
            Open in Commitments <ArrowRight className="size-3" />
          </Link>
        </div>
      )}
    </Card>
  );
}

export function Projects() {
  const { data, isLoading, error, refetch } = useProjects();
  const { data: commitments = [] } = useCommitments();
  const invalidate = useInvalidateAll();
  const [editing, setEditing] = useState<ProjectSummary | null | 'new'>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [open, setOpen] = useState<CommitmentView | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api.deleteProject(id),
    onSuccess: () => {
      invalidate();
      toast.success('Project deleted');
      setDeleting(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Projects</h2>
          <p className="mt-1 text-sm text-zinc-500">Projects are created automatically from conversations, or you can add them yourself.</p>
        </div>
        <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEditing('new')}>
          New project
        </Button>
      </div>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-xl" />
          ))}
        </div>
      ) : !data?.length ? (
        <Card>
          <EmptyState icon={<FolderKanban className="size-5" />} title="No projects yet" body="Set a project when capturing a conversation, or create one here." />
        </Card>
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => (
            <ProjectCard key={p.projectId} p={p} items={commitments} onEdit={() => setEditing(p)} onDelete={() => setDeleting(p)} onOpen={setOpen} />
          ))}
        </div>
      )}
      {editing && <ProjectForm key={editing === 'new' ? 'new' : editing.projectId} project={editing === 'new' ? null : editing} open onClose={() => setEditing(null)} />}
      <Modal
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title={`Delete “${deleting?.name}”?`}
        footer={
          <>
            <Button onClick={() => setDeleting(null)}>Cancel</Button>
            <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.projectId)}>
              Delete project
            </Button>
          </>
        }
      >
        The project will be deleted. Its {deleting?.total ?? 0} commitment{deleting?.total === 1 ? '' : 's'} will be kept and moved to “No project”.
      </Modal>
      <CommitmentDrawer commitment={open} onClose={() => setOpen(null)} />
    </div>
  );
}
