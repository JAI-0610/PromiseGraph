/**
 * Conversation text normalisation shared by both AI providers.
 * Handles pasted chat logs ("Alex: …"), WebVTT/SRT transcripts, and free-form meeting notes.
 */

export interface Utterance {
  speaker: string | null;
  text: string;
}

const TIMESTAMP_LINE = /^\s*(\d{1,2}:)?\d{1,2}:\d{2}([.,]\d{1,3})?\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}([.,]\d{1,3})?.*$/;
const CUE_NUMBER = /^\s*\d+\s*$/;
const SPEAKER_LINE = /^\s*(?:[[(]?\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]m)?[\])]?\s*[-–]?\s*)?(?:\*\*)?([A-Z][\p{L}'’.-]*(?:\s[A-Z][\p{L}'’.-]*){0,2})(?:\*\*)?\s*(?:\([^)]{0,30}\))?\s*:\s+(.+)$/u;
const NOT_SPEAKERS = new Set(['Note', 'Notes', 'Action', 'Action Item', 'Action Items', 'Todo', 'TODO', 'Decision', 'Agenda', 'Re', 'Subject', 'Date', 'Time', 'Attendees', 'Summary', 'Next Steps', 'Http', 'Https']);

/** Remove transcript scaffolding (WEBVTT header, cue numbers, timestamps) and convert `<v Name>` voice tags. */
export function normalizeTranscript(raw: string): string {
  const out: string[] = [];
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    if (/^\s*WEBVTT/i.test(line) || TIMESTAMP_LINE.test(line) || CUE_NUMBER.test(line)) continue;
    const voice = /^\s*<v(?:\.[\w.]+)?\s+([^>]+)>(.*?)(?:<\/v>)?\s*$/.exec(line);
    if (voice) {
      out.push(`${voice[1].trim()}: ${voice[2].replace(/<[^>]+>/g, '').trim()}`);
      continue;
    }
    out.push(line.replace(/<\/?[a-z][^>]*>/gi, ''));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function splitUtterances(text: string): Utterance[] {
  const utterances: Utterance[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = SPEAKER_LINE.exec(line);
    if (m && !NOT_SPEAKERS.has(m[1])) {
      utterances.push({ speaker: m[1].trim(), text: m[2].trim() });
    } else {
      const bullet = line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '');
      // Continuation of the previous speaker's turn if it doesn't look like a new note.
      const prev = utterances[utterances.length - 1];
      if (prev && prev.speaker && bullet === line && !/^[A-Z][\w ]{0,30}:/.test(line)) {
        prev.text += ` ${line}`;
      } else {
        utterances.push({ speaker: null, text: bullet });
      }
    }
  }
  return utterances;
}

export function detectParticipants(utterances: Utterance[]): string[] {
  return [...new Set(utterances.map((u) => u.speaker).filter((s): s is string => Boolean(s)))];
}

/** Split text into sentences while keeping the original characters of each sentence. */
export function splitSentences(text: string): string[] {
  const parts = text.match(/[^.!?]+(?:[.!?]+["')\]]*|$)/g) ?? [text];
  const merged: string[] = [];
  for (const p of parts.map((s) => s.trim()).filter(Boolean)) {
    // Re-join abbreviations like "e.g." / "Dr." / "approx." and decimals that were split.
    const prev = merged[merged.length - 1];
    if (prev && (/\b(?:e\.g|i\.e|etc|vs|Dr|Mr|Mrs|Ms|approx|No)\.$/i.test(prev) || /\d\.$/.test(prev) && /^\d/.test(p))) {
      merged[merged.length - 1] = `${prev} ${p}`;
    } else {
      merged.push(p);
    }
  }
  return merged;
}

/** Whitespace/quote-insensitive normalisation used to verify that source text really appears in the input. */
export function looseNormalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}' ]/gu, '')
    .trim();
}
