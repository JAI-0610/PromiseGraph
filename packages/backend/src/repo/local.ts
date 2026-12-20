import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Activity, AppNotification, Commitment, Conversation, Project, UserProfile } from '@promisegraph/shared';
import type { Repository } from './types';

interface UserBucket {
  profile: UserProfile | null;
  conversations: Record<string, Conversation>;
  commitments: Record<string, Commitment>;
  projects: Record<string, Project>;
  activity: Activity[];
  notifications: AppNotification[];
}

interface DbFile {
  version: 1;
  users: Record<string, UserBucket>;
}

const clone = <T>(v: T): T => structuredClone(v);

/**
 * Local development repository: a JSON file on disk with the same per-user isolation
 * semantics as the DynamoDB implementation. Not for production use.
 */
export class LocalFileRepository implements Repository {
  readonly kind = 'local-file' as const;
  private db: DbFile;
  private readonly file: string;

  constructor(dataDir: string) {
    this.file = resolve(dataDir, 'promisegraph-db.json');
    mkdirSync(dirname(this.file), { recursive: true });
    this.db = { version: 1, users: {} };
    if (existsSync(this.file)) {
      try {
        this.db = JSON.parse(readFileSync(this.file, 'utf8')) as DbFile;
      } catch {
        // A crash mid-write can leave an unreadable file; keep it for inspection and start fresh.
        const backup = `${this.file}.corrupt-${Date.now()}`;
        renameSync(this.file, backup);
        console.warn(`[local-repo] ${this.file} was unreadable; moved to ${backup} and started with an empty store.`);
      }
    }
  }

  private bucket(userId: string): UserBucket {
    if (!this.db.users[userId]) {
      this.db.users[userId] = { profile: null, conversations: {}, commitments: {}, projects: {}, activity: [], notifications: [] };
    }
    return this.db.users[userId];
  }

  private flush() {
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.db, null, 2));
    renameSync(tmp, this.file);
  }

  async getProfile(userId: string) {
    return clone(this.db.users[userId]?.profile ?? null);
  }
  async putProfile(profile: UserProfile) {
    this.bucket(profile.userId).profile = clone(profile);
    this.flush();
  }

  async putConversation(c: Conversation) {
    this.bucket(c.userId).conversations[c.conversationId] = clone(c);
    this.flush();
  }
  async getConversation(userId: string, id: string) {
    return clone(this.db.users[userId]?.conversations[id] ?? null);
  }
  async listConversations(userId: string) {
    return clone(Object.values(this.db.users[userId]?.conversations ?? {}));
  }
  async deleteConversation(userId: string, id: string) {
    delete this.bucket(userId).conversations[id];
    this.flush();
  }

  async putCommitment(c: Commitment) {
    this.bucket(c.userId).commitments[c.commitmentId] = clone(c);
    this.flush();
  }
  async putCommitments(cs: Commitment[]) {
    for (const c of cs) this.bucket(c.userId).commitments[c.commitmentId] = clone(c);
    this.flush();
  }
  async getCommitment(userId: string, id: string) {
    return clone(this.db.users[userId]?.commitments[id] ?? null);
  }
  async listCommitments(userId: string) {
    return clone(Object.values(this.db.users[userId]?.commitments ?? {}));
  }
  async listCommitmentsByConversation(userId: string, conversationId: string) {
    return (await this.listCommitments(userId)).filter((c) => c.conversationId === conversationId);
  }
  async listCommitmentsByStatus(userId: string, status: Commitment['status']) {
    return (await this.listCommitments(userId))
      .filter((c) => c.status === status)
      .sort((a, b) => (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31'));
  }
  async deleteCommitment(userId: string, id: string) {
    delete this.bucket(userId).commitments[id];
    this.flush();
  }
  async listOpenCommitmentsDueBy(date: string) {
    const out: Commitment[] = [];
    for (const u of Object.values(this.db.users)) {
      for (const c of Object.values(u.commitments)) {
        if (c.status === 'pending' && c.deadline && c.deadline <= date) out.push(clone(c));
      }
    }
    return out;
  }

  async putProject(p: Project) {
    this.bucket(p.userId).projects[p.projectId] = clone(p);
    this.flush();
  }
  async getProject(userId: string, id: string) {
    return clone(this.db.users[userId]?.projects[id] ?? null);
  }
  async listProjects(userId: string) {
    return clone(Object.values(this.db.users[userId]?.projects ?? {}));
  }
  async deleteProject(userId: string, id: string) {
    delete this.bucket(userId).projects[id];
    this.flush();
  }

  async putActivity(a: Activity) {
    this.bucket(a.userId).activity.push(clone(a));
    this.flush();
  }
  async putActivities(items: Activity[]) {
    for (const a of items) this.bucket(a.userId).activity.push(clone(a));
    this.flush();
  }
  async listActivity(userId: string, limit: number) {
    const items = [...(this.db.users[userId]?.activity ?? [])].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return clone(items.slice(0, limit));
  }

  async putNotification(n: AppNotification) {
    this.bucket(n.userId).notifications.push(clone(n));
    this.flush();
  }
  async listNotifications(userId: string, limit: number) {
    const items = [...(this.db.users[userId]?.notifications ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return clone(items.slice(0, limit));
  }
  async markNotificationsRead(userId: string, ids: string[] | 'all') {
    for (const n of this.bucket(userId).notifications) {
      if (ids === 'all' || ids.includes(n.notificationId)) n.read = true;
    }
    this.flush();
  }

  async deleteAllUserData(userId: string) {
    const b = this.db.users[userId];
    if (!b) return 0;
    const count =
      Object.keys(b.conversations).length + Object.keys(b.commitments).length + Object.keys(b.projects).length +
      b.activity.length + b.notifications.length;
    const profile = b.profile;
    this.db.users[userId] = { profile, conversations: {}, commitments: {}, projects: {}, activity: [], notifications: [] };
    this.flush();
    return count;
  }
}
