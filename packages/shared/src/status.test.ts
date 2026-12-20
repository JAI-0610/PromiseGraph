import { describe, expect, it } from 'vitest';
import { detectScheduleConflicts, summarizeReliability, toView } from './status';
import type { Commitment } from './types';

const REF = '2026-12-15';

function makeCommitment(
  id: string,
  person: string,
  deadline: string | null,
  status: Commitment['status'] = 'pending',
  completedAt: string | null = null,
) {
  return toView(
    {
      commitmentId: id,
      userId: 'u1',
      conversationId: null,
      person,
      recipient: null,
      description: `Task ${id}`,
      project: 'Alpha',
      projectId: 'Alpha',
      deadline,
      deadlinePhrase: null,
      deadlineSource: 'rule',
      status,
      confidence: 1,
      sourceText: '',
      provider: 'manual',
      completedAt,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: completedAt ?? '2026-12-01T00:00:00Z',
    },
    REF,
  );
}

describe('detectScheduleConflicts', () => {
  it('flags same-day and weekly overloads and suggests an open weekday', () => {
    const existing = [
      makeCommitment('1', 'Alex', '2026-12-18'),
      makeCommitment('2', 'Alex', '2026-12-16'),
      makeCommitment('3', 'Alex', '2026-12-17'),
      makeCommitment('4', 'Alex', '2026-12-18', 'completed', '2026-12-14T10:00:00Z'), // closed does not count
    ];
    const drafts = [
      { candidateId: 'c1', person: 'Alex', deadline: '2026-12-18', include: true }, // 2nd open on Dec 18
      { candidateId: 'c2', person: 'Alex', deadline: '2026-12-14', include: true }, // 5th in same week (Dec 14-20)
      { candidateId: 'c3', person: 'Sarah', deadline: '2026-12-18', include: true }, // no conflict
    ];

    const conflicts = detectScheduleConflicts(drafts, existing);
    expect(conflicts.map((c) => [c.candidateId, c.kind])).toEqual([
      ['c1', 'same_day'],
      ['c2', 'heavy_week'],
    ]);
    expect(conflicts[0].suggestedDeadline).toBe('2026-12-21'); // skips Dec 19-20 weekend
  });
});

describe('summarizeReliability', () => {
  it('computes on-time rate and average early/late days per person', () => {
    const views = [
      makeCommitment('1', 'Alex', '2026-12-10', 'completed', '2026-12-08T12:00:00Z'), // +2d early
      makeCommitment('2', 'Alex', '2026-12-12', 'completed', '2026-12-14T12:00:00Z'), // -2d late
      makeCommitment('3', 'Alex', '2026-12-10', 'pending'), // overdue
      makeCommitment('4', 'Sarah', '2026-12-18', 'completed', '2026-12-15T09:00:00Z'), // +3d early
    ];

    const rows = summarizeReliability(views);
    const alex = rows.find((r) => r.person === 'Alex')!;
    expect(alex).toMatchObject({
      total: 3,
      open: 1,
      overdue: 1,
      completed: 2,
      onTimeCompleted: 1,
      lateCompleted: 1,
      onTimeRate: 0.5,
      avgDaysOffset: 0,
    });
    const sarah = rows.find((r) => r.person === 'Sarah')!;
    expect(sarah).toMatchObject({ onTimeRate: 1, avgDaysOffset: 3, completionRate: 1 });
  });
});
