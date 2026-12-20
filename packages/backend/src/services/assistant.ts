import {
  addDays,
  compareByUrgency,
  computeStats,
  isOpen,
  normalizeName,
  weekdayMon0,
  type AssistantAnswer,
  type CommitmentView,
  type EffectiveStatus,
  type Project,
  type UserProfile,
} from '@promisegraph/shared';
import { runAnswer } from '../ai';
import type { AssistantRecord } from '../ai/types';
import { log } from '../lib/logger';
import { getRepository } from '../repo';
import { todayFor, viewsFor } from './core';

export type Intent = 'list' | 'count' | 'project_ranking' | 'person_ranking';

export interface QueryPlan {
  intent: Intent;
  filters: string[];
  records: CommitmentView[];
  aggregates: Record<string, unknown>;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had', 'was', 'were', 'are', 'will', 'would',
  'should', 'could', 'did', 'does', 'what', 'which', 'who', 'whom', 'when', 'where', 'why', 'how', 'all', 'any',
  'every', 'history', 'show', 'list', 'tell', 'give', 'find', 'get', 'many', 'count', 'number', 'most', 'least',
  'commitment', 'commitments', 'promise', 'promises', 'promised', 'owe', 'owed', 'owes', 'task', 'tasks', 'work',
  'made', 'make', 'open', 'pending', 'overdue', 'late', 'missed', 'behind', 'past', 'due', 'soon', 'approaching',
  'upcoming', 'coming', 'completed', 'complete', 'done', 'finished', 'kept', 'fulfilled', 'delivered', 'cancelled',
  'cancel', 'remaining', 'unfinished', 'outstanding', 'left', 'need', 'focus', 'prioritize', 'today', 'tomorrow',
  'week', 'month', 'next', 'project', 'projects', 'teammate', 'person', 'people', 'about', 'regarding', 'related',
  'anything', 'something', 'there', 'their', 'mine', 'myself', 'our', 'your', 'you', 'they', 'them', 'she', 'her',
  'his', 'him', 'busiest', 'forgot', 'forget', 'broken', 'status', 'deadlines', 'deadline',
]);

function extractTopicKeywords(
  q: string,
  matchedPeople: { name: string }[],
  matchedProjects: string[],
): string[] {
  const excluded = new Set<string>(STOP_WORDS);
  for (const p of matchedPeople) for (const tok of p.name.toLowerCase().split(/\s+/)) excluded.add(tok);
  for (const proj of matchedProjects) for (const tok of proj.toLowerCase().split(/\s+/)) excluded.add(tok);
  const words = q.replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/);
  return [...new Set(words.filter((w) => w.length >= 3 && !excluded.has(w)))];
}

/**
 * Retrieval planner: turns a natural-language question into deterministic filters over the
 * user's stored commitments. The model only ever sees records selected here, so it cannot
 * cite commitments that do not exist.
 */
