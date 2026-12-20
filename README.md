# PromiseGraph

**AI-powered commitment intelligence.** PromiseGraph reads conversations, meeting notes and transcripts, and finds
every promise in them ("I'll finish the payment integration by Friday"). It turns them into structured commitments
with an owner, recipient, deadline, project and the exact source sentence, then tracks them until they are kept.

> People don't forget because they don't care. They forget because their commitments are scattered across
> conversations. PromiseGraph turns those conversations into actionable responsibilities.

Built for AWS: Amplify · API Gateway · Lambda · **Amazon Bedrock** · DynamoDB · S3 · Cognito · EventBridge · CloudWatch.

## Quick start (local, no AWS needed)

```bash
npm install
cp packages/backend/.env.example packages/backend/.env
cp packages/frontend/.env.example packages/frontend/.env
npm run dev          # API → http://127.0.0.1:4000 · app → http://127.0.0.1:5173
```

Open the app, click **Load demo workspace**, then try **Capture → Demo conversation**.

Locally, extraction runs on a deterministic **rule-based extractor, not an LLM**. Every result it produces is labelled
"Local rules · not Bedrock". Set `AI_PROVIDER=bedrock` (with AWS credentials) to use Amazon Bedrock. See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Easiest way on Windows: double-click `run.bat`

`run.bat` in the project folder works on a PC with nothing installed:

1. **Node.js.** It uses an installed Node.js 22+ if one exists. Otherwise it downloads the official Node.js ZIP
   (about 40 MB) into `.runtime/`, after checking it against the SHA-256 list published by nodejs.org. Nothing is
   installed system-wide and no admin rights are needed.
2. **Packages and build.** It runs `npm ci` and builds the app (`release/PromiseGraph`), but only when they are
   missing or out of date.
3. **Start.** It starts the app and opens the browser. Data is kept in `data/` next to `run.bat`.

The first run needs internet (Node.js and npm packages) and takes a few minutes. Later runs start in seconds and
work offline.

## Windows package for non-developers (no installs, works offline)

```bash
npm run package:windows   # on Windows → release/PromiseGraph-Windows.zip (~37 MB)
```

The ZIP has everything needed to run the app: the built web app, the local server bundled into one file
(`app/server.mjs`, so no `node_modules`), and a copy of the signed Node.js runtime this command runs on
(`runtime/node.exe`). The recipient extracts the ZIP and double-clicks **Start PromiseGraph**. The launcher then:

- picks a free port starting at 4000;
- serves the app and API on `127.0.0.1` only, so nothing is exposed to the network and no firewall prompt appears;
- keeps data in a `data` folder next to the launcher;
- opens the default browser.

Double-clicking again while the app is running just reopens the browser. Plain-language instructions are in
`HOW TO START.txt` inside the ZIP. Optional settings, such as Bedrock, can go in a `settings.env` file next to the
launcher, using the same variables as `packages/backend/.env.example`. The package is built for Windows 10/11 x64 and
uses the local rule-based extractor by default.

## Demo script

1. **Settings** → set your name to `Alex`.
2. **Dashboard** → *Load demo workspace*: 3 past conversations, 12 commitments, including overdue, due-soon,
   completed and cancelled items, plus reminders.
3. **Capture** → *Demo conversation* → *Extract commitments*:
   ```
   Alex: I'll finish the payment integration by Friday.
   John: I'll review the code tomorrow.
   Sarah: I'll send the final design before Monday.
   Alex: I'll also fix the authentication issue next Tuesday.
   ```
   You get 4 commitments, with each deadline resolved from the conversation date. Edit if needed, then save.
4. Tick a commitment to **complete** it. Only you can do this; nothing is ever auto-completed.
5. **Graph** → click *Alex* to trace his promises, recipients, projects and deadlines.
6. **Assistant** → "What did I promise John?" · "Which commitments are overdue?" · "Which project has the most
   outstanding commitments?" Each answer lists the stored records it is based on.

## Documentation

