import { z } from 'zod';
import { isIsoDate, isValidTimezone } from './dates';

/** Limits shared by client-side and server-side validation. */
export const LIMITS = {
  maxConversationChars: 60_000,
  maxTitleChars: 140,
  maxNameChars: 80,
  maxDescriptionChars: 500,
  maxSourceTextChars: 2_000,
  maxQuestionChars: 500,
  maxUploadBytes: 1_000_000,
  maxImageUploadBytes: 10_000_000,
  maxAudioUploadBytes: 25_000_000,
  maxVideoUploadBytes: 50_000_000,
  maxCandidatesPerSave: 100,
} as const;

const isoDate = z.string().refine(isIsoDate, { message: 'Must be a valid date in YYYY-MM-DD format' });
const nullableIsoDate = isoDate.nullable();
const name = z.string().trim().min(1).max(LIMITS.maxNameChars);
const nullableName = z
  .string()
  .trim()
  .max(LIMITS.maxNameChars)
  .nullable()
  .transform((v) => (v ? v : null));
const timezone = z.string().refine(isValidTimezone, { message: 'Unknown IANA timezone' });

export const sourceTypeSchema = z.enum(['paste', 'upload', 'meeting-notes', 'transcript', 'audio']);
export const storedStatusSchema = z.enum(['pending', 'completed', 'cancelled']);

/** POST /conversations/analyze */
export const analyzeRequestSchema = z
  .object({
    title: z.string().trim().max(LIMITS.maxTitleChars).optional(),
    text: z.string().max(LIMITS.maxConversationChars).optional(),
    s3Key: z.string().max(512).optional(),
    sourceType: sourceTypeSchema.default('paste'),
    conversationDate: isoDate,
    timezone,
    defaultProject: nullableName.optional(),
  })
  .refine((v) => (v.text && v.text.trim().length > 0) || v.s3Key, {
    message: 'Provide conversation text or an uploaded document',
    path: ['text'],
  });
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;

/** A reviewed candidate the user confirms for saving. */
export const confirmedCandidateSchema = z.object({
  candidateId: z.string().max(64).optional(),
  person: name,
  recipient: nullableName.default(null),
  description: z.string().trim().min(1).max(LIMITS.maxDescriptionChars),
  project: nullableName.default(null),
  deadline: nullableIsoDate.default(null),
  deadlinePhrase: z.string().max(120).nullable().default(null),
  deadlineSource: z.enum(['rule', 'model', 'user', 'none']).default('user'),
  confidence: z.number().min(0).max(1).default(1),
  sourceText: z.string().max(LIMITS.maxSourceTextChars).default(''),
});
export type ConfirmedCandidate = z.infer<typeof confirmedCandidateSchema>;

/** POST /conversations/{id}/commitments */
export const saveCandidatesSchema = z.object({
  commitments: z.array(confirmedCandidateSchema).min(1).max(LIMITS.maxCandidatesPerSave),
});

/** POST /commitments (manual entry) */
export const createCommitmentSchema = confirmedCandidateSchema.extend({
  conversationId: z.string().max(64).nullable().default(null),
});

/** PATCH /commitments/{id} */
export const updateCommitmentSchema = z
  .object({
    person: name.optional(),
    recipient: nullableName.optional(),
    description: z.string().trim().min(1).max(LIMITS.maxDescriptionChars).optional(),
    project: nullableName.optional(),
    deadline: nullableIsoDate.optional(),
    status: storedStatusSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });
export type UpdateCommitmentInput = z.infer<typeof updateCommitmentSchema>;

export const createProjectSchema = z.object({
  name,
  description: z.string().trim().max(LIMITS.maxDescriptionChars).nullable().default(null),
});

