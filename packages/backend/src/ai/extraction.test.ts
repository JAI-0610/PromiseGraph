import { describe, expect, it } from 'vitest';
import { toView, type Commitment } from '@promisegraph/shared';
import { extractWithRules } from './local-rules';
import { finalizeCandidates } from './postprocess';
import { detectParticipants, normalizeTranscript, splitUtterances } from './text';
import type { ExtractionInput, RawCandidate } from './types';
import { planQuery } from '../services/assistant';

const REF = '2026-12-12'; // Saturday

function run(text: string, extra: Partial<ExtractionInput> = {}) {
  const norm = normalizeTranscript(text);
  const input: ExtractionInput = {
    text: norm,
    conversationDate: REF,
    timezone: 'UTC',
    defaultProject: null,
    selfName: null,
    participants: detectParticipants(splitUtterances(norm)),
    ...extra,
  };
  const raw = extractWithRules(input);
  return { ...raw, candidates: finalizeCandidates(raw.candidates, input) };
}

describe('local rule extractor — demo scenario', () => {
  const demo = `Alex: I'll finish the payment integration by Friday.

John: I'll review the code tomorrow.

Sarah: I'll send the final design before Monday.

Alex: I'll also fix the authentication issue next Tuesday.`;

  it('extracts exactly four commitments with correct owners and dates', () => {
    const { candidates } = run(demo, { defaultProject: 'Project Alpha' });
    expect(candidates.map((c) => [c.person, c.description, c.deadline])).toEqual([
      ['Alex', 'Finish the payment integration', '2026-12-18'],
      ['John', 'Review the code', '2026-12-13'],
      ['Sarah', 'Send the final design', '2026-12-13'],
      ['Alex', 'Fix the authentication issue', '2026-12-15'],
    ]);
    for (const c of candidates) {
      expect(c.sourceVerified).toBe(true);
      expect(c.project).toBe('Project Alpha');
      expect(c.status).toBe('pending');
      expect(c.confidence).toBeGreaterThan(0.85);
    }
  });
});

describe('local rule extractor — non-commitments', () => {
  it('ignores questions, suggestions, hypotheticals and plans', () => {
    const { candidates, ignored } = run(`Maria: Will you send the contract tomorrow?
Tom: We should probably refactor the billing module.
Tom: If I have time I'll look at the flaky test.
Tom: Maybe I'll join the call later.
Tom: I'll be out tomorrow.
Tom: I'm going to lunch.
Tom: I'll think about it.`);
    expect(candidates).toHaveLength(0);
    expect(ignored.map((i) => i.reason).sort()).toEqual(['conditional', 'hypothetical', 'other', 'plan', 'plan', 'question', 'suggestion']);
  });

  it('detects recipients from vocatives and "you" in two-person chats', () => {
    const { candidates } = run(`Dana: Can you get me the Q3 numbers?
Lee: Sure, I'll send you the Q3 numbers by Wednesday.`);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({ person: 'Lee', recipient: 'Dana', description: 'Send the Q3 numbers', deadline: '2026-12-16' });
  });

  it('handles action items in meeting notes and tentative wording', () => {
    const { candidates } = run(`Action item: Priya to update the runbook by Dec 20
Omar: I'll try to fix the dashboard bug this week.`);
    expect(candidates[0]).toMatchObject({ person: 'Priya', description: 'Update the runbook', deadline: '2026-12-20' });
    expect(candidates[1].person).toBe('Omar');
    expect(candidates[1].confidence).toBeLessThan(0.7);
  });

  it('parses WebVTT transcripts', () => {
    const { candidates } = run(`WEBVTT

1
00:00:01.000 --> 00:00:04.000
<v Alex>I'll ship the hotfix tomorrow.</v>`);
    expect(candidates[0]).toMatchObject({ person: 'Alex', description: 'Ship the hotfix', deadline: '2026-12-13' });
  });

  it('treats "check if" as whether, not a condition', () => {
    const { candidates } = run(`Kim: I'll check if the migration ran by Monday.`);
    expect(candidates).toHaveLength(1);
  });
});

