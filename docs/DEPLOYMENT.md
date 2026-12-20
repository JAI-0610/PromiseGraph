# Running, testing and deploying PromiseGraph

## 1. Local development (no AWS account needed)

Requirements: Node.js 22+ and npm 10+.

```bash
npm install
cp packages/backend/.env.example packages/backend/.env      # local-rules AI, JSON-file DB, local disk, single dev user
cp packages/frontend/.env.example packages/frontend/.env
npm run dev                                                  # API on :4000, web on http://127.0.0.1:5173
```

Or run them separately with `npm run dev:api` and `npm run dev:web`. Open the app and click **Load demo workspace**
on the dashboard, or paste a conversation on **Capture**.

Local mode is fully functional, and its results are labelled honestly:

| Concern | Local implementation | Where it shows |
|---|---|---|
| AI | `local-rules`: a deterministic rule-based extractor and template assistant. **Not an LLM** | Sky-blue "Local rules · not Bedrock" badge on every result, in the sidebar and in Settings |
| Database | JSON file `packages/backend/.data/promisegraph-db.json` (git-ignored) | Sidebar "Local JSON store" |
| Uploads | Local disk via `PUT /local-uploads/…` | Settings → System |
| Auth | One user, `LOCAL_USER_ID`. **Refused inside Lambda** | Settings → System |
| Monitor | Runs 2 s after start and every 10 minutes; `npm run monitor -w @promisegraph/backend` runs it once | Notifications bell |

### Using real AWS services from your machine

Credentials come from the standard AWS chain (`aws configure`, `aws sso login`, or environment variables).
Never put keys in `.env` files.

```bash
# packages/backend/.env
AI_PROVIDER=bedrock
BEDROCK_MODEL_ID=us.anthropic.claude-opus-5-5   # model or inference-profile id enabled in your account
AWS_REGION=us-east-1
# optional, against the deployed stack's resources:
STORAGE=dynamodb
TABLE_NAME=<TableName output>
FILE_STORAGE=s3
UPLOAD_BUCKET=<UploadBucketName output>
```

With `AI_FALLBACK_TO_LOCAL=true`, a Bedrock failure falls back to local rules. The result is then labelled
`local-rules` and carries a warning explaining why. It is never presented as a Bedrock result.

## 2. Testing

```bash
npm test             # vitest: shared (date resolution, 29 tests) + backend (extraction, guards, planner, 14 tests)
npm run typecheck    # tsc --noEmit in all three packages
npm run build        # frontend production build + Lambda bundles
```

What the automated tests cover:

* `packages/shared/src/dates.test.ts`: relative deadline resolution ("by Friday", "next Tuesday", "before Monday",
  "end of month", "in 3 business days", month names, numeric dates, year rollover, weekend edge cases).
* `packages/backend/src/ai/extraction.test.ts`: the demo scenario (exactly 4 commitments with correct owners and dates),
  rejection of questions, suggestions, hypotheticals, plans and conditionals, recipient detection, action items, VTT transcripts,
  post-processing guards (invented people, recipients and deadlines, unverifiable source text, deadline correction),
  and the assistant's query planner.

Manual end-to-end check (the demo script):

1. Settings → set "Your name in conversations" to **Alex**.
2. Dashboard → **Load demo workspace**. You should see 12 commitments, 3 overdue, and reminders in the bell.
3. Capture → **Demo conversation** → Extract. You should see 4 commitments (Alex ×2, John, Sarah) with deadlines resolved from the
   conversation date. Edit one, then **Save 4 commitments**.
4. Tick a commitment to complete it. The dashboard completion rate updates; the activity feed records it.
5. Graph → click **Alex**: the neighbourhood highlights and the inspector lists Alex's promises. Toggle "People with overdue only".
6. Assistant → "What did I promise John?", "Which commitments are overdue?", "Which project has the most outstanding
   commitments?" Each answer lists its supporting records.
7. Capture → **Tricky examples**: questions, suggestions, conditionals and plans appear under "Ignored statements" with reasons.

## 3. Deploying to AWS

### Prerequisites

* AWS account, with the AWS CLI configured and [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) installed.
* **Bedrock model access**: in the Bedrock console for your region, enable access to the Anthropic Claude model you
  will use. The default `us.anthropic.claude-opus-5-5` is a US cross-region inference profile; for other regions use the
  matching profile (e.g. `eu.…`) or a plain model id, passed as the `BedrockModelId` parameter.