export const updateProjectSchema = z
  .object({
    name: name.optional(),
    description: z.string().trim().max(LIMITS.maxDescriptionChars).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const updateSettingsSchema = z
  .object({
    displayName: nullableName.optional(),
    timezone: timezone.optional(),
    dueSoonDays: z.number().int().min(0).max(30).optional(),
    emailReminders: z.boolean().optional(),
    role: nullableName.optional(),
    organization: nullableName.optional(),
    bio: z.string().trim().max(300).nullable().optional().transform((v) => (v ? v : null)),
    profileCompleted: z.boolean().optional(),
    name: nullableName.optional(),
    email: z.string().trim().email().max(160).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const assistantQuerySchema = z.object({
  question: z.string().trim().min(2).max(LIMITS.maxQuestionChars),
  timezone: timezone.optional(),
});

export const IMAGE_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const VIDEO_CONTENT_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/webm',
] as const;

export const AUDIO_CONTENT_TYPES = [
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/webm',
  'audio/ogg',
  'video/webm',
] as const;

export const TEXT_CONTENT_TYPES = [
  'text/plain',
  'text/markdown',
  'text/vtt',
  'application/x-subrip',
  'text/csv',
] as const;

export const presignRequestSchema = z
  .object({
    fileName: z.string().trim().min(1).max(200),
    contentType: z.enum([...TEXT_CONTENT_TYPES, ...IMAGE_CONTENT_TYPES, ...AUDIO_CONTENT_TYPES, ...VIDEO_CONTENT_TYPES]),
    size: z.number().int().positive().max(LIMITS.maxVideoUploadBytes),
  })
  .refine(
    (v) => {
      if ((VIDEO_CONTENT_TYPES as readonly string[]).includes(v.contentType)) return v.size <= LIMITS.maxVideoUploadBytes;
      if ((AUDIO_CONTENT_TYPES as readonly string[]).includes(v.contentType)) return v.size <= LIMITS.maxAudioUploadBytes;
      if ((IMAGE_CONTENT_TYPES as readonly string[]).includes(v.contentType)) return v.size <= LIMITS.maxImageUploadBytes;
      return v.size <= LIMITS.maxUploadBytes;
    },
    { message: 'Uploaded file exceeds the size limit for its file type', path: ['size'] },
  );

export const followUpRequestSchema = z.object({
  tone: z.enum(['polite', 'friendly', 'direct']).default('polite'),
  channel: z.enum(['chat', 'email']).default('chat'),
});

export const commitmentQuerySchema = z.object({
  status: z.enum(['pending', 'due_soon', 'overdue', 'completed', 'cancelled', 'open']).optional(),
  person: z.string().max(LIMITS.maxNameChars).optional(),
  project: z.string().max(LIMITS.maxNameChars).optional(),
  conversationId: z.string().max(64).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});

/**
 * Shape the model must return through the `record_commitments` tool.
 * Snake_case mirrors the tool's JSON schema; it is mapped to camelCase after validation.
 */
export const modelCommitmentSchema = z.object({
  person: z.string().trim().min(1).max(LIMITS.maxNameChars),
  recipient: z.string().trim().max(LIMITS.maxNameChars).nullable().optional().transform((v) => v || null),
  commitment: z.string().trim().min(1).max(LIMITS.maxDescriptionChars),
  project: z.string().trim().max(LIMITS.maxNameChars).nullable().optional().transform((v) => v || null),
  deadline_phrase: z.string().trim().max(120).nullable().optional().transform((v) => v || null),
  deadline: z.string().nullable().optional().transform((v) => (v && isIsoDate(v) ? v : null)),
  confidence: z.number().min(0).max(1),
  source_text: z.string().trim().min(1).max(LIMITS.maxSourceTextChars),
  rationale: z.string().trim().max(300).nullable().optional().transform((v) => v || null),
});

export const modelIgnoredSchema = z.object({
  text: z.string().trim().min(1).max(LIMITS.maxSourceTextChars),
  speaker: z.string().trim().max(LIMITS.maxNameChars).nullable().optional().transform((v) => v || null),
  reason: z.enum(['question', 'suggestion', 'hypothetical', 'plan', 'past', 'conditional', 'other']).catch('other'),
  explanation: z.string().trim().max(300).nullable().optional().transform((v) => v || null),
});

export const modelExtractionSchema = z.object({
  commitments: z.array(modelCommitmentSchema).max(200),
  ignored_statements: z.array(modelIgnoredSchema).max(200).optional().default([]),
});
export type ModelExtraction = z.infer<typeof modelExtractionSchema>;

/** Assistant answer shape returned by the model. */
export const modelAnswerSchema = z.object({
  answer: z.string().trim().min(1).max(4000),
  referenced_ids: z.array(z.string().max(64)).max(50).default([]),
});

/** Follow-up nudge shape returned by the model. */
export const modelFollowUpSchema = z.object({
  subject: z.string().trim().min(1).max(140),
  message: z.string().trim().min(1).max(2000),
});

export function formatZodError(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((i) => ({ path: i.path.join('.') || '(root)', message: i.message }));
}