describe('post-processing guards against hallucinated model output', () => {
  const input: ExtractionInput = {
    text: "Alex: I'll finish the payment integration by Friday.",
    conversationDate: REF,
    timezone: 'UTC',
    defaultProject: null,
    selfName: null,
    participants: ['Alex'],
  };
  const base: RawCandidate = {
    person: 'Alex', recipient: null, description: 'Finish the payment integration', project: null,
    deadlinePhrase: 'by Friday', deadline: '2026-12-19', confidence: 0.95,
    sourceText: "I'll finish the payment integration by Friday.", rationale: null,
  };

  it('corrects a wrong weekday calculation', () => {
    const [c] = finalizeCandidates([base], input);
    expect(c.deadline).toBe('2026-12-18');
    expect(c.deadlineSource).toBe('rule');
    expect(c.warnings.join(' ')).toMatch(/corrected/);
  });

  it('flags invented people and unverifiable source text', () => {
    const [c] = finalizeCandidates([{ ...base, person: 'Zed', sourceText: 'Zed will do everything.' }], input);
    expect(c.sourceVerified).toBe(false);
    expect(c.confidence).toBeLessThan(0.5);
  });

  it('removes deadlines with no supporting phrase', () => {
    const [c] = finalizeCandidates([{ ...base, deadlinePhrase: null, deadline: '2027-01-01', sourceText: '' }], { ...input, text: "Alex: I'll finish the payment integration." });
    expect(c.deadline).toBeNull();
  });
});

describe('assistant retrieval planner', () => {
  const mk = (id: string, person: string, recipient: string | null, deadline: string | null, project: string | null, status: Commitment['status'] = 'pending') =>
    toView({
      commitmentId: id, userId: 'u', conversationId: null, person, recipient, description: `task ${id}`, project, projectId: project,
      deadline, deadlinePhrase: null, deadlineSource: 'rule', status, confidence: 1, sourceText: '', provider: 'manual',
      completedAt: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
    }, REF);
  const views = [
    mk('1', 'Alex', 'John', '2026-12-10', 'Alpha'),
    mk('2', 'Alex', null, '2026-12-14', 'Alpha'),
    mk('3', 'John', 'Alex', '2026-12-20', 'Beta'),
    mk('4', 'Sarah', 'John', '2026-12-01', 'Beta', 'completed'),
  ];
  const projects = [
    { projectId: 'Alpha', userId: 'u', name: 'Alpha', description: null, color: '#000', createdAt: '', updatedAt: '' },
    { projectId: 'Beta', userId: 'u', name: 'Beta', description: null, color: '#000', createdAt: '', updatedAt: '' },
  ];

  it('"What did I promise John?" uses the profile name', () => {
    const plan = planQuery('What did I promise John?', views, projects, 'Alex', REF);
    expect(plan.records.map((r) => r.commitmentId)).toEqual(['1']);
  });
  it('overdue', () => {
    expect(planQuery('Which commitments are overdue?', views, projects, null, REF).records.map((r) => r.commitmentId)).toEqual(['1']);
  });
  it('made by a person', () => {
    expect(planQuery('Show all commitments made by Alex', views, projects, null, REF).records.map((r) => r.commitmentId).sort()).toEqual(['1', '2']);
  });
  it('this week includes overdue for actionable questions', () => {
    const plan = planQuery('What should I complete this week?', views, projects, 'Alex', REF);
    expect(plan.records.map((r) => r.commitmentId).sort()).toEqual(['1']);
  });
  it('project ranking', () => {
    const plan = planQuery('Which project has the most outstanding commitments?', views, projects, null, REF);
    expect(plan.intent).toBe('project_ranking');
    expect(plan.records.every((r) => r.project === 'Alpha')).toBe(true);
  });
});