### Backend (API Gateway, Lambda, DynamoDB, S3, Cognito, EventBridge)

```bash
npm install
npm run build --workspace @promisegraph/backend     # esbuild → packages/backend/dist/{api,workers}/index.mjs
sam deploy --guided --template-file infra/template.yaml --stack-name promisegraph --capabilities CAPABILITY_IAM
```

`sam deploy` zips the prebuilt bundles referenced by `CodeUri`; `sam build` is not needed. Guided deploy asks for the
parameters:

| Parameter | Default | Notes |
|---|---|---|
| `AllowedOrigin` | `*` | Set to your Amplify URL after the first frontend deploy, then redeploy |
| `AiProvider` | `bedrock` | `local-rules` for a stack without Bedrock (clearly labelled in the UI) |
| `BedrockModelId` | `us.anthropic.claude-opus-5-5` | Must be enabled in Bedrock model access |
| `AiFallbackToLocal` | `false` | |
| `LogRetentionDays` | `30` | |

The stack outputs `ApiUrl`, `UserPoolId`, `UserPoolClientId`, `TableName`, `UploadBucketName` and `Region`.

The DynamoDB table and S3 bucket use `DeletionPolicy: Retain`, so `sam delete` keeps your data. Delete them
manually if you want them gone.

### Frontend (AWS Amplify Hosting)

1. Push the repository to GitHub, GitLab, Bitbucket or CodeCommit.
2. Amplify console → **Create new app** → connect the repository and branch. Choose "monorepo" with app root
   `packages/frontend`. The repo's `amplify.yml` is detected.
3. Environment variables (from the stack outputs):
   * `AMPLIFY_MONOREPO_APP_ROOT` = `packages/frontend`
   * `VITE_API_URL` = `ApiUrl`
   * `VITE_COGNITO_USER_POOL_ID` = `UserPoolId`
   * `VITE_COGNITO_CLIENT_ID` = `UserPoolClientId`
4. **Rewrites and redirects** → add the SPA rule. Source address:
   `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webmanifest)$)([^.]+$)/>`,
   target `/index.html`, type `200 (Rewrite)`.
5. Deploy, then redeploy the SAM stack with `AllowedOrigin=https://<branch>.<appid>.amplifyapp.com` to tighten CORS on
   the API and the upload bucket.

These values are public identifiers, not secrets. No AWS credentials are ever shipped to the browser.

### Alternative frontend hosting (manual)

```bash
VITE_API_URL=... VITE_COGNITO_USER_POOL_ID=... VITE_COGNITO_CLIENT_ID=... npm run build --workspace @promisegraph/frontend
# upload packages/frontend/dist to any static host with an SPA fallback to index.html
```

## 4. Operations

* **Logs**: CloudWatch log groups `/aws/lambda/<stack>-api`, `-extract` and `-monitor`. Each line is JSON. Useful Logs
  Insights filters: `filter event = "extraction.completed"`, `filter event = "bedrock.error"`, `filter level = "error"`.
* **Monitor schedule**: hourly (`MonitorFunction` → `Hourly` event). Users can also click **Check deadlines now** in Settings.
* **Updating prompts**: edit `packages/backend/src/ai/prompts.ts` and bump `EXTRACTION_PROMPT_VERSION`, then run
  `npm run docs:prompts -w @promisegraph/backend` to regenerate `docs/PROMPTS.md`.
* **Cost**: everything is pay-per-use (on-demand DynamoDB, Lambda, HTTP API). Bedrock tokens dominate: one extraction
  sends the system prompt plus the conversation text, up to 60,000 characters.

## 5. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Extraction fails with "Bedrock denied access" | Enable model access in the Bedrock console for the region, or check `BedrockModelId` |
| "Bedrock rejected the request — check BEDROCK_MODEL_ID" | The model id or inference profile does not exist in the region |
| Extraction stuck, then "did not finish in time" | The extract Lambda hit its timeout; check `/aws/lambda/<stack>-extract` and retry |
| Browser CORS error | `AllowedOrigin` does not match the Amplify URL exactly (scheme, no trailing slash) |
| 401 on every call | Frontend `VITE_COGNITO_*` values do not match the stack; rebuild the frontend after changing them |
| Local web server unreachable | Vite binds to `127.0.0.1:5173`; open that address rather than an IPv6 `localhost` |
