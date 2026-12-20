import {
  DEFAULT_DUE_SOON_DAYS,
  colorForName,
  normalizeName,
  todayInTimezone,
  toView,
  type Activity,
  type ActivityAction,
  type CommitmentView,
  type Commitment,
  type Project,
  type UserProfile,
} from '@promisegraph/shared';
import { config } from '../config';
import { newId, nowIso } from '../lib/ids';
import { getRepository } from '../repo';

export interface RequestUser {
  userId: string;
  email: string | null;
  name: string | null;
  /** Client timezone hint (X-Timezone). Only used to initialise a brand-new profile. */
  timezoneHint?: string;
}

export async function getOrCreateProfile(user: RequestUser): Promise<UserProfile> {
  const repo = getRepository();
  const existing = await repo.getProfile(user.userId);
  if (existing) return existing;
  const profile: UserProfile = {
    userId: user.userId,
    email: user.email,
    name: user.name,
    createdAt: nowIso(),
    settings: {
      displayName: null,
      timezone: user.timezoneHint ?? config.defaultTimezone,
      dueSoonDays: DEFAULT_DUE_SOON_DAYS,
      emailReminders: false,
      role: null,
      organization: null,
      bio: null,
      profileCompleted: false,
    },
  };
  await repo.putProfile(profile);
  return profile;
}

export function todayFor(profile: UserProfile, timezoneOverride?: string): string {
  return todayInTimezone(timezoneOverride ?? profile.settings.timezone);
}

export function viewsFor(profile: UserProfile, commitments: Commitment[], timezoneOverride?: string): CommitmentView[] {
  const today = todayFor(profile, timezoneOverride);
  return commitments.map((c) => toView(c, today, profile.settings.dueSoonDays));
}

export function makeActivity(
  userId: string,
  action: ActivityAction,
  summary: string,
  ids: { commitmentId?: string | null; conversationId?: string | null } = {},
  meta: Activity['meta'] = {},
  timestamp = nowIso(),
): Activity {
  return {
    activityId: newId('act_'),
    userId,
    commitmentId: ids.commitmentId ?? null,
    conversationId: ids.conversationId ?? null,
    action,
    summary,
    meta,
    timestamp,
  };
}

export async function recordActivity(...args: Parameters<typeof makeActivity>) {
  await getRepository().putActivity(makeActivity(...args));
}

/**
 * Resolve project names to project records, creating missing ones. Names are matched
 * case-insensitively so "project alpha" and "Project Alpha" are the same project.
 */
export async function ensureProjects(userId: string, names: (string | null)[]): Promise<Map<string, Project>> {
  const repo = getRepository();
  const existing = await repo.listProjects(userId);
  const byName = new Map(existing.map((p) => [normalizeName(p.name), p]));
  const result = new Map<string, Project>();
  for (const name of names) {
    if (!name) continue;
    const key = normalizeName(name);
    let project = byName.get(key);
    if (!project) {
      const now = nowIso();
      project = { projectId: newId('prj_'), userId, name: name.trim(), description: null, color: colorForName(key), createdAt: now, updatedAt: now };
      await repo.putProject(project);
      await recordActivity(userId, 'project_created', `Project "${project.name}" created`, {}, { projectId: project.projectId });
      byName.set(key, project);
    }
    result.set(key, project);
  }
  return result;
}
