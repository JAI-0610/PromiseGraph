/**
 * Core domain types shared by the backend (Lambda + local server) and the frontend.
 * The DynamoDB item layout lives in the backend repository; these are the API shapes.
 */

/** Lifecycle status persisted in the database. Only the user (or a trusted integration) changes it. */
export type StoredStatus = 'pending' | 'completed' | 'cancelled';

/** Status shown to users. `due_soon` and `overdue` are derived from the deadline at read time. */
export type EffectiveStatus = 'pending' | 'due_soon' | 'overdue' | 'completed' | 'cancelled';

/** Which engine produced an extraction or answer. Never conflated: the UI always shows this. */
export type AiProviderName = 'bedrock' | 'local-rules';

/** How a deadline was determined. */
export type DeadlineSource = 'rule' | 'model' | 'user' | 'none';

export type ConversationSourceType = 'paste' | 'upload' | 'meeting-notes' | 'transcript' | 'audio';

export type FollowUpTone = 'polite' | 'friendly' | 'direct';
export type FollowUpChannel = 'chat' | 'email';

export interface FollowUpDraft {
  subject: string;
  message: string;
  tone: FollowUpTone;
  channel: FollowUpChannel;
  provider: AiProviderName;
  modelId: string | null;
  durationMs: number;
}

export interface ScheduleConflict {
  candidateId: string;
  person: string;
  deadline: string;
  sameDayCount: number;
  sameWeekCount: number;
  kind: 'same_day' | 'heavy_week';
  message: string;
  suggestedDeadline: string | null;
}

export interface PersonReliability {
  person: string;
  total: number;
  open: number;
  overdue: number;
  completed: number;
  cancelled: number;
  onTimeCompleted: number;
  lateCompleted: number;
  /** Share of dated completed promises finished on or before their deadline (0..1), or null if none. */
  onTimeRate: number | null;
  /** Average days early (>0) or late (<0) for dated completed promises, or null if none. */
  avgDaysOffset: number | null;
  /** Completion rate across non-cancelled commitments (0..1). */
  completionRate: number;
}

export interface UserSettings {
  /** The name the user goes by in conversations; used to answer "what did I promise". */
  displayName: string | null;
  /** IANA timezone used to resolve relative deadlines and decide what is overdue. */
  timezone: string;
  /** A pending commitment due within this many days is flagged "due soon". */
  dueSoonDays: number;
  /** Send an email digest via Amazon SES when deadlines become due soon, due today, or overdue. */
  emailReminders?: boolean;
  /** User's role or title (e.g. Software Engineer, PM, Student). */
  role?: string | null;
  /** Team, company, or organization name. */
  organization?: string | null;
  /** Optional short bio or focus area. */
  bio?: string | null;
  /** True once the user has completed the profile creation flow. */
  profileCompleted?: boolean;
}

export interface UserProfile {
  userId: string;
  email: string | null;
  name: string | null;
  createdAt: string;
  settings: UserSettings;
}

export interface Commitment {
  commitmentId: string;
  userId: string;
  conversationId: string | null;
  /** Person making the promise. */
  person: string;
  /** Person receiving the promise, when stated. */
  recipient: string | null;
  description: string;
  project: string | null;
  projectId: string | null;
  /** ISO calendar date (YYYY-MM-DD) in the user's timezone, or null when no deadline was stated. */
  deadline: string | null;
  /** The phrase the deadline was derived from, e.g. "by Friday". */
  deadlinePhrase: string | null;
  deadlineSource: DeadlineSource;
  status: StoredStatus;
  confidence: number;
  sourceText: string;
  provider: AiProviderName | 'manual' | 'seed';
  completedAt: string | null;
  /** Deadline-monitor bookkeeping: which reminder kinds were already sent (value = ISO date sent). */
  remindersSent?: Partial<Record<NotificationKind, string>>;
  createdAt: string;
  updatedAt: string;
}

