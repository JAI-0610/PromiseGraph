import { colorForName, normalizeName, summarizeProjects, type ProjectSummary, type UserProfile } from '@promisegraph/shared';
import { badRequest, conflict, notFound } from '../lib/errors';
import { newId, nowIso } from '../lib/ids';
import { getRepository } from '../repo';
import { recordActivity, viewsFor } from './core';

export async function listProjectSummaries(profile: UserProfile, tz?: string): Promise<ProjectSummary[]> {
  const repo = getRepository();
  const [projects, commitments] = await Promise.all([repo.listProjects(profile.userId), repo.listCommitments(profile.userId)]);
  return summarizeProjects(projects, viewsFor(profile, commitments, tz)).sort((a, b) => b.open - a.open || a.name.localeCompare(b.name));
}

export async function createProject(userId: string, name: string, description: string | null) {
  const repo = getRepository();
  const existing = await repo.listProjects(userId);
  if (existing.some((p) => normalizeName(p.name) === normalizeName(name))) throw conflict(`A project named "${name}" already exists`);
  const now = nowIso();
  const project = { projectId: newId('prj_'), userId, name: name.trim(), description, color: colorForName(normalizeName(name)), createdAt: now, updatedAt: now };
  await repo.putProject(project);
  await recordActivity(userId, 'project_created', `Project "${project.name}" created`, {}, { projectId: project.projectId });
  return project;
}

export async function updateProject(userId: string, projectId: string, patch: { name?: string; description?: string | null }) {
  const repo = getRepository();
  const project = await repo.getProject(userId, projectId);
  if (!project) throw notFound('Project');
  if (patch.name && normalizeName(patch.name) !== normalizeName(project.name)) {
    const others = await repo.listProjects(userId);
    if (others.some((p) => p.projectId !== projectId && normalizeName(p.name) === normalizeName(patch.name!))) {
      throw conflict(`A project named "${patch.name}" already exists`);
    }
  }
  const next = { ...project, ...patch, name: patch.name?.trim() ?? project.name, updatedAt: nowIso() };
  await repo.putProject(next);
  if (next.name !== project.name) {
    // Keep the denormalised project name on commitments in sync.
    const affected = (await repo.listCommitments(userId)).filter((c) => c.projectId === projectId);
    if (affected.length) await repo.putCommitments(affected.map((c) => ({ ...c, project: next.name, updatedAt: nowIso() })));
  }
  return next;
}

export async function deleteProject(userId: string, projectId: string) {
  const repo = getRepository();
  const project = await repo.getProject(userId, projectId);
  if (!project) throw notFound('Project');
  if (!projectId) throw badRequest('Missing project id');
  const affected = (await repo.listCommitments(userId)).filter((c) => c.projectId === projectId);
  if (affected.length) await repo.putCommitments(affected.map((c) => ({ ...c, project: null, projectId: null, updatedAt: nowIso() })));
  await repo.deleteProject(userId, projectId);
}
