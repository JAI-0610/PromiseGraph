import type { Activity, AppNotification, Commitment, Conversation, Project, UserProfile } from '@promisegraph/shared';

/**
 * Persistence boundary. Every method that reads or writes user data takes `userId`
 * and the implementations key all items by it, so one user can never address another
 * user's records. The only cross-user read is `listOpenCommitmentsDueBy`, used solely
 * by the scheduled deadline monitor (never reachable from the HTTP API).
 */
export interface Repository {
  readonly kind: 'dynamodb' | 'local-file';

  getProfile(userId: string): Promise<UserProfile | null>;
  putProfile(profile: UserProfile): Promise<void>;

  putConversation(c: Conversation): Promise<void>;
  getConversation(userId: string, conversationId: string): Promise<Conversation | null>;
  listConversations(userId: string): Promise<Conversation[]>;
  deleteConversation(userId: string, conversationId: string): Promise<void>;

  putCommitment(c: Commitment): Promise<void>;
  putCommitments(cs: Commitment[]): Promise<void>;
  getCommitment(userId: string, commitmentId: string): Promise<Commitment | null>;
  listCommitments(userId: string): Promise<Commitment[]>;
  listCommitmentsByConversation(userId: string, conversationId: string): Promise<Commitment[]>;
  /** Commitments with the given stored status, ordered by deadline (no-deadline last). */
  listCommitmentsByStatus(userId: string, status: Commitment['status']): Promise<Commitment[]>;
  deleteCommitment(userId: string, commitmentId: string): Promise<void>;
  /** Monitor only: pending commitments (all users) with a deadline on or before `date`. */
  listOpenCommitmentsDueBy(date: string): Promise<Commitment[]>;

  putProject(p: Project): Promise<void>;
  getProject(userId: string, projectId: string): Promise<Project | null>;
  listProjects(userId: string): Promise<Project[]>;
  deleteProject(userId: string, projectId: string): Promise<void>;

  putActivity(a: Activity): Promise<void>;
  putActivities(a: Activity[]): Promise<void>;
  listActivity(userId: string, limit: number): Promise<Activity[]>;

  putNotification(n: AppNotification): Promise<void>;
  listNotifications(userId: string, limit: number): Promise<AppNotification[]>;
  markNotificationsRead(userId: string, notificationIds: string[] | 'all'): Promise<void>;

  deleteAllUserData(userId: string): Promise<number>;
}
