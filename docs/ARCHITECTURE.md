# Architecture

## Overview

```
                ┌──────────────────────────────┐
  Browser ─────▶│ AWS Amplify Hosting          │  React 19 + TypeScript + Tailwind v4 (Vite build)
                │ packages/frontend            │  React Flow graph · TanStack Query · aws-amplify/auth
                └──────────────┬───────────────┘
                   Cognito ID token (Bearer)
                               ▼
                ┌──────────────────────────────┐      ┌───────────────────────────┐
                │ Amazon API Gateway (HTTP API)│─────▶│ Amazon Cognito user pool  │ JWT authorizer
                │ CORS · throttling            │      └───────────────────────────┘
                └──────────────┬───────────────┘
                               ▼
                ┌──────────────────────────────┐ async invoke ┌──────────────────────────┐
                │ Lambda: api (Node 22, arm64) │─────────────▶│ Lambda: extract          │
                │ router · validation · auth   │              │ Bedrock Converse + tool  │
                └───┬──────────┬──────────┬────┘              └────┬───────────┬─────────┘
                    │          │          │ assistant               │           │
                    ▼          ▼          ▼                         ▼           ▼
              DynamoDB     Amazon S3   Amazon Bedrock ◀────────────┘       DynamoDB / S3
            (single table) (uploads)  (Claude via Converse)

   EventBridge schedule (hourly) ─▶ Lambda: monitor ─▶ DynamoDB GSI3 ─▶ reminders + activity
   All Lambdas ─▶ CloudWatch Logs (structured JSON: extraction.completed, bedrock.error, http.request, …)
```

Every AWS service has one job. There is no queue, no Step Functions and no OpenSearch: the async Lambda invoke
covers the only long-running operation (extraction), and DynamoDB queries cover retrieval for the assistant.

| Service | Used for |
|---|---|
| Amplify Hosting | Static hosting and CI build of the SPA (`amplify.yml`) |
| API Gateway HTTP API | Public HTTPS endpoint, Cognito JWT authorizer, CORS, throttling |
| Lambda | `api` (all REST routes), `extract` (Bedrock extraction, 5 min timeout), `monitor` (deadline detection) |
| Bedrock | Commitment extraction and assistant answers (Converse API, tool use) |
| DynamoDB | All application data, single-table design, on-demand, PITR, encrypted |
| S3 | Uploaded documents (presigned PUT, private, TLS-only, SSE) |
| Cognito | Sign-up/sign-in; the token's `sub` is the tenant key for every record |
| EventBridge | Hourly schedule for the deadline monitor |
| CloudWatch | Logs (30-day retention) with structured JSON events |

## Code layout

```
packages/
  shared/     Domain types, zod schemas, date resolution, status logic. Used by both frontend and backend.
  backend/
    src/handlers/     Lambda entry points (api.ts, workers.ts)
    src/http/         Framework-free router + route table (same code runs locally and in Lambda)
    src/services/     Business logic: conversations, commitments, projects, assistant, monitor, seed
    src/ai/           Providers (bedrock.ts, local-rules.ts), prompts, transcript normalisation, post-processing
    src/repo/         Repository interface + DynamoDB and local-JSON implementations
    src/storage/      S3 and local-disk object storage
    src/local/        Local dev HTTP server and monitor runner
    scripts/          esbuild bundling, prompt-doc generator
  frontend/
    src/pages/        Landing, Dashboard, Capture, ConversationReview, Commitments, Graph, Projects, Assistant, Settings, SignIn
    src/components/   UI kit, layout shell, commitment row/drawer/filters
    src/lib/          API client, auth, React Query hooks, formatting
infra/template.yaml   AWS SAM template for the whole backend
```

The backend has three seams (`Repository`, `ObjectStorage`, `AiProvider`), each with an AWS implementation and a
local one. That gives you full local development with no AWS account. The UI always says which implementation produced a
result.

## Main flows

