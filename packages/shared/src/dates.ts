/**
 * Deterministic calendar helpers and a relative-deadline resolver.
 *
 * All dates are plain calendar dates (YYYY-MM-DD) interpreted in the user's timezone.
 * We do date math in UTC on those plain dates so DST never shifts a day.
 *
 * Resolution conventions (documented in docs/EXTRACTION.md):
 *  - "tomorrow" = reference + 1 day; "today"/"tonight"/"EOD" = reference date.
 *  - bare weekday ("by Friday") = the next occurrence strictly after the reference date.
 *  - "this <weekday>" = that weekday in the current Mon–Sun week (or the next one if already past).
 *  - "next <weekday>" = that weekday in the following Mon–Sun week.
 *  - "before <day/date>" = the day before (the last day the promise can still be kept).
 *  - "this week"/"end of week"/"EOW" = Friday of the current week; "next week" = Friday of next week.
 *  - "end of (the) month"/"EOM" = last day of the current month; "next month" = last day of next month.
 *  - "in N days/weeks/months" = reference + N.
 *  - numeric dates "12/20" are read month/day (US); dates already past roll into next year.
 */

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_RE.test(value)) return false;
  const d = parseIso(value);
  return !Number.isNaN(d.getTime()) && formatIso(d) === value;
}

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatIso(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const d = parseIso(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return formatIso(d);
}

export function addMonthsEnd(iso: string, months: number): string {
  const d = parseIso(iso);
  // Day 0 of month (m + months + 1) is the last day of month (m + months).
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
  return formatIso(end);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86_400_000);
}

/** 0 = Monday … 6 = Sunday */
export function weekdayMon0(iso: string): number {
  return (parseIso(iso).getUTCDay() + 6) % 7;
}

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Today's calendar date in an IANA timezone. Falls back to UTC for unknown zones. */
export function todayInTimezone(timezone: string, now: Date = new Date()): string {
  try {
    // en-CA formats as YYYY-MM-DD
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return formatIso(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())));
  }
}

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const WEEKDAYS: Record<string, number> = {
  monday: 0, mon: 0,
  tuesday: 1, tue: 1, tues: 1,
  wednesday: 2, wed: 2,
  thursday: 3, thu: 3, thur: 3, thurs: 3,
  friday: 4, fri: 4,
  saturday: 5, sat: 5,
  sunday: 6, sun: 6,
};

const MONTHS: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5,
  june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8, september: 9, sep: 9, sept: 9,
  october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  couple: 2, few: 3,
};

export interface ResolvedDeadline {
  date: string;
  /** The exact substring of the input that expressed the deadline (including "by", "before" …). */
  phrase: string;
  index: number;
}

const WD = '(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|sat|sun)';
const MON =
  '(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)';
const LEAD = '(?:(by|before|until|till|no later than|on|due|for|at the latest by)\\s+)?';

function mkDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return formatIso(d);
}

function rollYear(ref: string, month: number, day: number, explicitYear?: number): string | null {
  const refYear = parseIso(ref).getUTCFullYear();
  if (explicitYear) return mkDate(explicitYear, month, day);
  const candidate = mkDate(refYear, month, day);
  if (!candidate) return null;
  // A date more than ~2 months in the past almost certainly means next year.
  return daysBetween(ref, candidate) < -60 ? mkDate(refYear + 1, month, day) : candidate;
}

function applyBefore(lead: string | undefined, date: string): string {
  return lead && lead.toLowerCase() === 'before' ? addDays(date, -1) : date;
}

type Rule = { re: RegExp; resolve: (m: RegExpExecArray, ref: string) => string | null };

