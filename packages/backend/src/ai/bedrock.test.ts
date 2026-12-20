import { BedrockRuntimeClient, type ConverseCommandOutput } from '@aws-sdk/client-bedrock-runtime';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BedrockProvider } from './bedrock';

function toolResponse(name: string, input: unknown, stopReason: ConverseCommandOutput['stopReason'] = 'tool_use'): ConverseCommandOutput {
  return {
    $metadata: {},
    stopReason,
    output: { message: { role: 'assistant', content: [{ toolUse: { toolUseId: 't1', name, input: input as never } }] } },
    usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    metrics: undefined,
  };
}

function textResponse(text: string, stopReason: ConverseCommandOutput['stopReason'] = 'end_turn'): ConverseCommandOutput {
  return {
    $metadata: {},
    stopReason,
    output: { message: { role: 'assistant', content: [{ text }] } },
    usage: { inputTokens: 80, outputTokens: 30, totalTokens: 110 },
    metrics: undefined,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BedrockProvider', () => {
  const provider = new BedrockProvider('us-east-1', 'model-extract', 'model-assist', 4096);

  it('extracts commitments from toolUse output', async () => {
    const sendSpy = vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValueOnce(
      toolResponse('record_commitments', {
        commitments: [
          {
            person: 'Alex',
            recipient: 'John',
            commitment: 'Finish the payment integration',
            project: 'Alpha',
            deadline_phrase: 'by Friday',
            deadline: '2026-12-18',
            confidence: 0.95,
            source_text: "I'll finish the payment integration by Friday.",
            rationale: 'First-person promise.',
          },
        ],
        ignored_statements: [],
      }) as never,
    );

    const out = await provider.extract({
      text: "Alex: I'll finish the payment integration by Friday.",
      conversationDate: '2026-12-12',
      timezone: 'UTC',
      defaultProject: null,
      selfName: null,
      participants: ['Alex'],
    });

    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(out.candidates).toHaveLength(1);
    expect(out.candidates[0]).toMatchObject({ person: 'Alex', recipient: 'John', deadline: '2026-12-18' });
  });

  it('falls back to JSON inside text when toolUse is omitted', async () => {
    vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValueOnce(
      textResponse(
        'Here is the JSON:\n{"commitments":[{"person":"Alex","recipient":null,"commitment":"Ship hotfix","project":null,"deadline_phrase":null,"deadline":null,"confidence":0.9,"source_text":"I will ship hotfix.","rationale":null}],"ignored_statements":[]}',
      ) as never,
    );

    const out = await provider.extract({
      text: 'Alex: I will ship hotfix.',
      conversationDate: '2026-12-12',
      timezone: 'UTC',
      defaultProject: null,
      selfName: null,
      participants: ['Alex'],
    });

    expect(out.candidates[0].description).toBe('Ship hotfix');
  });

  it('forwards validation feedback on assistant retry', async () => {
    const prompts: string[] = [];
    vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockImplementation((async (cmd: { input?: { messages?: { content?: { text?: string }[] }[] } }) => {
      prompts.push(cmd.input?.messages?.[0]?.content?.[0]?.text ?? '');
      if (prompts.length === 1) {
        return toolResponse('answer_question', { answer: '', referenced_ids: [] });
      }
      return toolResponse('answer_question', { answer: 'You have 1 overdue promise.', referenced_ids: ['cmt_1'] });
    }) as never);

    const res = await provider.answer({
      question: 'What is overdue?',
      today: '2026-12-12',
      selfName: 'Alex',
      intent: 'list',
      filters: ['overdue'],
      records: [],
      aggregates: {},
      totalRecords: 1,
    });

    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('Your previous answer could not be used:');
    expect(res.answer).toBe('You have 1 overdue promise.');
    expect(res.referencedIds).toEqual(['cmt_1']);
  });

  it('retries when response hits max_tokens and surfaces clear AWS error hints', async () => {
    const sendSpy = vi
      .spyOn(BedrockRuntimeClient.prototype, 'send')
      .mockResolvedValueOnce(textResponse('truncated', 'max_tokens') as never)
      .mockResolvedValueOnce(
        toolResponse('answer_question', { answer: 'Done.', referenced_ids: [] }) as never,
      );

    const res = await provider.answer({
      question: 'Summary?',
      today: '2026-12-12',
      selfName: null,
      intent: 'list',
      filters: [],
      records: [],
      aggregates: {},
      totalRecords: 0,
    });
    expect(sendSpy).toHaveBeenCalledTimes(2);
    expect(res.answer).toBe('Done.');

    const err = Object.assign(new Error('nope'), { name: 'ValidationException' });
    vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockRejectedValueOnce(err as never);
    await expect(
      provider.answer({
        question: 'Summary?',
        today: '2026-12-12',
        selfName: null,
        intent: 'list',
        filters: [],
        records: [],
        aggregates: {},
        totalRecords: 0,
      }),
    ).rejects.toThrow(/check BEDROCK_MODEL_ID/);
  });

  it('drafts a follow-up nudge via draft_follow_up tool', async () => {
    vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValueOnce(
      toolResponse('draft_follow_up', {
        subject: 'Checking in on payment integration',
        message: 'Hey Alex, wanted to check in on the payment integration due Friday.',
      }) as never,
    );

    const draft = await provider.draftFollowUp({
      person: 'Alex',
      recipient: 'John',
      description: 'Finish payment integration',
      project: 'Alpha',
      deadline: '2026-12-18',
      daysUntilDue: 3,
      effectiveStatus: 'due_soon',
      sourceText: "I'll finish the payment integration by Friday.",
      selfName: 'John',
      tone: 'polite',
      channel: 'chat',
    });

    expect(draft.subject).toBe('Checking in on payment integration');
    expect(draft.message).toContain('payment integration');
  });
});
