import { addDays, type CommitmentView } from '@promisegraph/shared';

function escapeIcs(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
}

function compactDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

function formatStamp(isoTimestamp: string): string {
  return new Date(isoTimestamp).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function buildEvent(c: CommitmentView): string | null {
  if (!c.deadline) return null;
  const start = compactDate(c.deadline);
  const end = compactDate(addDays(c.deadline, 1));
  const who = c.recipient ? `${c.person} -> ${c.recipient}` : c.person;
  const descLines = [
    `Owner: ${who}`,
    c.project ? `Project: ${c.project}` : null,
    c.sourceText ? `Source: "${c.sourceText}"` : null,
    `Status: ${c.effectiveStatus}`,
  ].filter(Boolean);

  return [
    'BEGIN:VEVENT',
    `UID:${c.commitmentId}@promisegraph.local`,
    `DTSTAMP:${formatStamp(c.updatedAt || c.createdAt)}`,
    `DTSTART;VALUE=DATE:${start}`,
    `DTEND;VALUE=DATE:${end}`,
    `SUMMARY:${escapeIcs(`[Promise] ${c.description}`)}`,
    `DESCRIPTION:${escapeIcs(descLines.join('\n'))}`,
    'END:VEVENT',
  ].join('\r\n');
}

/** Builds an RFC 5545 iCalendar string for all commitments that have a deadline. */
export function buildIcs(commitments: CommitmentView[]): string {
  const events = commitments.map(buildEvent).filter((e): e is string => Boolean(e));
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PromiseGraph//Commitment Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/** Triggers a browser download of an .ics calendar file for the given commitments. */
export function downloadCommitmentsIcs(commitments: CommitmentView[], filename = 'promisegraph-deadlines.ics'): number {
  const dated = commitments.filter((c) => Boolean(c.deadline));
  if (!dated.length) return 0;
  const blob = new Blob([buildIcs(dated)], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return dated.length;
}
