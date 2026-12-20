# REST API

Base URL: the SAM output `ApiUrl` in AWS, or `http://localhost:4000` locally (the Vite dev server proxies `/api` to it).

* **Auth**: `Authorization: Bearer <Cognito ID token>` on every route except `GET /health`. Locally with
  `AUTH_MODE=local`, requests run as `LOCAL_USER_ID` and no token is needed.
* **Timezone**: send `X-Timezone: <IANA zone>` (the frontend sends the browser zone). It decides what "today" is for
  overdue and due-soon computation. Without it, the profile timezone is used.
* **Bodies** are JSON. Schemas live in `packages/shared/src/schemas.ts`; types in `packages/shared/src/types.ts`.
* **Errors** always look like `{ "error": { "code", "message", "details?" } }`:

| Status | code | When |
|---|---|---|
| 400 | `validation_error` | Body or query failed zod validation; `details` is `[{ path, message }]` |
| 400 | `invalid_json` / `bad_request` | Unparseable body / invalid operation |
| 401 | `unauthorized` | Missing or invalid token |
| 404 | `not_found` | Resource does not exist **for this user** (other users' ids also return 404) |
| 409 | `conflict` | e.g. duplicate project name, conversation already saved |
| 502 | `ai_provider_error` | Bedrock failed (message includes a hint for AccessDenied, Validation and Throttling) |
| 500 | `internal_error` | Unexpected; logged with `requestId` |

## System and profile

| Method | Path | Description |
|---|---|---|
| GET | `/health` | `{ ok, service: "promisegraph", version }`. Public |
| GET | `/system` | Which implementations are active: `{ aiProvider, modelId, storage, fileStorage, auth: "cognito" | "local-dev", region, version }` |
| GET | `/me` | `UserProfile` (created on first call with the client's timezone) |
| PUT | `/me/settings` | `{ displayName?, timezone?, dueSoonDays? (0–30), name? }` → `UserProfile` |
| DELETE | `/me/data` | Deletes all conversations, commitments, projects, activity and notifications. → `{ deleted }` |
| POST | `/demo/seed` | Replaces previous demo data with 3 demo conversations and 12 commitments, then runs the monitor. → `{ conversations, commitments, notifications }` |

## Conversations and extraction

| Method | Path | Description |
|---|---|---|
| GET | `/conversations` | `ConversationSummary[]` (no full text) |
| POST | `/conversations/analyze` | Start extraction. → **202** `Conversation` with `status: "analyzing"` |
| GET | `/conversations/:id` | `{ conversation, commitments }`. Poll until `status` is `analyzed`, `failed` or `saved` |
| POST | `/conversations/:id/retry` | Re-run a failed or analyzed extraction. → 202 |
| POST | `/conversations/:id/commitments` | Save confirmed candidates. → 201 `CommitmentView[]` |
| DELETE | `/conversations/:id?withCommitments=true` | Delete the conversation (and optionally the commitments saved from it) |

`POST /conversations/analyze`:

```json
{
  "title": "Payments stand-up",
  "text": "Alex: I'll finish the payment integration by Friday.\nJohn: I'll review the code tomorrow.",
  "sourceType": "paste",
  "conversationDate": "2026-12-13",
  "timezone": "America/New_York",
  "defaultProject": "Project Alpha"
}
```

Send `s3Key` (from `/uploads/presign`) instead of `text` for uploaded documents. `sourceType` is
`paste | upload | meeting-notes | transcript`.

When analysed, `conversation.extraction` is an `ExtractionResult`:

```json
{
  "provider": "bedrock",
  "modelId": "us.anthropic.claude-opus-5-5",
  "durationMs": 4210,
  "extractedAt": "2026-12-13T15:02:11.204Z",
  "candidates": [
    {
      "candidateId": "cand_0mxkm2…",
      "person": "Alex",
      "recipient": null,
      "description": "Finish the payment integration",
      "project": "Project Alpha",
      "deadline": "2026-12-18",
      "deadlinePhrase": "by Friday",
      "deadlineSource": "rule",
      "confidence": 0.95,
      "sourceText": "I'll finish the payment integration by Friday.",
      "sourceVerified": true,
      "rationale": "First-person commitment to a concrete action.",
      "warnings": []
    }
  ],
  "ignored": [{ "text": "Can you send it?", "speaker": "John", "reason": "question", "explanation": null }],
  "warnings": []
}
```

`POST /conversations/:id/commitments`:

```json
{ "commitments": [{ "person": "Alex", "recipient": null, "description": "Finish the payment integration",
  "project": "Project Alpha", "deadline": "2026-12-18", "deadlinePhrase": "by Friday",
  "deadlineSource": "rule", "confidence": 0.95, "sourceText": "I'll finish the payment integration by Friday." }] }
```

## Commitments

| Method | Path | Description |
|---|---|---|
| GET | `/commitments` | `CommitmentView[]` sorted by urgency. Query: `status` (`pending, due_soon, overdue, completed, cancelled, open`), `person` (maker or recipient), `project` (name or id), `conversationId`, `from`, `to` (deadline range, `YYYY-MM-DD`) |
| POST | `/commitments` | Manual entry. Same fields as a confirmed candidate plus optional `conversationId`. → 201 |
| PATCH | `/commitments/:id` | Any of `person, recipient, description, project, deadline, status` (`pending, completed, cancelled`). Completing sets `completedAt`; reopening clears it |
| DELETE | `/commitments/:id` | → 204 No Content |

A `CommitmentView` is the stored `Commitment` plus `effectiveStatus` (`pending, due_soon, overdue, completed, cancelled`)
and `daysUntilDue`.

## Projects

| Method | Path | Description |
|---|---|---|
| GET | `/projects` | `ProjectSummary[]` with counts (`total, open, dueSoon, overdue, completed, completionRate, people`) |
| POST | `/projects` | `{ name, description? }` → 201. 409 if the name exists |
| PATCH | `/projects/:id` | `{ name?, description? }`. Renaming updates the name on its commitments |
| DELETE | `/projects/:id` | Deletes the project; its commitments are kept and unassigned |

## Activity, notifications and monitoring

| Method | Path | Description |
|---|---|---|
| GET | `/activity?limit=50` | Newest-first activity (`conversation_analyzed, commitment_created, commitment_updated, status_changed, commitment_deleted, reminder_due_soon, overdue_detected, project_created, demo_seeded`), max 200 |
| GET | `/notifications` | Latest 50 reminders (`due_soon`, `due_today`, `overdue`) |
| POST | `/notifications/read` | `{ ids?: string[] }`; omitting `ids` marks everything read |
| POST | `/notifications/scan` | Run the deadline monitor now for the current user. → `{ scanned, notifications, overdueDetected, dueSoon, dueToday }` |

## Assistant

`POST /assistant/query` with `{ "question": "What did I promise John?", "timezone": "Europe/London" }` returns:

```json
{
  "answer": "You have **1** open promise to John: …",
  "provider": "bedrock",
  "modelId": "us.anthropic.claude-opus-5-5",
  "references": [ /* CommitmentView[] that support the answer — always real stored records */ ],
  "retrieval": { "filters": ["made by Alex", "promised to John"], "matched": 1, "total": 16 },
  "durationMs": 2310
}
```

## Uploads

`POST /uploads/presign` with `{ fileName, contentType, size }` (types: `text/plain, text/markdown, text/vtt,
application/x-subrip, text/csv`, max 1 MB) → `{ uploadUrl, s3Key, headers, expiresInSeconds }` (300 s). `PUT` the file to `uploadUrl` with the
returned headers, then call `/conversations/analyze` with `{ s3Key, sourceType: "upload", … }`.
