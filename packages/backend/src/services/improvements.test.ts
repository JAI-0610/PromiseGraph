import { SESClient } from '@aws-sdk/client-ses';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toView, type Commitment } from '@promisegraph/shared';
import { config } from '../config';
import { LocalDiskStorage } from '../storage';
import { draftFollowUpWithTemplates } from '../ai/local-rules';
import { planQuery } from './assistant';
import { runDeadlineMonitor } from './monitor';
import { formatDiarizedTranscript } from './transcribe';
import { getRepository } from '../repo';

const tempDirs: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('LocalDiskStorage cleanup', () => {
  it('deletes individual uploads and all uploads for a user', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pg-storage-'));
    tempDirs.push(dir);
    const storage = new LocalDiskStorage(dir);

    const p1 = await storage.presignUpload('user-1', 'notes.txt', 'text/plain');
    const p2 = await storage.presignUpload('user-1', 'call.vtt', 'text/vtt');
    const pOther = await storage.presignUpload('user-2', 'other.txt', 'text/plain');

    storage.writeUpload(p1.s3Key, Buffer.from('hello'));
    storage.writeUpload(p2.s3Key, Buffer.from('world'));
    storage.writeUpload(pOther.s3Key, Buffer.from('keep'));

    expect(existsSync(storage.pathFor(p1.s3Key))).toBe(true);
    await storage.deleteObject('user-1', p1.s3Key);
    expect(existsSync(storage.pathFor(p1.s3Key))).toBe(false);
    expect(existsSync(storage.pathFor(p2.s3Key))).toBe(true);

    await storage.deleteUserUploads('user-1');
    expect(existsSync(storage.pathFor(p2.s3Key))).toBe(false);
    expect(existsSync(storage.pathFor(pOther.s3Key))).toBe(true);
  });
});

describe('assistant topic keyword matching', () => {
  const REF = '2026-12-12';
  const mk = (id: string, person: string, description: string, deadline: string) =>
    toView(
      {
        commitmentId: id,
        userId: 'u',
        conversationId: null,
        person,
        recipient: null,
        description,
        project: 'Alpha',
        projectId: 'Alpha',
        deadline,
        deadlinePhrase: null,
        deadlineSource: 'rule',
        status: 'pending',
        confidence: 1,
        sourceText: description,
        provider: 'manual',
        completedAt: null,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      } satisfies Commitment,
      REF,
    );

  it('narrows records when topic keywords appear in the question', () => {
    const views = [
      mk('1', 'Alex', 'Fix the authentication issue on login', '2026-12-15'),
      mk('2', 'Alex', 'Finish the payment integration', '2026-12-18'),
    ];
    const projects = [{ projectId: 'Alpha', userId: 'u', name: 'Alpha', description: null, color: '#000', createdAt: '', updatedAt: '' }];

    const plan = planQuery('What did Alex promise about authentication?', views, projects, 'Alex', REF);
    expect(plan.records.map((r) => r.commitmentId)).toEqual(['1']);
    expect(plan.filters).toContain('topic: authentication');
  });
});

describe('deadline monitor SES digest', () => {
  it('sends one email digest per user when emailReminders and sesFromEmail are set', async () => {
    const repo = getRepository();
    const uid = `ses-test-${Date.now()}`;
    await repo.putProfile({
      userId: uid,
      email: 'alex@example.com',
      name: 'Alex',
      createdAt: '2026-12-01T00:00:00Z',
      settings: { displayName: 'Alex', timezone: 'UTC', dueSoonDays: 3, emailReminders: true },
    });
    await repo.putCommitment({
      commitmentId: `cmt_${Date.now()}`,
      userId: uid,
      conversationId: null,
      person: 'Alex',
      recipient: 'John',
      description: 'Send deployment notes',
      project: null,
      projectId: null,
      deadline: '2026-12-13',
      deadlinePhrase: 'tomorrow',
      deadlineSource: 'rule',
      status: 'pending',
      confidence: 1,
      sourceText: 'Send deployment notes tomorrow.',
      provider: 'manual',
      completedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    });

    const prevFrom = config.sesFromEmail;
    config.sesFromEmail = 'noreply@promisegraph.test';
    const sendSpy = vi.spyOn(SESClient.prototype, 'send').mockResolvedValue({} as never);
    try {
      const res = await runDeadlineMonitor({ userId: uid, now: new Date('2026-12-12T10:00:00Z') });
      expect(res.notifications).toBe(1);
      expect(res.emailsSent).toBe(1);
      expect(sendSpy).toHaveBeenCalledTimes(1);
    } finally {
      config.sesFromEmail = prevFrom;
      await repo.deleteAllUserData(uid);
    }
  });
});

describe('Amazon Transcribe diarized formatter', () => {
  it('groups words into Speaker N lines', () => {
    const text = formatDiarizedTranscript({
      results: {
        speaker_labels: {
          segments: [
            { speaker_label: 'spk_0', items: [{ start_time: '0.1' }, { start_time: '0.4' }] },
            { speaker_label: 'spk_1', items: [{ start_time: '1.0' }, { start_time: '1.3' }] },
          ],
        },
        items: [
          { start_time: '0.1', type: 'pronunciation', alternatives: [{ content: 'I' }] },
          { start_time: '0.4', type: 'pronunciation', alternatives: [{ content: 'will' }] },
          { type: 'punctuation', alternatives: [{ content: '.' }] },
          { start_time: '1.0', type: 'pronunciation', alternatives: [{ content: 'Sounds' }] },
          { start_time: '1.3', type: 'pronunciation', alternatives: [{ content: 'good' }] },
          { type: 'punctuation', alternatives: [{ content: '!' }] },
        ],
      },
    });
    expect(text).toBe('Speaker 0: I will.\nSpeaker 1: Sounds good!');
  });
});

describe('follow-up template generator', () => {
  it('formats chat and email nudges cleanly', () => {
    const draft = draftFollowUpWithTemplates({
      person: 'Sarah',
      recipient: 'Alex',
      description: 'Send final design',
      project: 'Northwind',
      deadline: '2026-12-13',
      daysUntilDue: -2,
      effectiveStatus: 'overdue',
      sourceText: "I'll send the final design before Monday.",
      selfName: 'Alex',
      tone: 'direct',
      channel: 'email',
    });
    expect(draft.subject).toContain('Send final design');
    expect(draft.message).toContain('Hi Sarah');
    expect(draft.message).toContain('2 days ago');
    expect(draft.message).toContain('Reference: "I\'ll send the final design before Monday."');
  });
});