export function planQuery(question: string, views: CommitmentView[], projects: Project[], selfName: string | null, today: string): QueryPlan {
  const q = ` ${question.toLowerCase().replace(/[’]/g, "'")} `;
  const filters: string[] = [];
  let records = [...views];

  // ---- intent
  let intent: Intent = 'list';
  if (/which project|what project|project (?:has|with) the most|busiest project/.test(q)) intent = 'project_ranking';
  else if (/\bwho\b.*\b(most|least|behind|overdue)\b|which person|which teammate/.test(q)) intent = 'person_ranking';
  else if (/\bhow many\b|\bcount\b|\bnumber of\b/.test(q)) intent = 'count';

  // ---- people
  const names = [...new Set(views.flatMap((v) => [v.person, v.recipient]).filter((n): n is string => Boolean(n)))];
  const personFilters: { name: string; role: 'person' | 'recipient' | 'either' }[] = [];
  for (const name of names) {
    const n = esc(name.toLowerCase());
    if (!new RegExp(`\\b${n}(?:'s)?\\b`).test(q)) continue;
    let role: 'person' | 'recipient' | 'either' = 'either';
    if (new RegExp(`\\b(?:promised?|owe[sd]?|committed|commitments? (?:to|for)|told|for|to)\\s+${n}\\b`).test(q)) role = 'recipient';
    if (new RegExp(`\\b(?:by|from)\\s+${n}\\b|\\b${n}(?:'s)?\\s+(?:promise|commit|owe|said|has|have|need|should|is|will|made|open|overdue|pending|task|work)`).test(q)) role = 'person';
    if (new RegExp(`\\b(?:did|does|has|will|should)\\s+${n}\\s+(?:promise|commit|owe|need|do|finish|deliver|send)`).test(q)) role = 'person';
    personFilters.push({ name, role });
  }
  const selfObject = /\b(?:promised?|owe[sd]?|to|for|told)\s+me\b/.test(q);
  const selfSubject = /\b(?:i|my|mine|myself)\b/.test(q) || (/\bme\b/.test(q) && !selfObject);
  if ((selfSubject || selfObject) && selfName && !personFilters.some((p) => normalizeName(p.name) === normalizeName(selfName))) {
    personFilters.push({ name: selfName, role: selfObject ? 'recipient' : 'person' });
  } else if ((selfSubject || selfObject) && !selfName && intent === 'list' && personFilters.length === 0) {
    filters.push('your name is not set in Settings, so this covers everyone');
  }
  // When the user is the subject and someone else is mentioned, that someone is the recipient.
  if (selfSubject && selfName && personFilters.length === 2) {
    for (const p of personFilters) if (p.role === 'either') p.role = normalizeName(p.name) === normalizeName(selfName) ? 'person' : 'recipient';
  }
  for (const pf of personFilters) {
    const key = normalizeName(pf.name);
    records = records.filter((v) => {
      const isPerson = normalizeName(v.person) === key;
      const isRecipient = v.recipient ? normalizeName(v.recipient) === key : false;
      return pf.role === 'person' ? isPerson : pf.role === 'recipient' ? isRecipient : isPerson || isRecipient;
    });
    filters.push(pf.role === 'person' ? `made by ${pf.name}` : pf.role === 'recipient' ? `promised to ${pf.name}` : `involving ${pf.name}`);
  }

  // ---- projects
  const matchedProjects: string[] = [];
  for (const p of projects) {
    const full = p.name.toLowerCase();
    const short = full.replace(/^project\s+/, '');
    if (intent !== 'project_ranking' && (q.includes(full) || (short.length > 3 && new RegExp(`\\b${esc(short)}\\b`).test(q)))) {
      records = records.filter((v) => v.projectId === p.projectId);
      filters.push(`project ${p.name}`);
      matchedProjects.push(p.name);
    }
  }

  // ---- status
  const wantsAll = /\ball\b|\bevery\b|\bhistory\b/.test(q);
  let status: EffectiveStatus | 'open' | null = null;
  if (/overdue|\blate\b|missed|forg[oe]t|behind|past due|broken/.test(q)) status = 'overdue';
  else if (/cancel/.test(q)) status = 'cancelled';
  else if (/complete[d]? (?:commitments|promises)|\b(?:done|finished|kept|fulfilled|delivered)\b|have i completed|did .* complete/.test(q)) status = 'completed';
  else if (/due soon|approaching|upcoming|coming up|\bsoon\b|deadlines?/.test(q)) status = 'open';
  else if (/pending|\bopen\b|outstanding|remaining|unfinished|to-?do|should (?:i|we|\w+) (?:complete|do|finish|work|focus|prioriti)|need to|left/.test(q)) status = 'open';

  // ---- time window
  let from: string | null = null;
  let to: string | null = null;
  const monday = addDays(today, -weekdayMon0(today));
  if (/\btoday\b/.test(q)) { from = today; to = today; filters.push('due today'); }
  else if (/\btomorrow\b/.test(q)) { from = addDays(today, 1); to = from; filters.push('due tomorrow'); }
  else if (/\bnext week\b/.test(q)) { from = addDays(monday, 7); to = addDays(monday, 13); filters.push('due next week'); }
  else if (/\bthis week\b|\bthe week\b/.test(q)) { from = today; to = addDays(monday, 6); filters.push('due this week'); }
  else if (/\bthis month\b/.test(q)) { from = today; to = `${today.slice(0, 7)}-31`; filters.push('due this month'); }
  else if (/approaching|upcoming|coming up|due soon|\bsoon\b/.test(q)) { from = today; to = addDays(today, 7); filters.push('due in the next 7 days'); }

  const actionable = /should (?:i|we|\w+) (?:complete|do|finish|work|focus|prioriti)|need to|to-?do/.test(q);
  if (from && to) {
    const f = from;
    const t = to;
    // "What should I complete this week" also needs anything already overdue.
    records = records.filter((v) => (v.deadline && v.deadline >= f && v.deadline <= t) || (actionable && v.effectiveStatus === 'overdue'));
    if (actionable) filters.push('plus anything overdue');
    if (!status) status = 'open';
  }

  if (status === 'open') {
    records = records.filter((v) => isOpen(v.effectiveStatus));
    filters.push('open');
  } else if (status) {
    records = records.filter((v) => v.effectiveStatus === status);
    filters.push(status.replace('_', ' '));
  } else if (!wantsAll && intent === 'list' && personFilters.length === 0 && filters.length === 0) {
    records = records.filter((v) => isOpen(v.effectiveStatus));
    filters.push('open (default)');
  }

  // ---- topic keyword filter (when specific subject terms appear in list/count questions)
  if (intent === 'list' || intent === 'count') {
    const keywords = extractTopicKeywords(q, personFilters, matchedProjects);
    if (keywords.length > 0) {
      const scored = records
        .map((v) => {
          const haystack = `${v.description} ${v.sourceText} ${v.project ?? ''}`.toLowerCase();
          const hits = keywords.filter((kw) => haystack.includes(kw)).length;
          return { v, hits };
        })
        .filter((x) => x.hits > 0);
      if (scored.length > 0 && scored.length < records.length) {
        scored.sort((a, b) => b.hits - a.hits);
        records = scored.map((x) => x.v);
        filters.push(`topic: ${keywords.join(', ')}`);
      }
    }
  }

  records.sort(compareByUrgency);

  // ---- aggregates (computed over ALL views so rankings are complete)
  const byProject = new Map<string, { name: string; open: number; overdue: number; completed: number }>();
  const byPerson = new Map<string, { name: string; open: number; overdue: number; completed: number }>();
  for (const v of views) {
    const bump = (m: typeof byProject, key: string) => {
      const e = m.get(key) ?? { name: key, open: 0, overdue: 0, completed: 0 };
      if (isOpen(v.effectiveStatus)) e.open++;
      if (v.effectiveStatus === 'overdue') e.overdue++;
      if (v.effectiveStatus === 'completed') e.completed++;
      m.set(key, e);
    };
    bump(byProject, v.project ?? 'No project');
    bump(byPerson, v.person);
  }
  const projectRanking = [...byProject.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue);
  const personRanking = [...byPerson.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue);

  if (intent === 'project_ranking') {
    const top = projectRanking[0]?.name;
    records = views.filter((v) => (v.project ?? 'No project') === top && isOpen(v.effectiveStatus)).sort(compareByUrgency);
    filters.push('ranked by open commitments per project');
  }
  if (intent === 'person_ranking') {
    const key = status === 'overdue' ? 'overdue' : 'open';
    const top = [...personRanking].sort((a, b) => b[key] - a[key])[0]?.name;
    records = views
      .filter((v) => v.person === top && (key === 'overdue' ? v.effectiveStatus === 'overdue' : isOpen(v.effectiveStatus)))
      .sort(compareByUrgency);
    if (!filters.includes(status ?? '')) filters.push(`ranked by ${key} commitments per person`);
  }

  return {
    intent,
    filters,
    records,
    aggregates: { overall: computeStats(views), projects: projectRanking, people: personRanking },
  };
}