/** Commitment enriched with its derived status for display. */
export interface CommitmentView extends Commitment {
  effectiveStatus: EffectiveStatus;
  /** Days until the deadline (negative when overdue); null without a deadline. */
  daysUntilDue: number | null;
}

/** A commitment proposed by the extractor, awaiting user review. */
export interface CommitmentCandidate {
  candidateId: string;
  person: string;
  recipient: string | null;
  description: string;
  project: string | null;
  deadline: string | null;
  deadlinePhrase: string | null;
  deadlineSource: DeadlineSource;
  status: 'pending';
  confidence: number;
  sourceText: string;
  /** True when sourceText was found verbatim (whitespace-insensitive) in the input. */
  sourceVerified: boolean;
  /** Short explanation of why this counts as a commitment. */
  rationale: string | null;
  warnings: string[];
}

/** A statement the extractor deliberately did NOT treat as a commitment. */
export interface IgnoredStatement {
  text: string;
  speaker: string | null;
  reason: 'question' | 'suggestion' | 'hypothetical' | 'plan' | 'past' | 'conditional' | 'other';
  explanation: string | null;
}

export interface ExtractionResult {
  provider: AiProviderName;
  modelId: string | null;
  candidates: CommitmentCandidate[];
  ignored: IgnoredStatement[];
  warnings: string[];
  durationMs: number;
  extractedAt: string;
}

/** analyzing → analyzed → saved, or analyzing → failed. */
export type ConversationStatus = 'analyzing' | 'analyzed' | 'failed' | 'saved';

export interface Conversation {
  conversationId: string;
  userId: string;
  title: string;
  sourceType: ConversationSourceType;
  originalText: string;
  /** The calendar date the conversation took place (YYYY-MM-DD); relative deadlines resolve from here. */
  conversationDate: string;
  timezone: string;
  defaultProject: string | null;
  s3Key: string | null;
  status: ConversationStatus;
  extraction: ExtractionResult | null;
  /** Human-readable failure reason when status = failed. */
  error: string | null;
  savedCommitmentIds: string[];
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ConversationSummary = Omit<Conversation, 'originalText' | 'extraction'> & {
  candidateCount: number;
  preview: string;
};

export interface Project {
  projectId: string;
  userId: string;
  name: string;
  description: string | null;
  color: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary extends Project {
  total: number;
  open: number;
  overdue: number;
  dueSoon: number;
  completed: number;
  completionRate: number;
  people: string[];
}

export type ActivityAction =
  | 'conversation_analyzed'
  | 'commitment_created'
  | 'commitment_updated'
  | 'status_changed'
  | 'commitment_deleted'
  | 'reminder_due_soon'
  | 'overdue_detected'
  | 'project_created'
  | 'demo_seeded';

export interface Activity {
  activityId: string;
  userId: string;
  commitmentId: string | null;
  conversationId: string | null;
  action: ActivityAction;
  summary: string;
  meta: Record<string, string | number | boolean | null>;
  timestamp: string;
}

export type NotificationKind = 'due_soon' | 'due_today' | 'overdue';

export interface AppNotification {
  notificationId: string;
  userId: string;
  commitmentId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
}

export interface DashboardStats {
  total: number;
  pending: number;
  dueSoon: number;
  overdue: number;
  completed: number;
  cancelled: number;
  /** completed / (total - cancelled), 0..1 */
  completionRate: number;
}

export interface AssistantReference {
  commitmentId: string;
  label: string;
}

export interface AssistantAnswer {
  answer: string;
  provider: AiProviderName;
  modelId: string | null;
  references: CommitmentView[];
  retrieval: {
    filters: string[];
    matched: number;
    total: number;
  };
  durationMs: number;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface SystemInfo {
  aiProvider: AiProviderName;
  modelId: string | null;
  storage: 'dynamodb' | 'local-file';
  fileStorage: 's3' | 'local-disk';
  auth: 'cognito' | 'local-dev';
  region: string | null;
  version: string;
}
