import type { ExtractionResult, FollowUpDraft } from '@promisegraph/shared';
import { config } from '../config';
import { AiProviderError } from '../lib/errors';
import { errorFields, log } from '../lib/logger';
import { BedrockProvider } from './bedrock';
import { LocalRulesProvider } from './local-rules';
import { finalizeCandidates } from './postprocess';
import { detectParticipants, normalizeTranscript, splitUtterances } from './text';
import type { AiProvider, AnswerInput, ExtractionInput, FollowUpInput, ProviderAnswer } from './types';

let primary: AiProvider | null = null;
const local = new LocalRulesProvider();

export function getAiProvider(): AiProvider {
  if (!primary) {
    primary =
      config.aiProvider === 'bedrock'
        ? new BedrockProvider(config.region, config.bedrockModelId, config.bedrockAssistantModelId, config.bedrockMaxTokens)
        : local;
  }
  return primary;
}

/**
 * Run extraction with the configured provider and deterministic post-processing.
 * If Bedrock fails, we only fall back to local rules when AI_FALLBACK_TO_LOCAL=true,
 * and the result is then labelled `local-rules` with an explicit warning.
 */
export async function runExtraction(
  rawText: string,
  opts: Omit<ExtractionInput, 'text' | 'participants'>,
): Promise<ExtractionResult> {
  const started = Date.now();
  const text = normalizeTranscript(rawText);
  const input: ExtractionInput = { ...opts, text, participants: detectParticipants(splitUtterances(text)) };
  const provider = getAiProvider();
  const warnings: string[] = [];
  let used: AiProvider = provider;
  let result;
  try {
    result = await provider.extract(input);
  } catch (err) {
    if (provider.name === 'bedrock' && config.aiFallbackToLocal) {
      log.warn('extraction.fallback', errorFields(err));
      warnings.push(`Amazon Bedrock was unavailable (${(err as Error).message}). These results come from the local rule-based extractor instead.`);
      used = local;
      result = await local.extract(input);
    } else {
      throw err instanceof AiProviderError ? err : new AiProviderError((err as Error).message, err);
    }
  }
  const candidates = finalizeCandidates(result.candidates, input);
  const extraction: ExtractionResult = {
    provider: used.name,
    modelId: result.modelId,
    candidates,
    ignored: result.ignored,
    warnings: [...warnings, ...result.warnings],
    durationMs: Date.now() - started,
    extractedAt: new Date().toISOString(),
  };
  log.info('extraction.completed', {
    provider: extraction.provider,
    modelId: extraction.modelId,
    candidates: candidates.length,
    ignored: extraction.ignored.length,
    durationMs: extraction.durationMs,
  });
  return extraction;
}

export async function runAnswer(input: AnswerInput): Promise<ProviderAnswer & { provider: AiProvider['name'] }> {
  const provider = getAiProvider();
  try {
    return { ...(await provider.answer(input)), provider: provider.name };
  } catch (err) {
    if (provider.name === 'bedrock' && config.aiFallbackToLocal) {
      log.warn('assistant.fallback', errorFields(err));
      const r = await local.answer(input);
      return { ...r, answer: `_Amazon Bedrock was unavailable; this answer was generated from templates over your records._\n\n${r.answer}`, provider: 'local-rules' };
    }
    throw err;
  }
}

export async function runFollowUpDraft(input: FollowUpInput): Promise<FollowUpDraft> {
  const started = Date.now();
  const provider = getAiProvider();
  try {
    const r = await provider.draftFollowUp(input);
    return {
      subject: r.subject,
      message: r.message,
      tone: input.tone,
      channel: input.channel,
      provider: provider.name,
      modelId: r.modelId,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    if (provider.name === 'bedrock' && config.aiFallbackToLocal) {
      log.warn('followup.fallback', errorFields(err));
      const r = await local.draftFollowUp(input);
      return {
        subject: r.subject,
        message: r.message,
        tone: input.tone,
        channel: input.channel,
        provider: 'local-rules',
        modelId: null,
        durationMs: Date.now() - started,
      };
    }
    throw err instanceof AiProviderError ? err : new AiProviderError((err as Error).message, err);
  }
}

export type { AnswerInput, FollowUpInput };
