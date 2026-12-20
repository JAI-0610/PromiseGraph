import {
  BedrockRuntimeClient,
  ConverseCommand,
  type ContentBlock,
  type ConverseCommandOutput,
  type Message,
} from '@aws-sdk/client-bedrock-runtime';
import { formatZodError, modelAnswerSchema, modelExtractionSchema, modelFollowUpSchema } from '@promisegraph/shared';
import type { z } from 'zod';
import { AiProviderError } from '../lib/errors';
import { errorFields, log } from '../lib/logger';
import {
  ANSWER_TOOL,
  ASSISTANT_SYSTEM_PROMPT,
  EXTRACTION_PROMPT_VERSION,
  EXTRACTION_SYSTEM_PROMPT,
  FOLLOW_UP_SYSTEM_PROMPT,
  FOLLOW_UP_TOOL,
  RECORD_COMMITMENTS_TOOL,
  buildAssistantUserPrompt,
  buildExtractionUserPrompt,
  buildFollowUpUserPrompt,
} from './prompts';
import type { AiProvider, AnswerInput, ExtractionInput, FollowUpInput, ProviderAnswer, ProviderExtraction, ProviderFollowUp } from './types';

type ToolSpec = { name: string; description: string; inputSchema: unknown };

/**
 * Amazon Bedrock provider using the model-agnostic Converse API (AWS SDK v3).
 *
 * Structured output: we expose a single tool whose JSON schema is the output contract and
 * instruct the model to call it. We use toolChoice "auto" because current Claude models on
 * Bedrock reject forced tool choice; if the model answers in text instead, we fall back to
 * parsing a JSON object from the text. Either way the payload is validated with zod and the
 * call is retried once with the validation errors fed back.
 */
export class BedrockProvider implements AiProvider {
  readonly name = 'bedrock' as const;
  private readonly client: BedrockRuntimeClient;

  constructor(
    region: string,
    readonly modelId: string,
    private readonly assistantModelId: string,
    private readonly maxTokens: number,
  ) {
    this.client = new BedrockRuntimeClient({ region, maxAttempts: 3 });
  }

  private async converse(modelId: string, system: string, userText: string, tool: ToolSpec): Promise<ConverseCommandOutput> {
    const messages: Message[] = [{ role: 'user', content: [{ text: userText }] }];
    try {
      return await this.client.send(
        new ConverseCommand({
          modelId,
          system: [{ text: system }],
          messages,
          toolConfig: {
            tools: [{ toolSpec: { name: tool.name, description: tool.description, inputSchema: { json: tool.inputSchema as never } } }],
            toolChoice: { auto: {} },
          },
          inferenceConfig: { maxTokens: this.maxTokens },
        }),
      );
    } catch (err) {
      const name = (err as { name?: string }).name ?? 'Error';
      const hint =
        name === 'AccessDeniedException'
          ? 'Bedrock denied access — enable model access for this model in the Bedrock console and check the Lambda IAM role.'
          : name === 'ValidationException'
            ? `Bedrock rejected the request — check BEDROCK_MODEL_ID ("${modelId}") is a valid model or inference profile in this region.`
            : name === 'ThrottlingException'
              ? 'Bedrock is throttling requests — try again shortly.'
              : `Bedrock call failed (${name}).`;
      log.error('bedrock.error', { modelId, ...errorFields(err) });
      throw new AiProviderError(hint, err);
    }
  }

  /** Pull the tool input (preferred) or a JSON object from the text response. */
  private static payload(out: ConverseCommandOutput, toolName: string): unknown {
    const blocks: ContentBlock[] = out.output?.message?.content ?? [];
    for (const b of blocks) {
      if (b.toolUse && b.toolUse.name === toolName) return b.toolUse.input;
    }
    const text = blocks.map((b) => b.text ?? '').join('\n');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    return undefined;
  }

