import type { AiProviderName, FollowUpChannel, FollowUpTone, IgnoredStatement } from '@promisegraph/shared';

export interface ExtractionInput {
  /** Normalised conversation text (transcript noise removed). */
  text: string;
  conversationDate: string;
  timezone: string;
  defaultProject: string | null;
  /** The user's own name, used when a first-person promise has no identifiable speaker. */
  selfName: string | null;
  participants: string[];
}

/** Candidate as produced by a provider, before deterministic post-processing. */
export interface RawCandidate {
  person: string;
  recipient: string | null;
  description: string;
  project: string | null;
  deadlinePhrase: string | null;
  deadline: string | null;
  confidence: number;
  sourceText: string;
  rationale: string | null;
  warnings?: string[];
}

export interface ProviderExtraction {
  candidates: RawCandidate[];
  ignored: IgnoredStatement[];
  modelId: string | null;
  warnings: string[];
}

export interface AssistantRecord {
  id: string;
  person: string;
  recipient: string | null;
  description: string;
  project: string | null;
  deadline: string | null;
  status: string;
  daysUntilDue: number | null;
  conversation: string | null;
}

export interface AnswerInput {
  question: string;
  today: string;
  selfName: string | null;
  intent: string;
  filters: string[];
  records: AssistantRecord[];
  aggregates: Record<string, unknown>;
  totalRecords: number;
}

export interface ProviderAnswer {
  answer: string;
  referencedIds: string[];
  modelId: string | null;
}

export interface FollowUpInput {
  person: string;
  recipient: string | null;
  description: string;
  project: string | null;
  deadline: string | null;
  daysUntilDue: number | null;
  effectiveStatus: string;
  sourceText: string;
  selfName: string | null;
  tone: FollowUpTone;
  channel: FollowUpChannel;
}

export interface ProviderFollowUp {
  subject: string;
  message: string;
  modelId: string | null;
}

export interface AiProvider {
  readonly name: AiProviderName;
  readonly modelId: string | null;
  extract(input: ExtractionInput): Promise<ProviderExtraction>;
  answer(input: AnswerInput): Promise<ProviderAnswer>;
  draftFollowUp(input: FollowUpInput): Promise<ProviderFollowUp>;
}
