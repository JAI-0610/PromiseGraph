import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import {
  LIMITS,
  type AnalyzeRequest,
  type ConfirmedCandidate,
  type Conversation,
  type ConversationSummary,
  type UserProfile,
} from '@promisegraph/shared';
import { getAiProvider, runExtraction } from '../ai';
import { BedrockProvider } from '../ai/bedrock';
import { config } from '../config';
import { badRequest, conflict, notFound } from '../lib/errors';
import { newId, nowIso } from '../lib/ids';
import { errorFields, log } from '../lib/logger';
import { getRepository } from '../repo';
import { assertOwnedKey, getStorage } from '../storage';
import { createCommitments } from './commitments';
import { recordActivity } from './core';
import { isAudioKey, isImageKey, isVideoKey, transcribeAudioFromS3 } from './transcribe';

export interface ExtractionJob {
  task: 'extract';
  userId: string;
  conversationId: string;
}

let lambdaClient: LambdaClient | null = null;

/**
 * Extraction can take longer than API Gateway's 30 s integration limit, so it runs as a job:
 *  - in AWS: asynchronous invocation of the extraction worker Lambda,
 *  - locally: in-process on the next tick.
 * The client polls GET /conversations/{id} until status is `analyzed` or `failed`.
 */
async function dispatchExtraction(job: ExtractionJob) {
  if (config.isLambda) {
    if (!config.extractFunctionName) throw new Error('EXTRACT_FUNCTION_NAME is not configured');
    lambdaClient ??= new LambdaClient({ region: config.region });
    await lambdaClient.send(
      new InvokeCommand({ FunctionName: config.extractFunctionName, InvocationType: 'Event', Payload: Buffer.from(JSON.stringify(job)) }),
    );
  } else {
    setTimeout(() => {
      runExtractionJob(job).catch((err) => log.error('extraction.job_crashed', errorFields(err)));
    }, 0);
  }
}

export async function analyzeConversation(profile: UserProfile, req: AnalyzeRequest): Promise<Conversation> {
  let text = req.text?.trim() ?? '';
  let isMedia = false;
  if (req.s3Key) {
    assertOwnedKey(profile.userId, req.s3Key);
    if (isImageKey(req.s3Key)) {
      if (config.aiProvider !== 'bedrock') {
        throw badRequest('Screenshot text extraction requires Amazon Bedrock (AI_PROVIDER=bedrock).');
      }
      isMedia = true;
      text = '[Reading screenshot text with Amazon Bedrock Vision…]';
    } else if (isAudioKey(req.s3Key)) {
      if (config.fileStorage !== 's3') {
        throw badRequest(
          'Uploaded audio/video transcription requires Amazon S3 + Amazon Transcribe (FILE_STORAGE=s3). In local mode, use Live Mic recording or paste a transcript.',
        );
      }
      isMedia = true;
      text = isVideoKey(req.s3Key)
        ? '[Transcribing screen recording with Amazon Transcribe…]'
        : '[Transcribing audio with Amazon Transcribe…]';
    } else {
      text = (await getStorage().readText(profile.userId, req.s3Key)).trim();
    }
  }
  if (!text) throw badRequest('The conversation is empty');
  if (!isMedia && text.length > LIMITS.maxConversationChars) {
    throw badRequest(`Conversations are limited to ${LIMITS.maxConversationChars.toLocaleString()} characters; split longer documents.`);
  }
  const now = nowIso();
  const firstLine = text.split('\n').find((l) => l.trim())?.trim() ?? 'Conversation';
  const conversation: Conversation = {
    conversationId: newId('conv_'),
    userId: profile.userId,
    title: req.title?.trim() || (isMedia ? 'Uploaded media' : firstLine.length > 60 ? `${firstLine.slice(0, 57)}…` : firstLine),
    sourceType: req.s3Key && isAudioKey(req.s3Key) ? 'audio' : req.s3Key ? 'upload' : req.sourceType,
    originalText: text,
    conversationDate: req.conversationDate,
    timezone: req.timezone,
    defaultProject: req.defaultProject ?? null,
    s3Key: req.s3Key ?? null,
    status: 'analyzing',
    extraction: null,
    error: null,
    savedCommitmentIds: [],
    isDemo: false,
    createdAt: now,
    updatedAt: now,
  };
  await getRepository().putConversation(conversation);
  await dispatchExtraction({ task: 'extract', userId: profile.userId, conversationId: conversation.conversationId });
  return conversation;
}