  private async structuredCall<S extends z.ZodTypeAny>(
    modelId: string,
    system: string,
    buildUser: (feedback?: string) => string,
    tool: ToolSpec,
    schema: S,
    event: string,
  ): Promise<z.infer<S>> {
    let feedback: string | undefined;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const started = Date.now();
      const out = await this.converse(modelId, system, buildUser(feedback), tool);
      const raw = BedrockProvider.payload(out, tool.name);
      log.info(`${event}.response`, {
        modelId,
        attempt,
        stopReason: out.stopReason,
        inputTokens: out.usage?.inputTokens,
        outputTokens: out.usage?.outputTokens,
        latencyMs: out.metrics?.latencyMs ?? Date.now() - started,
      });
      if (out.stopReason === 'max_tokens') {
        feedback = 'the response was cut off at the token limit; be more concise';
        continue;
      }
      if (raw === undefined) {
        feedback = `you did not call the ${tool.name} tool`;
        continue;
      }
      const parsed = schema.safeParse(raw);
      if (parsed.success) return parsed.data;
      feedback = `the tool arguments failed validation: ${JSON.stringify(formatZodError(parsed.error)).slice(0, 800)}`;
      log.warn(`${event}.invalid`, { modelId, attempt, feedback });
    }
    throw new AiProviderError(`Bedrock returned output that failed validation twice (${feedback}).`);
  }

  async extract(input: ExtractionInput): Promise<ProviderExtraction> {
    const data = await this.structuredCall(
      this.modelId,
      EXTRACTION_SYSTEM_PROMPT,
      (fb) => buildExtractionUserPrompt(input, fb),
      RECORD_COMMITMENTS_TOOL,
      modelExtractionSchema,
      'extraction.bedrock',
    );
    return {
      modelId: this.modelId,
      warnings: [],
      candidates: data.commitments.map((c) => ({
        person: c.person,
        recipient: c.recipient,
        description: c.commitment,
        project: c.project,
        deadlinePhrase: c.deadline_phrase,
        deadline: c.deadline,
        confidence: c.confidence,
        sourceText: c.source_text,
        rationale: c.rationale,
      })),
      ignored: data.ignored_statements.map((i) => ({ text: i.text, speaker: i.speaker, reason: i.reason, explanation: i.explanation })),
    };
  }

  async answer(input: AnswerInput): Promise<ProviderAnswer> {
    const data = await this.structuredCall(
      this.assistantModelId,
      ASSISTANT_SYSTEM_PROMPT,
      (fb) => buildAssistantUserPrompt(input, fb),
      ANSWER_TOOL,
      modelAnswerSchema,
      'assistant.bedrock',
    );
    return { answer: data.answer, referencedIds: data.referenced_ids, modelId: this.assistantModelId };
  }

  async extractTextFromImage(bytes: Uint8Array, format: 'png' | 'jpeg' | 'webp'): Promise<string> {
    try {
      const out = await this.client.send(
        new ConverseCommand({
          modelId: this.modelId,
          messages: [
            {
              role: 'user',
              content: [
                { image: { format, source: { bytes } } },
                {
                  text: 'Transcribe all visible text from this screenshot verbatim. Preserve speaker names as "Name: message" lines where visible (for chats, emails, meeting notes, or task boards). Output only the transcribed text with no commentary.',
                },
              ],
            },
          ],
          inferenceConfig: { maxTokens: this.maxTokens },
        }),
      );
      const text = (out.output?.message?.content ?? []).map((b) => b.text ?? '').join('\n').trim();
      if (!text) throw new AiProviderError('No readable text found in screenshot.');
      return text;
    } catch (err) {
      if (err instanceof AiProviderError) throw err;
      log.error('bedrock.vision_error', { modelId: this.modelId, ...errorFields(err) });
      throw new AiProviderError('Failed to read text from screenshot via Amazon Bedrock.', err);
    }
  }

  async draftFollowUp(input: FollowUpInput): Promise<ProviderFollowUp> {
    const data = await this.structuredCall(
      this.assistantModelId,
      FOLLOW_UP_SYSTEM_PROMPT,
      (fb) => buildFollowUpUserPrompt(input, fb),
      FOLLOW_UP_TOOL,
      modelFollowUpSchema,
      'followup.bedrock',
    );
    return { subject: data.subject, message: data.message, modelId: this.assistantModelId };
  }
}

export { EXTRACTION_PROMPT_VERSION };
