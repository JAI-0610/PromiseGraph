// Regenerates docs/PROMPTS.md from src/ai/prompts.ts so the documentation never drifts from the code.
// Run: npm run docs:prompts --workspace @promisegraph/backend
import { writeFileSync } from 'node:fs';
import {
  ANSWER_TOOL,
  ASSISTANT_SYSTEM_PROMPT,
  EXTRACTION_PROMPT_VERSION,
  EXTRACTION_SYSTEM_PROMPT,
  RECORD_COMMITMENTS_TOOL,
  buildAssistantUserPrompt,
  buildExtractionUserPrompt,
} from '../src/ai/prompts';

const fence = (lang: string, s: string) => '```' + lang + '\n' + s.trim() + '\n```';
const demo = `Alex: I'll finish the payment integration by Friday.
John: I'll review the code tomorrow.
Sarah: I'll send the final design before Monday.
Alex: I'll also fix the authentication issue next Tuesday.`;

const md = `# Bedrock prompts

> Generated from \`packages/backend/src/ai/prompts.ts\` by \`scripts/gen-prompts-doc.ts\` — do not edit by hand.
> Extraction prompt version: **${EXTRACTION_PROMPT_VERSION}**

Both calls use the Bedrock **Converse API** with a single tool and \`toolChoice: { auto: {} }\`
(current Claude models reject forced tool choice). The tool input is validated with zod
(\`modelExtractionSchema\` / \`modelAnswerSchema\` in \`packages/shared/src/schemas.ts\`); on a validation failure
the request is retried once with the validation errors appended to the user prompt. Model output is never trusted
blindly — see "Post-processing" in [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Commitment extraction

### System prompt
${fence('text', EXTRACTION_SYSTEM_PROMPT)}

### User prompt (example: the demo conversation)
${fence('text', buildExtractionUserPrompt({ text: demo, conversationDate: '2026-12-13', timezone: 'America/New_York', defaultProject: 'Project Alpha', selfName: null, participants: ['Alex', 'John', 'Sarah'] }))}

### Tool: \`${RECORD_COMMITMENTS_TOOL.name}\`
${fence('json', JSON.stringify(RECORD_COMMITMENTS_TOOL, null, 2))}

## 2. Smart assistant (retrieval-grounded answers)

The assistant never sees the whole database: \`services/assistant.ts\` first plans the query (people, roles,
project, status, time window), retrieves at most 40 matching records, and only those records are sent.
References shown in the UI are restricted to the ids of records that were actually retrieved.

### System prompt
${fence('text', ASSISTANT_SYSTEM_PROMPT)}

### User prompt (example)
${fence('text', buildAssistantUserPrompt({ question: 'What did I promise John?', today: '2026-12-13', selfName: 'Alex', intent: 'list', filters: ['made by Alex', 'promised to John'], totalRecords: 16, aggregates: { matched: 1, overdue: 1 }, records: [{ id: 'cmt_123', person: 'Alex', recipient: 'John', description: 'Update the API documentation for the checkout service', project: 'Project Alpha', deadline: '2026-12-04', status: 'overdue', daysUntilDue: -9, conversation: 'Sprint 14 planning' }] }))}

### Tool: \`${ANSWER_TOOL.name}\`
${fence('json', JSON.stringify(ANSWER_TOOL, null, 2))}
`;
writeFileSync(new URL('../../../docs/PROMPTS.md', import.meta.url), md);
console.log('wrote docs/PROMPTS.md');
