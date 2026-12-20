import {
  compareByUrgency,
  isOpen,
  normalizeName,
  type Commitment,
  type CommitmentView,
  type ConfirmedCandidate,
  type FollowUpChannel,
  type FollowUpDraft,
  type FollowUpTone,
  type UpdateCommitmentInput,
  type UserProfile,
} from '@promisegraph/shared';
import { runFollowUpDraft } from '../ai';
import { notFound } from '../lib/errors';
import { newId, nowIso } from '../lib/ids';
import { getRepository } from '../repo';
import { ensureProjects, makeActivity, recordActivity, viewsFor } from './core';

export interface CommitmentQuery {
  status?: string;
  person?: string;
  project?: string;
  conversationId?: string;
  from?: string;
  to?: string;
}

export async function listCommitmentViews(profile: UserProfile, q: CommitmentQuery = {}, tz?: string): Promise<CommitmentView[]> {
  const repo = getRepository();
  // Use the narrowest access pattern: by conversation (GSI2), by stored status (GSI1), or the whole partition.
  // Effective statuses open / pending / due_soon / overdue are all stored as "pending".
  const all = q.conversationId
    ? await repo.listCommitmentsByConversation(profile.userId, q.conversationId)
    : q.status
      ? await repo.listCommitmentsByStatus(profile.userId, q.status === 'completed' || q.status === 'cancelled' ? q.status : 'pending')
      : await repo.listCommitments(profile.userId);
  let views = viewsFor(profile, all, tz);
  if (q.status) views = views.filter((v) => (q.status === 'open' ? isOpen(v.effectiveStatus) : v.effectiveStatus === q.status));
  if (q.person) {
    const p = normalizeName(q.person);
    views = views.filter((v) => normalizeName(v.person) === p || (v.recipient && normalizeName(v.recipient) === p));
  }
  if (q.project) {
    const p = normalizeName(q.project);
    views = views.filter((v) => v.projectId === q.project || (v.project && normalizeName(v.project) === p));
  }
  if (q.from) views = views.filter((v) => v.deadline && v.deadline >= q.from!);
  if (q.to) views = views.filter((v) => v.deadline && v.deadline <= q.to!);
  return views.sort(compareByUrgency);
}

/** Persist confirmed candidates (from an extraction review, or manual entry). */
export async function createCommitments(
  userId: string,
  items: ConfirmedCandidate[],
  opts: { conversationId: string | null; provider: Commitment['provider'] },
): Promise<Commitment[]> {
  const repo = getRepository();
  const projects = await ensureProjects(userId, items.map((i) => i.project));
  const now = nowIso();
  const commitments: Commitment[] = items.map((i) => {
    const project = i.project ? projects.get(normalizeName(i.project)) ?? null : null;
    return {
      commitmentId: newId('cmt_'),
      userId,
      conversationId: opts.conversationId,
      person: i.person,
      recipient: i.recipient,
      description: i.description,
      project: project?.name ?? null,
      projectId: project?.projectId ?? null,
      deadline: i.deadline,
      deadlinePhrase: i.deadlinePhrase,
      deadlineSource: i.deadline ? i.deadlineSource : 'none',
      status: 'pending',
      confidence: i.confidence,
      sourceText: i.sourceText,
      provider: opts.provider,
      completedAt: null,
      remindersSent: {},
      createdAt: now,
      updatedAt: now,
    };
  });
  await repo.putCommitments(commitments);
  await repo.putActivities(
    commitments.map((c) =>
      makeActivity(userId, 'commitment_created', `${c.person} committed to "${c.description}"`, { commitmentId: c.commitmentId, conversationId: c.conversationId }),
    ),
  );
  return commitments;
}

export async function updateCommitment(profile: UserProfile, commitmentId: string, patch: UpdateCommitmentInput, tz?: string): Promise<CommitmentView> {
  const repo = getRepository();
  const current = await repo.getCommitment(profile.userId, commitmentId);
  if (!current) throw notFound('Commitment');
  const next: Commitment = { ...current, updatedAt: nowIso() };
  const changed: string[] = [];

  for (const key of ['person', 'recipient', 'description'] as const) {
    if (patch[key] !== undefined && patch[key] !== current[key]) {
      (next as unknown as Record<string, unknown>)[key] = patch[key];
      changed.push(key);
    }
  }
  if (patch.deadline !== undefined && patch.deadline !== current.deadline) {
    next.deadline = patch.deadline;
    next.deadlineSource = patch.deadline ? 'user' : 'none';
    next.deadlinePhrase = null;
    next.remindersSent = {}; // new deadline → reminders start over
    changed.push('deadline');
  }
  if (patch.project !== undefined && patch.project !== current.project) {
    if (patch.project) {
      const p = (await ensureProjects(profile.userId, [patch.project])).get(normalizeName(patch.project))!;
      next.project = p.name;
      next.projectId = p.projectId;
    } else {
      next.project = null;
      next.projectId = null;
    }
    changed.push('project');
  }

  let statusChanged = false;
  if (patch.status && patch.status !== current.status) {
    next.status = patch.status;
    next.completedAt = patch.status === 'completed' ? nowIso() : null;
    statusChanged = true;
  }

  await repo.putCommitment(next);
  if (statusChanged) {
    const verb = next.status === 'completed' ? 'marked completed' : next.status === 'cancelled' ? 'cancelled' : 'reopened';
    await recordActivity(profile.userId, 'status_changed', `"${next.description}" ${verb}`, { commitmentId, conversationId: next.conversationId }, { from: current.status, to: next.status });
  }
  if (changed.length) {
    await recordActivity(profile.userId, 'commitment_updated', `"${next.description}" edited (${changed.join(', ')})`, { commitmentId, conversationId: next.conversationId }, { fields: changed.join(',') });
  }
  return viewsFor(profile, [next], tz)[0];
}

export async function draftCommitmentFollowUp(
  profile: UserProfile,
  commitmentId: string,
  opts: { tone: FollowUpTone; channel: FollowUpChannel },
  tz?: string,
): Promise<FollowUpDraft> {
  const c = await getRepository().getCommitment(profile.userId, commitmentId);
  if (!c) throw notFound('Commitment');
  const [view] = viewsFor(profile, [c], tz);
  return runFollowUpDraft({
    person: view.person,
    recipient: view.recipient,
    description: view.description,
    project: view.project,
    deadline: view.deadline,
    daysUntilDue: view.daysUntilDue,
    effectiveStatus: view.effectiveStatus,
    sourceText: view.sourceText,
    selfName: profile.settings.displayName,
    tone: opts.tone,
    channel: opts.channel,
  });
}

export async function deleteCommitment(userId: string, commitmentId: string) {
  const repo = getRepository();
  const current = await repo.getCommitment(userId, commitmentId);
  if (!current) throw notFound('Commitment');
  await repo.deleteCommitment(userId, commitmentId);
  await recordActivity(userId, 'commitment_deleted', `"${current.description}" deleted`, { commitmentId, conversationId: current.conversationId });
}