const MAX_CONTEXT_RECORDS = 40;

export async function askAssistant(profile: UserProfile, question: string, tz?: string): Promise<AssistantAnswer> {
  const started = Date.now();
  const repo = getRepository();
  const [commitments, projects, conversations] = await Promise.all([
    repo.listCommitments(profile.userId),
    repo.listProjects(profile.userId),
    repo.listConversations(profile.userId),
  ]);
  const today = todayFor(profile, tz);
  const views = viewsFor(profile, commitments, tz);
  const plan = planQuery(question, views, projects, profile.settings.displayName, today);
  const titles = new Map(conversations.map((c) => [c.conversationId, c.title]));
  const context = plan.records.slice(0, MAX_CONTEXT_RECORDS);
  const records: AssistantRecord[] = context.map((v) => ({
    id: v.commitmentId,
    person: v.person,
    recipient: v.recipient,
    description: v.description,
    project: v.project,
    deadline: v.deadline,
    status: v.effectiveStatus,
    daysUntilDue: v.daysUntilDue,
    conversation: v.conversationId ? titles.get(v.conversationId) ?? null : null,
  }));

  const result = await runAnswer({
    question,
    today,
    selfName: profile.settings.displayName,
    intent: plan.intent,
    filters: plan.filters,
    records,
    aggregates: plan.aggregates,
    totalRecords: views.length,
  });

  // Only records that were actually retrieved can be cited.
  const retrieved = new Map(context.map((v) => [v.commitmentId, v]));
  let references = [...new Set(result.referencedIds)].map((id) => retrieved.get(id)).filter((v): v is CommitmentView => Boolean(v));
  if (!references.length) references = context.slice(0, 10);

  log.info('assistant.answered', { provider: result.provider, intent: plan.intent, matched: plan.records.length, refs: references.length });
  return {
    answer: result.answer,
    provider: result.provider,
    modelId: result.modelId,
    references,
    retrieval: { filters: plan.filters, matched: plan.records.length, total: views.length },
    durationMs: Date.now() - started,
  };
}
