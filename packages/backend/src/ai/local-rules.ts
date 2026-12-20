import { daysBetween, normalizeName, parseIso, resolveDeadline, type IgnoredStatement } from '@promisegraph/shared';
import { detectParticipants, splitSentences, splitUtterances } from './text';
import type { AiProvider, AnswerInput, AssistantRecord, ExtractionInput, FollowUpInput, ProviderAnswer, ProviderExtraction, ProviderFollowUp, RawCandidate } from './types';

/**
 * LOCAL RULE-BASED PROVIDER — used for local development and when Bedrock is not configured.
 * It is deliberately labelled `local-rules` everywhere in the API and UI so its output is never
 * mistaken for Amazon Bedrock output. It handles common English commitment patterns only.
 */

const NAME_STOPLIST = new Set([
  'ok', 'okay', 'sure', 'yes', 'yeah', 'yep', 'no', 'hi', 'hey', 'hello', 'thanks', 'thank', 'so', 'well', 'also', 'great',
  'sounds', 'cool', 'alright', 'right', 'and', 'but', 'then', 'perfect', 'awesome', 'fine', 'noted', 'got', 'agreed', 'absolutely',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'today', 'tomorrow', 'project', 'team', 'everyone', 'all', 'guys', 'folks',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
]);

const FIRST_PERSON = /\b(i['’]ll|i will|i shall|i['’]m going to|i am going to|i['’]m gonna|i am gonna|i promise(?: to| that i['’]ll| i['’]ll)?|i commit to|i can have|let me)\b/i;
const GROUP = /\b(we['’]ll|we will|we['’]re going to|we are going to)\b/i;
const THIRD_PERSON = /^(?:(?:[Aa]ction(?: [Ii]tem)?s?|TODO|[Tt]odo|AI|[Ff]ollow[- ][Uu]p)\s*[:\-–]\s*)?@?([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)\s+(will|to|is going to|promised to|agreed to|committed to|has agreed to|['’]ll)\s+(.+)$/;
const SUGGESTION = /\b(we should|you should|we could|you could|how about|why don['’]t|maybe we|let['’]s|lets|it would be (?:good|nice|great) to|we might want to|someone should)\b/i;
const HEDGE_BEFORE = /\b(maybe|might|perhaps|possibly|probably|i guess)\s*$/i;
const CONDITIONAL_BEFORE = /\b(if|unless|in case)\b/i;
const FUTURE_HINT = /\b(will|['’]ll|going to|can you|could you|would you|by (?:mon|tue|wed|thu|fri|sat|sun)|tomorrow|next week)\b/i;
const PLAN_AFTER_BE = /^(?:be\s+(?:out|off|away|on (?:vacation|leave|holiday|pto)|in (?:the office|office|a meeting|meetings)|at|late|busy|travel+ing|offline|back|there|around|home|working from home|wfh|unavailable|sick))\b/i;
const PLAN_AFTER_GOING = /^(?:the\s|a\s|lunch|bed|sleep|work\b|school|my\s|be\s(?:out|off|away|late))/i;
const NONCOMMITTAL = /^(?:think about|consider|see (?:if|what|how)|keep (?:that|it) in mind|wait and see)\b/i;
const TENTATIVE = /^(?:try to|try and|attempt to|aim to|hopefully)\s+/i;
const LEAD_FILLER = /^(?:also|definitely|just|quickly|then|first|really|personally|actually|go ahead and|make sure (?:to|that i|that we|i)|make sure|be sure to|get started on|start on|get going on|still|now|totally|absolutely)\s+/i;
const TRAIL_FILLER = /\s+(?:for you|as well|too|then|ok|okay|asap|as soon as possible|soon|later|first thing(?: in the morning)?|in the morning|this afternoon|this evening|tonight|right away|no problem|if that works)\s*$/i;
const YOU_VERBS = /\b(send|give|get|email|share|show|forward|ping|call|text|update|message|pass|bring|hand|brief|walk)\s+you\b/gi;

function cap(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function isName(word: string | undefined): word is string {
  return Boolean(word && /^[A-Z][a-z'’-]+$/.test(word) && !NAME_STOPLIST.has(word.toLowerCase()));
}

function findProject(text: string): string | null {
  const m =
    /\b(Project\s+[A-Z][\w-]*)\b/.exec(text) ??
    /\b(?:for|on|in|of)\s+(?:the\s+)?([A-Z][\w-]*(?:\s[A-Z][\w-]*)?)\s+project\b/.exec(text);
  if (!m) return null;
  return m[1].replace(/\s+/g, ' ').trim();
}

interface ClauseContext {
  speaker: string | null;
  participants: string[];
  previousSpeaker: string | null;
  conversationProject: string | null;
  conversationDate: string;
}

function cleanDescription(rest: string, recipient: string | null, conversationDate: string): { description: string; phrase: string | null } {
  let s = rest.trim();
  for (let i = 0; i < 4; i++) s = s.replace(LEAD_FILLER, '');
  const deadline = resolveDeadline(s, conversationDate);
  if (deadline) {
    s = s.replace(deadline.phrase, ' ');
  }
  s = s
    .replace(YOU_VERBS, '$1')
    .replace(/\b(?:to|for|with)\s+you\b/gi, '')
    .replace(/\byour\b/gi, recipient ? `${recipient}'s` : 'the')
    .replace(/\b(?:ready|done)\b(?=\s*$)/i, '')
    .replace(/[.!;,:]+\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  for (let i = 0; i < 3; i++) s = s.replace(TRAIL_FILLER, '').replace(/[.!;,:]+\s*$/, '').trim();
  return { description: cap(s), phrase: deadline?.phrase ?? null };
}

function resolveRecipient(sentence: string, rest: string, ctx: ClauseContext, vocative: string | null): string | null {
  if (vocative) return vocative;
  const named = /\b(?:to|for|with)\s+([A-Z][a-z'’-]+)\b/.exec(rest);
  if (named && isName(named[1]) && named[1] !== ctx.speaker && !/^Project$/.test(named[1])) {
    // Accept known participants, or a capitalised name not followed by "project".
    if (ctx.participants.includes(named[1]) || !new RegExp(`${named[1]}\\s+project`, 'i').test(sentence)) return named[1];
  }
  if (/\b(you|your)\b/i.test(rest)) {
    const others = ctx.participants.filter((p) => p !== ctx.speaker);
    if (others.length === 1) return others[0];
    if (ctx.previousSpeaker && ctx.previousSpeaker !== ctx.speaker) return ctx.previousSpeaker;
  }
  return null;
}

function analyseClause(
  clause: string,
  ctx: ClauseContext,
  out: { candidates: RawCandidate[]; ignored: IgnoredStatement[] },
  fullSentence: string,
) {
  const normalized = clause.replace(/[’]/g, "'");
  let body = normalized;
  let vocative: string | null = null;
  const voc = /^([A-Z][a-z'-]+)\s*,\s+/.exec(body);
  if (voc && isName(voc[1])) {
    vocative = voc[1];
    body = body.slice(voc[0].length);
  }

  if (/\?\s*$/.test(body)) {
    if (FUTURE_HINT.test(body)) {
      out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'question', explanation: 'Asked as a question, not a promise.' });
    }
    return;
  }

  const sentenceProject = findProject(clause) ?? ctx.conversationProject;

  // Third-person action items ("Alex will send the deck", "Action item: Priya to update the runbook").
  const third = THIRD_PERSON.exec(body);
  if (third && isName(third[1].split(' ')[0]) && !FIRST_PERSON.test(body)) {
    const owner = third[1];
    const assignedByOther = ctx.speaker !== null && ctx.speaker !== owner;
    const { description, phrase } = cleanDescription(third[3], null, ctx.conversationDate);
    if (description.split(' ').length < 2) return;
    out.candidates.push({
      person: owner,
      recipient: null,
      description,
      project: sentenceProject,
      deadlinePhrase: phrase,
      deadline: null,
      confidence: assignedByOther ? 0.6 : 0.82,
      sourceText: fullSentence,
      rationale: assignedByOther
        ? `${ctx.speaker} stated that ${owner} will do this.`
        : 'Recorded action item with a named owner.',
      warnings: assignedByOther ? [`Stated by ${ctx.speaker}, not ${owner} — confirm ${owner} accepted it.`] : [],
    });
    return;
  }

  const fp = FIRST_PERSON.exec(body);
  const group = fp ? null : GROUP.exec(body);
  const marker = fp ?? group;
  if (!marker) {
    if (SUGGESTION.test(body) && FUTURE_HINT.test(body + ' will')) {
      out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'suggestion', explanation: 'A suggestion or proposal, not an accepted commitment.' });
    }
    return;
  }

  const before = body.slice(0, marker.index);
  let rest = body.slice(marker.index + marker[0].length).trim();
  const markerWord = marker[1].toLowerCase().replace(/[’]/g, "'");

  if (SUGGESTION.test(before)) {
    out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'suggestion', explanation: 'A suggestion, not an accepted commitment.' });
    return;
  }
  if (HEDGE_BEFORE.test(before.trim()) || /^(?:probably|maybe|possibly)\b/i.test(rest)) {
    out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'hypothetical', explanation: 'Hedged ("maybe", "might") — not a firm commitment.' });
    return;
  }
  const condInRest = /\b(if|unless)\b/i.exec(rest);
  const meansWhether = condInRest && /\b(check|see|verify|ask|confirm|find out|test|figure out|know|determine|look at|look into)\s*$/i.test(rest.slice(0, condInRest.index));
  if (CONDITIONAL_BEFORE.test(before) || (condInRest && !meansWhether)) {
    out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'conditional', explanation: 'Depends on a condition that has not been met.' });
    return;
  }
  if (PLAN_AFTER_BE.test(rest) || (/going to|gonna/.test(markerWord) && PLAN_AFTER_GOING.test(rest))) {
    out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'plan', explanation: 'A personal plan or status update, not an obligation to someone.' });
    return;
  }
  if (NONCOMMITTAL.test(rest)) {
    out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'other', explanation: 'Non-committal ("think about it").' });
    return;
  }

  let confidence = 0.9;
  const warnings: string[] = [];
  let rationale = `First-person commitment ("${marker[0]}") to a concrete action.`;
  if (TENTATIVE.test(rest)) {
    rest = rest.replace(TENTATIVE, '');
    confidence = 0.55;
    rationale = 'Tentative wording ("try to") — a soft commitment.';
    warnings.push('Tentative wording — confirm this is a real commitment.');
  }
  if (/i think\s*$/i.test(before.trim())) {
    confidence = Math.min(confidence, 0.6);
    warnings.push('Hedged with "I think".');
  }
  if (group) {
    confidence = 0.55;
    rationale = 'Made on behalf of a group ("we\'ll").';
    warnings.push('Made on behalf of a group — assign an owner if needed.');
  }
  if (markerWord === 'let me') confidence = Math.min(confidence, 0.8);
  if (/going to|gonna/.test(markerWord)) confidence = Math.min(confidence, 0.82);

  const recipient = resolveRecipient(clause, rest, ctx, vocative);
  let { description, phrase } = cleanDescription(rest, recipient, ctx.conversationDate);
  if (markerWord === 'i can have') description = cap(`deliver ${description.replace(/^the\b/i, 'the')}`);
  if (description.split(' ').length < 2 || /^(it|that|this|so|do|do it|do that)$/i.test(description)) {
    // "I'll do it" — commitment without a concrete action.
    out.ignored.push({ text: fullSentence, speaker: ctx.speaker, reason: 'other', explanation: 'No concrete action stated.' });
    return;
  }
  if (phrase) confidence = Math.min(0.97, confidence + 0.05);

  out.candidates.push({
    person: ctx.speaker ?? 'Me',
    recipient,
    description,
    project: sentenceProject,
    deadlinePhrase: phrase,
    deadline: null,
    confidence,
    sourceText: fullSentence,
    rationale,
    warnings,
  });
}

export function extractWithRules(input: ExtractionInput): ProviderExtraction {
  const utterances = splitUtterances(input.text);
  const participants = input.participants.length ? input.participants : detectParticipants(utterances);
  const projects = [...new Set([...input.text.matchAll(/\bProject\s+[A-Z][\w-]*/g)].map((m) => m[0]))];
  const conversationProject = projects.length === 1 ? projects[0] : null;
  const out = { candidates: [] as RawCandidate[], ignored: [] as IgnoredStatement[] };

  let previousSpeaker: string | null = null;
  for (const u of utterances) {
    for (const sentence of splitSentences(u.text)) {
      const clauses = sentence.split(/\s*;\s*|,?\s+and\s+(?=(?:i['’]ll|i will|i['’]m going to)\b)/i).filter(Boolean);
      for (const clause of clauses) {
        analyseClause(clause, { speaker: u.speaker, participants, previousSpeaker, conversationProject, conversationDate: input.conversationDate }, out, sentence);
      }
    }
    if (u.speaker) previousSpeaker = u.speaker;
  }

  return { candidates: out.candidates, ignored: out.ignored, modelId: null, warnings: [] };
}

// ---------------------------------------------------------------- assistant (template answers)

const fmt = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

export function describeDue(r: Pick<AssistantRecord, 'deadline' | 'status'>, today: string): string {
  if (!r.deadline) return 'no deadline';
  const d = daysBetween(today, r.deadline);
  const date = fmt.format(parseIso(r.deadline));
  if (r.status === 'completed' || r.status === 'cancelled') return `due ${date}`;
  if (d < 0) return `${date} · ${Math.abs(d)} day${d === -1 ? '' : 's'} overdue`;
  if (d === 0) return `${date} · due today`;
  if (d === 1) return `${date} · tomorrow`;
  return `${date} · in ${d} days`;
}

function bullet(r: AssistantRecord, today: string): string {
  const who = r.recipient ? `**${r.person}** → ${r.recipient}` : `**${r.person}**`;
  const project = r.project ? ` · ${r.project}` : '';
  const status = r.status === 'completed' ? ' ✓ completed' : r.status === 'cancelled' ? ' (cancelled)' : '';
  return `- ${who}: "${r.description}" — ${describeDue(r, today)}${project}${status}`;
}

export function answerWithTemplates(input: AnswerInput): ProviderAnswer {
  const { records, today, aggregates } = input;
  const scope = input.filters.length ? ` (${input.filters.join(', ')})` : '';

  if (input.intent === 'project_ranking') {
    const ranking = (aggregates.projects as { name: string; open: number; overdue: number }[] | undefined) ?? [];
    if (!ranking.length || ranking[0].open === 0) return { answer: 'No project has outstanding commitments right now.', referencedIds: [], modelId: null };
    const top = ranking[0];
    const lines = ranking.slice(0, 5).map((p) => `- **${p.name}** — ${p.open} open${p.overdue ? `, ${p.overdue} overdue` : ''}`);
    const refs = records.filter((r) => r.project === top.name).map((r) => r.id);
    return { answer: `**${top.name}** has the most outstanding commitments (${top.open} open${top.overdue ? `, ${top.overdue} overdue` : ''}).\n\n${lines.join('\n')}`, referencedIds: refs, modelId: null };
  }
  if (input.intent === 'person_ranking') {
    const ranking = (aggregates.people as { name: string; open: number; overdue: number }[] | undefined) ?? [];
    const key = input.filters.some((f) => f.includes('overdue')) ? 'overdue' : 'open';
    const sorted = [...ranking].sort((a, b) => b[key] - a[key]);
    if (!sorted.length || sorted[0][key] === 0) return { answer: `Nobody has ${key} commitments right now.`, referencedIds: [], modelId: null };
    const top = sorted[0];
    const lines = sorted.filter((p) => p[key] > 0).slice(0, 6).map((p) => `- **${p.name}** — ${p.open} open, ${p.overdue} overdue`);
    return {
      answer: `**${top.name}** has the most ${key} commitments (${top[key]}).\n\n${lines.join('\n')}`,
      referencedIds: records.filter((r) => r.person === top.name).map((r) => r.id),
      modelId: null,
    };
  }

  if (!records.length) {
    return { answer: `I couldn't find any commitments matching your question${scope}. Nothing was invented — try a broader question or check the Commitments page.`, referencedIds: [], modelId: null };
  }
  const shown = records.slice(0, 12);
  const overdue = records.filter((r) => r.status === 'overdue').length;
  const head =
    input.intent === 'count'
      ? `There ${records.length === 1 ? 'is' : 'are'} **${records.length}** matching commitment${records.length === 1 ? '' : 's'}${scope}.`
      : `I found **${records.length}** matching commitment${records.length === 1 ? '' : 's'}${scope}${overdue && overdue < records.length ? `, ${overdue} of them overdue` : ''}.`;
  const more = records.length > shown.length ? `\n\n…and ${records.length - shown.length} more.` : '';
  return { answer: `${head}\n\n${shown.map((r) => bullet(r, today)).join('\n')}${more}`, referencedIds: shown.map((r) => r.id), modelId: null };
}

export function draftFollowUpWithTemplates(input: FollowUpInput): ProviderFollowUp {
  const isSelf = Boolean(input.selfName && normalizeName(input.person) === normalizeName(input.selfName));
  const target = isSelf ? (input.recipient ?? 'team') : input.person;
  const dueText = input.deadline
    ? input.daysUntilDue !== null && input.daysUntilDue < 0
      ? `which was due ${input.deadline} (${Math.abs(input.daysUntilDue)} day${Math.abs(input.daysUntilDue) === 1 ? '' : 's'} ago)`
      : input.daysUntilDue === 0
        ? `due today (${input.deadline})`
        : `due ${input.deadline}`
    : 'from our recent conversation';
  const projectNote = input.project ? ` (${input.project})` : '';
  const subject = `Follow-up: ${input.description}${projectNote}`.slice(0, 140);

  let body: string;
  if (isSelf) {
    body =
      input.tone === 'direct'
        ? `Update on "${input.description}"${projectNote}, ${dueText}: here is where things stand and what I'll share next.`
        : `Hi ${target}, quick update on my commitment to ${input.description.toLowerCase()}${projectNote} (${dueText}) — I'm actively working on it and will keep you posted.`;
  } else if (input.tone === 'friendly') {
    body = `Hey ${target}! Hope you're doing well — just checking in on "${input.description}"${projectNote}, ${dueText}. Let me know if you need anything from my side!`;
  } else if (input.tone === 'direct') {
    body = `Hi ${target}, following up on "${input.description}"${projectNote}, ${dueText}. Could you share the latest status or updated ETA?`;
  } else {
    body = `Hi ${target}, hope your week is going well. Wanted to politely check in on "${input.description}"${projectNote}, ${dueText}. Please let me know how it's progressing.`;
  }

  if (input.channel === 'email') {
    const signOff = input.selfName ? `\n\nBest,\n${input.selfName}` : '\n\nBest,';
    const quote = input.sourceText ? `\n\nReference: "${input.sourceText}"` : '';
    body = `${body}${quote}${signOff}`;
  }

  return { subject, message: body, modelId: null };
}

export class LocalRulesProvider implements AiProvider {
  readonly name = 'local-rules' as const;
  readonly modelId = null;
  async extract(input: ExtractionInput) {
    return extractWithRules(input);
  }
  async answer(input: AnswerInput) {
    return answerWithTemplates(input);
  }
  async draftFollowUp(input: FollowUpInput) {
    return draftFollowUpWithTemplates(input);
  }
}
