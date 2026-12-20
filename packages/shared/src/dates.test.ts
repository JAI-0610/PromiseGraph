import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, resolveDeadline, todayInTimezone, weekdayMon0 } from './dates';
import { computeStats, effectiveStatus, toView } from './status';
import type { Commitment } from './types';

// 2026-12-12 is a Saturday.
const REF = '2026-12-12';

describe('calendar helpers', () => {
  it('computes weekday with Monday = 0', () => {
    expect(weekdayMon0(REF)).toBe(5);
    expect(weekdayMon0('2026-12-14')).toBe(0);
  });
  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-12', '2026-12-18')).toBe(6);
  });
  it('gets today in a timezone', () => {
    const now = new Date('2026-12-12T23:30:00Z');
    expect(todayInTimezone('UTC', now)).toBe('2026-12-12');
    expect(todayInTimezone('Asia/Tokyo', now)).toBe('2026-12-13');
    expect(todayInTimezone('Not/AZone', now)).toBe('2026-12-12');
  });
});

describe('resolveDeadline — demo scenario', () => {
  it.each([
    ["I'll finish the payment integration by Friday.", '2026-12-18', 'by Friday'],
    ["I'll review the code tomorrow.", '2026-12-13', 'tomorrow'],
    ["I'll send the final design before Monday.", '2026-12-13', 'before Monday'],
    ["I'll also fix the authentication issue next Tuesday.", '2026-12-15', 'next Tuesday'],
  ])('%s → %s', (text, date, phrase) => {
    const r = resolveDeadline(text, REF);
    expect(r?.date).toBe(date);
    expect(r?.phrase.toLowerCase()).toBe(phrase.toLowerCase());
  });
});

describe('resolveDeadline — other expressions', () => {
  it.each([
    ['send it today', REF],
    ['by EOD', REF],
    ['in 3 days', '2026-12-15'],
    ['in two weeks', '2026-12-26'],
    ['in 2 business days', '2026-12-15'],
    ['next week', '2026-12-18'],
    ['by the end of next week', '2026-12-18'],
    ['end of the month', '2026-12-31'],
    ['next month', '2027-01-31'],
    ['by December 20', '2026-12-20'],
    ['by Jan 5th', '2027-01-05'],
    ['on the 3rd of January', '2027-01-03'],
    ['due 12/24', '2026-12-24'],
    ['by 2027-02-01', '2027-02-01'],
    ['this Sunday', '2026-12-13'],
    ['this Friday', '2026-12-18'],
    ['the day after tomorrow', '2026-12-14'],
  ])('%s → %s', (text, date) => {
    expect(resolveDeadline(text, REF)?.date).toBe(date);
  });

  it('returns null without a deadline', () => {
    expect(resolveDeadline("I'll take care of the onboarding doc.", REF)).toBeNull();
  });

  it('does not read the modal verb "may" as a month', () => {
    expect(resolveDeadline('I may look at it', REF)).toBeNull();
  });
});

describe('status derivation', () => {
  const base: Commitment = {
    commitmentId: 'c1', userId: 'u', conversationId: null, person: 'Alex', recipient: null,
    description: 'x', project: null, projectId: null, deadline: null, deadlinePhrase: null,
    deadlineSource: 'none', status: 'pending', confidence: 1, sourceText: '', provider: 'manual',
    completedAt: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  };
  it('derives overdue, due soon, pending', () => {
    expect(effectiveStatus({ ...base, deadline: '2026-12-11' }, REF)).toBe('overdue');
    expect(effectiveStatus({ ...base, deadline: '2026-12-12' }, REF)).toBe('due_soon');
    expect(effectiveStatus({ ...base, deadline: '2026-12-15' }, REF, 3)).toBe('due_soon');
    expect(effectiveStatus({ ...base, deadline: '2026-12-16' }, REF, 3)).toBe('pending');
    expect(effectiveStatus({ ...base }, REF)).toBe('pending');
  });
  it('never infers completion from a past deadline', () => {
    expect(effectiveStatus({ ...base, deadline: '2026-01-01' }, REF)).toBe('overdue');
    expect(effectiveStatus({ ...base, status: 'completed', deadline: '2026-01-01' }, REF)).toBe('completed');
  });
  it('computes completion rate excluding cancelled', () => {
    const views = [
      toView({ ...base, status: 'completed' }, REF),
      toView({ ...base, status: 'cancelled' }, REF),
      toView({ ...base, deadline: '2026-12-01' }, REF),
    ];
    const s = computeStats(views);
    expect(s.completionRate).toBe(0.5);
    expect(s.overdue).toBe(1);
  });
});