| Doc | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | AWS architecture, flows, AI post-processing, DynamoDB schema and access patterns, security |
| [docs/API.md](docs/API.md) | REST API reference with request and response examples |
| [docs/PROMPTS.md](docs/PROMPTS.md) | Bedrock system prompts, user prompts and tool schemas (generated from code) |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local development, testing, AWS deployment (SAM + Amplify), operations, troubleshooting |
| `packages/*/.env.example` | Environment variable examples (no secrets) |
| `infra/template.yaml` · `amplify.yml` | Infrastructure as code and frontend build |

## Repository layout

```
packages/shared     Types, zod schemas, deadline resolution, status logic (shared by API and UI)
packages/backend    Lambda handlers, router, services, Bedrock + local AI providers, DynamoDB + local repos
packages/frontend   React 19 + TypeScript + Tailwind v4 SPA, React Flow graph
infra/              AWS SAM template
docs/               Documentation
```

## Feature status

### Implemented

**P0**
* Conversation input: paste chat or email, meeting notes, transcripts, plus title, date, timezone and default project.
* AI extraction via Bedrock (Converse API + tool use, zod-validated, one corrective retry) and a separate, clearly
  labelled local rule-based provider.
* Commitment vs. non-commitment classification (questions, suggestions, hypotheticals, conditionals, plans and past work are
  ignored, with reasons shown); multiple commitments per conversation; `null` for unknown fields; verbatim source text.
* Deterministic guards against invented people, recipients and deadlines, plus deadline re-resolution relative to the
  conversation date and timezone.
* Review screen: edit every field, include or exclude items, add missed ones, view the structured JSON, see highlighted source.
* Persistence (DynamoDB single table, or a local JSON file) with per-user isolation.
* Commitment list with search, grouping, filters (person, project, deadline, status, source conversation) and deep links;
  edit, complete, reopen, cancel, delete.
* Interactive React Flow graph: people, commitments, projects and deadline nodes; click-to-inspect; filters;
  overdue highlighting; minimap and controls.

**P1**
* Effective status (pending, due soon, overdue, completed, cancelled) computed in the user's timezone, with a configurable
  "due soon" window.
* Scheduled deadline monitor (EventBridge hourly), in-app reminders with no duplicates per deadline, and an activity log.
* Dashboard: totals, pending, due soon, overdue, completed, completion rate, overdue alert, needs-attention list,
  upcoming timeline, recent items, project summaries, activity, sources; person and project filters.
* Smart assistant: retrieval first (max 40 records), answers cite only retrieved records, with retrieval filters shown.
* Projects: automatic creation from conversations, CRUD, per-project stats.

**P2 / platform**
* Document upload (`.txt .md .vtt .srt .csv`, max 1 MB) via S3 presigned URLs; VTT/SRT transcript normalisation.
* Responsive layout with a mobile navigation bar.
* Cognito sign-up, verification and sign-in (enabled when the Cognito env vars are set).
* Demo workspace seeding and "delete all my data".
* AWS SAM template, esbuild Lambda bundles, Amplify build spec, structured CloudWatch logging.

### Not implemented (out of scope for this MVP)
* **Email/push notifications**: reminders are in-app only. Amazon SES delivery would be added to the monitor Lambda.
* **Voice input / audio transcription**: transcripts must already be text (an Amazon Transcribe step would precede extraction).
* **Native mobile app**: the web app is responsive only.
* **Integrations** (Slack, email inbox, Jira/GitHub) for importing conversations or providing completion evidence.
  Completion is manual by design.
* **Teams and sharing**: each account is private; there are no shared workspaces.
* PDF/DOCX upload (plain-text formats only).

### Verification status
* Automated: 29 shared tests (deadline resolution) and 14 backend tests (extraction, guards, planner) pass; all three packages
  typecheck; the frontend production build and the Lambda bundles build.
* Exercised end to end locally in a browser: demo seeding, extraction → review → save, completion, graph inspection,
  settings and assistant questions. Also exercised over the API: transcript upload with ownership checks, and the bundled Lambda
  handler (auth required, validation).
* **Not yet exercised against real AWS**: the Bedrock provider, the DynamoDB repository, S3 presigning, Cognito sign-in
  and the SAM deployment were built and typechecked but not run against an AWS account from this environment. The
  SAM template was syntax-checked only (SAM CLI was not available). Run through
  [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) §3 before relying on them.
