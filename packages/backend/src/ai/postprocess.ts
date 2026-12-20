import { daysBetween, isIsoDate, resolveDeadline, type CommitmentCandidate } from '@promisegraph/shared';
import { newId } from '../lib/ids';
import { looseNormalize } from './text';
import type { ExtractionInput, RawCandidate } from './types';

const SELF_ALIASES = new Set(['me', 'i', 'myself', 'unknown', 'speaker']);

/**
 * Deterministic validation applied to EVERY provider's output (Bedrock or local rules):
 *  - verifies source_text occurs in the conversation (anti-hallucination),
 *  - verifies the person is actually mentioned,
 *  - reconciles the deadline with the deterministic resolver (LLMs are unreliable at weekday arithmetic),
 *  - drops model deadlines that have no supporting phrase,
 *  - applies the default project and removes duplicates.
 */
export function finalizeCandidates(raw: RawCandidate[], input: ExtractionInput): CommitmentCandidate[] {
  const haystack = looseNormalize(input.text);
  const seen = new Set<string>();
  const out: CommitmentCandidate[] = [];

  for (const r of raw) {
    const warnings = [...(r.warnings ?? [])];
    let confidence = Math.max(0, Math.min(1, Number.isFinite(r.confidence) ? r.confidence : 0.5));

    // ---- person
    let person = r.person.trim();
    if (SELF_ALIASES.has(person.toLowerCase())) {
      if (input.selfName) {
        person = input.selfName;
        warnings.push('Speaker not labelled — attributed to you based on your profile name.');
      } else {
        person = 'Me';
        warnings.push('Speaker not labelled — set your name in Settings or edit the person.');
      }
    } else if (!haystack.includes(looseNormalize(person))) {
      warnings.push(`"${person}" is not mentioned in the conversation — please verify.`);
      confidence *= 0.5;
    }

    let recipient = r.recipient?.trim() || null;
    if (recipient && !haystack.includes(looseNormalize(recipient)) && recipient.toLowerCase() !== (input.selfName ?? '').toLowerCase()) {
      warnings.push(`Recipient "${recipient}" is not mentioned in the conversation — removed.`);
      recipient = null;
    }
    if (recipient && looseNormalize(recipient) === looseNormalize(person)) recipient = null;

    // ---- source text
    const sourceText = r.sourceText.trim();
    const sourceVerified = sourceText.length > 0 && haystack.includes(looseNormalize(sourceText));
    if (!sourceVerified) {
      warnings.push('Source text was not found verbatim in the conversation.');
      confidence *= 0.6;
    }

    // ---- deadline reconciliation
    let deadline: string | null = r.deadline && isIsoDate(r.deadline) ? r.deadline : null;
    let deadlinePhrase = r.deadlinePhrase?.trim() || null;
    let deadlineSource: CommitmentCandidate['deadlineSource'] = deadline ? 'model' : 'none';
    const ruled = resolveDeadline(deadlinePhrase ?? '', input.conversationDate) ?? resolveDeadline(sourceText, input.conversationDate);
    if (ruled) {
      if (deadline && deadline !== ruled.date) {
        warnings.push(`Deadline corrected from ${deadline} to ${ruled.date} ("${ruled.phrase}").`);
      }
      deadline = ruled.date;
      deadlinePhrase = deadlinePhrase ?? ruled.phrase;
      deadlineSource = 'rule';
    } else if (deadline && !deadlinePhrase) {
      warnings.push(`A deadline (${deadline}) was proposed without any timing phrase in the text — removed.`);
      deadline = null;
      deadlineSource = 'none';
    }
    if (deadline && daysBetween(input.conversationDate, deadline) < -1) {
      warnings.push('Deadline is before the conversation date — please verify.');
    }
    if (deadline && daysBetween(input.conversationDate, deadline) > 730) {
      warnings.push('Deadline is more than two years out — please verify.');
    }
    if (!deadline && deadlinePhrase) {
      warnings.push(`Timing "${deadlinePhrase}" is too vague to set a date.`);
    }

    const description = tidyDescription(r.description);
    if (!description) continue;
    const key = `${looseNormalize(person)}|${looseNormalize(description)}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (confidence < 0.5) warnings.push('Low confidence — review before saving.');

    out.push({
      candidateId: newId('cand_'),
      person,
      recipient,
      description,
      project: r.project?.trim() || input.defaultProject || null,
      deadline,
      deadlinePhrase,
      deadlineSource,
      status: 'pending',
      confidence: Math.round(confidence * 100) / 100,
      sourceText,
      sourceVerified,
      rationale: r.rationale,
      warnings,
    });
  }
  return out;
}

export function tidyDescription(s: string): string {
  const t = s.trim().replace(/\s+/g, ' ').replace(/[.;,\s]+$/, '');
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