const RULES: Rule[] = [
  // 2026-12-20
  {
    re: new RegExp(`\\b${LEAD}(\\d{4})-(\\d{2})-(\\d{2})\\b`, 'i'),
    resolve: (m) => {
      const d = mkDate(Number(m[2]), Number(m[3]), Number(m[4]));
      return d ? applyBefore(m[1], d) : null;
    },
  },
  // day after tomorrow
  { re: new RegExp(`\\b${LEAD}(the\\s+)?day after tomorrow\\b`, 'i'), resolve: (_m, ref) => addDays(ref, 2) },
  // tomorrow
  {
    re: new RegExp(`\\b${LEAD}(tomorrow|tmrw|tmr)(\\s+(morning|afternoon|evening|night|eod))?\\b`, 'i'),
    resolve: (m, ref) => applyBefore(m[1], addDays(ref, 1)),
  },
  // today / tonight / EOD
  {
    re: new RegExp(`\\b${LEAD}(today|tonight|this (morning|afternoon|evening)|eod|end of (the )?day|cob|close of business)\\b`, 'i'),
    resolve: (_m, ref) => ref,
  },
  // in N days/weeks/months
  {
    re: /\b(?:with)?in\s+(\d{1,3}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|a couple of|a few)\s+(business\s+|working\s+)?(day|days|week|weeks|month|months)\b/i,
    resolve: (m, ref) => {
      const raw = m[1].toLowerCase().replace(/^a (couple|few) of$/, '$1');
      const n = /^\d+$/.test(raw) ? Number(raw) : NUMBER_WORDS[raw] ?? NaN;
      if (!Number.isFinite(n)) return null;
      const unit = m[3].toLowerCase();
      if (unit.startsWith('day')) {
        if (m[2]) {
          // business days: skip weekends
          let d = ref;
          let left = n;
          while (left > 0) {
            d = addDays(d, 1);
            if (weekdayMon0(d) < 5) left--;
          }
          return d;
        }
        return addDays(ref, n);
      }
      if (unit.startsWith('week')) return addDays(ref, 7 * n);
      const d = parseIso(ref);
      const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, d.getUTCDate()));
      return formatIso(target);
    },
  },
  // end of (this|next) week / EOW / this week / next week
  {
    re: /\b(?:(by|before|until)\s+)?(?:the\s+)?(?:(end of|end of the)\s+)?(this|next|the)\s+week\b|\b(?:(by)\s+)?eow\b/i,
    resolve: (m, ref) => {
      const which = (m[3] || 'this').toLowerCase();
      const monday = addDays(ref, -weekdayMon0(ref));
      let friday = addDays(monday, which === 'next' ? 11 : 4);
      if (which !== 'next' && daysBetween(ref, friday) < 0) friday = ref; // weekend: end of week is now
      return friday;
    },
  },
  // (this|next) weekend
  {
    re: /\b(?:(by|before|over|on)\s+)?(?:the\s+)?(this|next|coming)?\s*weekend\b/i,
    resolve: (m, ref) => {
      const which = (m[2] || 'this').toLowerCase();
      const monday = addDays(ref, -weekdayMon0(ref));
      // Weekend ends Sunday; a promise "by the weekend" is due by Saturday.
      let saturday = addDays(monday, which === 'next' ? 12 : 5);
      if (daysBetween(ref, addDays(saturday, 1)) < 0) saturday = addDays(saturday, 7);
      return m[1]?.toLowerCase() === 'before' ? addDays(saturday, -1) : saturday;
    },
  },
  // end of (the|this|next) month / EOM
  {
    re: /\b(?:(by|before|until)\s+)?(?:the\s+)?(end of(?: the)?|end of this)\s+(this\s+|next\s+)?month\b|\b(?:by\s+)?eom\b|\b(?:by\s+)?(next)\s+month\b/i,
    resolve: (m, ref) => {
      const next = (m[3] || '').trim().toLowerCase() === 'next' || (m[4] || '').toLowerCase() === 'next';
      return addMonthsEnd(ref, next ? 1 : 0);
    },
  },
  // (this|next|coming)? weekday
  {
    re: new RegExp(`\\b${LEAD}(?:(this|next|coming)\\s+)?${WD}\\b(?!\\s*\\d)`, 'i'),
    resolve: (m, ref) => {
      const lead = m[1];
      const qualifier = (m[2] || '').toLowerCase();
      const target = WEEKDAYS[m[3].toLowerCase()];
      const refWd = weekdayMon0(ref);
      const monday = addDays(ref, -refWd);
      let date: string;
      if (qualifier === 'next') {
        date = addDays(monday, 7 + target);
      } else if (qualifier === 'this') {
        date = addDays(monday, target);
        if (daysBetween(ref, date) < 0) date = addDays(date, 7);
      } else {
        let delta = (target - refWd + 7) % 7;
        if (delta === 0) delta = 7;
        date = addDays(ref, delta);
      }
      return applyBefore(lead, date);
    },
  },
  // December 20 / Dec 20th, 2026
  {
    re: new RegExp(`\\b${LEAD}${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`, 'i'),
    resolve: (m, ref) => {
      const month = MONTHS[m[2].toLowerCase()];
      const d = rollYear(ref, month, Number(m[3]), m[4] ? Number(m[4]) : undefined);
      return d ? applyBefore(m[1], d) : null;
    },
  },
  // 20 December / 20th of Dec
  {
    re: new RegExp(`\\b${LEAD}(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\b(?:,?\\s+(\\d{4}))?`, 'i'),
    resolve: (m, ref) => {
      const month = MONTHS[m[3].toLowerCase()];
      const d = rollYear(ref, month, Number(m[2]), m[4] ? Number(m[4]) : undefined);
      return d ? applyBefore(m[1], d) : null;
    },
  },
  // 12/20 or 12/20/2026 (month/day)
  {
    re: new RegExp(`\\b${LEAD}(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?\\b`, 'i'),
    resolve: (m, ref) => {
      let year = m[4] ? Number(m[4]) : undefined;
      if (year && year < 100) year += 2000;
      const d = rollYear(ref, Number(m[2]), Number(m[3]), year);
      return d ? applyBefore(m[1], d) : null;
    },
  },
];

/**
 * Find and resolve the earliest deadline expression in `text` relative to `referenceDate`.
 * Returns null when no recognised deadline expression is present.
 */
export function resolveDeadline(text: string, referenceDate: string): ResolvedDeadline | null {
  if (!text || !isIsoDate(referenceDate)) return null;
  let best: ResolvedDeadline | null = null;
  for (const rule of RULES) {
    const m = rule.re.exec(text);
    if (!m) continue;
    const date = rule.resolve(m, referenceDate);
    if (!date || !isIsoDate(date)) continue;
    const candidate = { date, phrase: m[0].trim(), index: m.index };
    // Prefer the earliest match in the sentence; ties go to the longer (more specific) phrase.
    if (!best || candidate.index < best.index || (candidate.index === best.index && candidate.phrase.length > best.phrase.length)) {
      best = candidate;
    }
  }
  return best;
}

/** Human-friendly relative label: "Today", "Tomorrow", "In 3 days", "2 days overdue". */
export function relativeDayLabel(deadline: string, today: string): string {
  const diff = daysBetween(today, deadline);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  if (diff > 1 && diff < 7) return `In ${diff} days`;
  if (diff >= 7 && diff < 14) return 'Next week';
  if (diff >= 14) return `In ${Math.round(diff / 7)} weeks`;
  return `${Math.abs(diff)} days overdue`;
}