### Capture → extract → review → save

1. **Capture**: the user pastes text, or uploads a `.txt/.md/.vtt/.srt/.csv` file. Uploads go straight to S3 via
   a presigned PUT; the key is always `uploads/<userId>/…`, and `assertOwnedKey` rejects any other key.
2. `POST /conversations/analyze` validates the request, stores the conversation with status `analyzing`, and
   **async-invokes** the `extract` Lambda, then returns `202`. (Extraction can take longer than API Gateway's 30 s limit.)
3. **extract**: normalises the transcript (strips VTT/SRT timing, maps `<v Name>` voice tags), detects speaker labels,
   calls the provider, then runs **deterministic post-processing** (below). It stores the result as `analyzed`, or as `failed`
   with the error message. A job still `analyzing` after 6 minutes is reported as failed on the next read.
4. The frontend polls `GET /conversations/:id`. When the job is done it shows the editable candidates, the ignored statements with
   reasons, the highlighted source text and the raw JSON.
5. **Nothing is stored as a commitment until the user confirms.** `POST /conversations/:id/commitments` saves the
   selected (possibly edited) candidates, creates any new projects, and logs activity.

### Post-processing (`src/ai/postprocess.ts`): model output is checked, not trusted

| Guard | Effect |
|---|---|
| Speaker check | If `person` is not in the text, confidence is halved and a warning added; "I/me" become the user's display name or "Me" |
| Recipient check | A recipient who does not appear in the text is removed |
| Source verification | `sourceText` must appear in the conversation (whitespace and quote-insensitive); otherwise confidence ×0.6 and a warning |
| Deadline re-resolution | `resolveDeadline()` (shared, unit-tested) re-computes the date from the phrase and the conversation date. If the model's date differs, the rule wins and the UI shows "Deadline corrected from X to Y" |
| No invented deadlines | A model date with no supporting phrase in the text is removed |
| Dedupe and defaults | Duplicates are merged; the conversation's default project fills an empty project only |

### Status model and forgotten-promise detection

* Stored status: `pending | completed | cancelled`. Only the user can change it (`PATCH /commitments/:id`).
  No code path marks a commitment completed automatically.
* Effective status is computed at read time in the user's timezone: `overdue` (deadline passed),
  `due_soon` (within the user's "due soon" window, 3 days by default), otherwise `pending`.
* The **monitor** (hourly via EventBridge; every 10 min in local dev; on demand from Settings) queries GSI3 for open
  commitments due up to the user's window. It creates at most **one notification per kind**
  (`due_soon`, `due_today`, `overdue`) per deadline. `remindersSent` is reset when the deadline changes. The monitor never
  changes status.

### Smart assistant (retrieval first)

`services/assistant.ts` turns the question into a retrieval plan: names and their role ("promised to John", "made by Alex"),
"I/me" mapped to the display name, project, status words, time windows ("this week", "approaching") and aggregate intents
("which project has the most…"). It retrieves at most 40 matching records with precomputed aggregates, and only then calls
the model. The answer's references are filtered to ids that were actually retrieved, so the UI's "Supporting records" are
always real rows. With `AI_PROVIDER=local-rules` the same retrieval feeds template answers, labelled "Local rules · not Bedrock".

### Graph

The graph is built client-side from the user's commitments (`pages/Graph.tsx`) with React Flow, in four columns:
**people → commitments → projects → deadline buckets**. Edge colour is status; dashed violet edges point to the
recipient; overdue edges are animated. Clicking a node highlights its 1–2 hop neighbourhood and opens an inspector with
counts and actions (complete, edit, open the source conversation). Filters are shared with the Commitments page, plus
"show closed", "deadline nodes" and "people with overdue only".

## DynamoDB single-table design

Table keys: `PK` (partition), `SK` (sort). All items for a user live under one partition, `USER#<userId>`, so every
query is tenant-scoped by construction. The partition key always comes from the verified Cognito `sub`.

| Entity | PK | SK | GSI attributes |
|---|---|---|---|
| User profile/settings | `USER#<uid>` | `PROFILE` | — |
| Conversation | `USER#<uid>` | `CONV#<convId>` | — |
| Commitment | `USER#<uid>` | `COMMIT#<id>` | GSI1, GSI2 (if from a conversation), GSI3 (if open with a deadline) |
| Project | `USER#<uid>` | `PROJECT#<id>` | — |
| Activity | `USER#<uid>` | `ACT#<isoTs>#<id>` | — |
| Notification | `USER#<uid>` | `NOTIF#<isoTs>#<id>` | — |

| Index | PK | SK | Purpose |
|---|---|---|---|
| GSI1 | `USER#<uid>#STATUS#<status>` | `<deadline or 9999-12-31>#<id>` | Commitments by stored status, in deadline order (`GET /commitments?status=…`) |
| GSI2 | `USER#<uid>#CONV#<convId>` | `COMMIT#<id>` | Commitments saved from a conversation |
| GSI3 (sparse) | `OPEN#<yyyy-mm>` | `<deadline>#<uid>#<id>` | Cross-user scan for the monitor, sharded by deadline month to avoid a hot key. Items leave the index when completed or cancelled |

IDs are time-sortable (`newId(prefix)`), so `ACT#` and `NOTIF#` sort keys give reverse-chronological feeds with
`ScanIndexForward=false`.

### Access patterns

| # | Pattern | Operation |
|---|---|---|
| 1 | Get or create profile | GetItem `PK=USER#uid, SK=PROFILE` |
| 2 | List conversations | Query `PK=USER#uid, SK begins_with CONV#` |
| 3 | Get conversation | GetItem `SK=CONV#id` |
| 4 | List all commitments (dashboard, graph) | Query `SK begins_with COMMIT#` |
| 5 | Commitments by status | Query GSI1 `GSI1PK=USER#uid#STATUS#pending` |
| 6 | Commitments from a conversation | Query GSI2 |
| 7 | Projects | Query `SK begins_with PROJECT#` |
| 8 | Activity feed / notifications | Query `SK begins_with ACT#` / `NOTIF#`, descending, limit |
| 9 | Open commitments due by date X (all users) | Query GSI3 per month shard over the last 12 months, `GSI3SK <= X` |
| 10 | Delete all my data | Query the partition (keys only) + BatchWriteItem with retry of unprocessed items |

Projects and names are denormalised onto commitments (`project`, `projectId`), so lists render without joins; renaming
a project rewrites the denormalised name.

## Security

* **Authentication**: Cognito user pool; API Gateway validates the JWT (issuer and audience) before Lambda runs. Only `GET /health` is public.
  The backend refuses to start in Lambda unless `AUTH_MODE=cognito`.
* **Tenant isolation**: the user id comes only from the verified token's `sub`. Every repository method takes the
  user id and builds `PK=USER#<uid>`; there is no API that accepts another user's id. S3 keys are prefixed with the user id
  and verified on use.
* **No credentials in the frontend**: the browser holds only Cognito tokens and public ids (user pool id, client id,
  API URL). Lambdas use IAM roles; local dev uses the standard AWS credential chain.
* **Least-privilege IAM**: CRUD on the one table; `s3:GetObject/PutObject` on `uploads/*` only; `bedrock:InvokeModel`;
  `lambda:InvokeFunction` on the extract function only.
* **Input validation**: every request body and query is validated with zod (size limits on text, names and uploads).
  Errors return `400 validation_error` with field paths.
* **Prompt injection**: conversations are wrapped in `<conversation>` tags and the system prompt treats them as untrusted
  data. Output is schema-validated and post-processed against the source text.
* **Data at rest**: DynamoDB SSE with point-in-time recovery; S3 SSE-S3, all public access blocked, TLS-only bucket policy.