export async function runExtractionJob(job: ExtractionJob): Promise<void> {
  const repo = getRepository();
  const conversation = await repo.getConversation(job.userId, job.conversationId);
  if (!conversation || conversation.status !== 'analyzing') return;
  const profile = await repo.getProfile(job.userId);
  try {
    let sourceText = conversation.originalText;
    if (conversation.s3Key && isImageKey(conversation.s3Key)) {
      const provider = getAiProvider();
      if (!(provider instanceof BedrockProvider)) {
        throw new Error('Screenshot extraction requires Amazon Bedrock');
      }
      const bytes = await getStorage().readBytes(job.userId, conversation.s3Key);
      const lower = conversation.s3Key.toLowerCase();
      const fmt: 'png' | 'jpeg' | 'webp' = lower.endsWith('.png') ? 'png' : lower.endsWith('.webp') ? 'webp' : 'jpeg';
      sourceText = (await provider.extractTextFromImage(bytes, fmt)).slice(0, LIMITS.maxConversationChars);
    } else if (conversation.s3Key && isAudioKey(conversation.s3Key) && config.fileStorage === 's3' && config.uploadBucket) {
      sourceText = (await transcribeAudioFromS3(config.uploadBucket, conversation.s3Key, conversation.conversationId)).slice(
        0,
        LIMITS.maxConversationChars,
      );
    }
    const extraction = await runExtraction(sourceText, {
      conversationDate: conversation.conversationDate,
      timezone: conversation.timezone,
      defaultProject: conversation.defaultProject,
      selfName: profile?.settings.displayName ?? null,
    });
    await repo.putConversation({
      ...conversation,
      originalText: sourceText,
      status: 'analyzed',
      extraction,
      error: null,
      updatedAt: nowIso(),
    });
    await recordActivity(
      job.userId,
      'conversation_analyzed',
      `"${conversation.title}" analyzed — ${extraction.candidates.length} commitment${extraction.candidates.length === 1 ? '' : 's'} found`,
      { conversationId: conversation.conversationId },
      { provider: extraction.provider, candidates: extraction.candidates.length },
    );
  } catch (err) {
    log.error('extraction.failed', { conversationId: conversation.conversationId, ...errorFields(err) });
    await repo.putConversation({ ...conversation, status: 'failed', error: (err as Error).message || 'Extraction failed', updatedAt: nowIso() });
  }
}

export async function retryAnalysis(userId: string, conversationId: string): Promise<Conversation> {
  const repo = getRepository();
  const c = await repo.getConversation(userId, conversationId);
  if (!c) throw notFound('Conversation');
  if (c.status === 'saved') throw conflict('This conversation has already been saved');
  const next: Conversation = { ...c, status: 'analyzing', error: null, extraction: null, updatedAt: nowIso() };
  await repo.putConversation(next);
  await dispatchExtraction({ task: 'extract', userId, conversationId });
  return next;
}

export async function getConversation(userId: string, conversationId: string): Promise<Conversation> {
  const repo = getRepository();
  const c = await repo.getConversation(userId, conversationId);
  if (!c) throw notFound('Conversation');
  // A worker that crashed or hit its timeout never reports back; surface that instead of polling forever.
  if (c.status === 'analyzing' && Date.now() - Date.parse(c.updatedAt) > STALE_ANALYSIS_MS) {
    const failed: Conversation = { ...c, status: 'failed', error: 'Extraction did not finish in time. Please retry.', updatedAt: nowIso() };
    await repo.putConversation(failed);
    log.warn('extraction.stale', { userId, conversationId });
    return failed;
  }
  return c;
}

/** Longer than the extraction worker's Lambda timeout (300 s in infra/template.yaml). */
const STALE_ANALYSIS_MS = 6 * 60 * 1000;

export async function listConversationSummaries(userId: string): Promise<ConversationSummary[]> {
  const items = await getRepository().listConversations(userId);
  return items
    .map(({ originalText, extraction, ...rest }) => ({
      ...rest,
      candidateCount: extraction?.candidates.length ?? 0,
      preview: originalText.slice(0, 160),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveConversationCommitments(userId: string, conversationId: string, items: ConfirmedCandidate[]) {
  const repo = getRepository();
  const conversation = await repo.getConversation(userId, conversationId);
  if (!conversation) throw notFound('Conversation');
  if (conversation.status === 'analyzing') throw conflict('Extraction is still running');
  const provider = conversation.extraction?.provider ?? 'manual';
  const created = await createCommitments(userId, items, { conversationId, provider });
  await repo.putConversation({
    ...conversation,
    status: 'saved',
    savedCommitmentIds: [...conversation.savedCommitmentIds, ...created.map((c) => c.commitmentId)],
    updatedAt: nowIso(),
  });
  return created;
}

export async function deleteConversation(userId: string, conversationId: string, withCommitments: boolean) {
  const repo = getRepository();
  const c = await repo.getConversation(userId, conversationId);
  if (!c) throw notFound('Conversation');
  if (withCommitments) {
    for (const cm of await repo.listCommitmentsByConversation(userId, conversationId)) {
      await repo.deleteCommitment(userId, cm.commitmentId);
    }
  }
  await repo.deleteConversation(userId, conversationId);
  if (c.s3Key) {
    await getStorage()
      .deleteObject(userId, c.s3Key)
      .catch((err) => log.warn('storage.delete_failed', { conversationId, s3Key: c.s3Key, ...errorFields(err) }));
  }
}
