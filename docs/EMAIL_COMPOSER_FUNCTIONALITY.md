# Email Composer & Job-to-Outreach Functionality

This document describes the end-to-end architecture for structured job extraction, Job-to-Email auto-population, Career Profile grounding, the redesigned Email Composer state machine, Qwen3-14B / Gemini fallback routing, transient database recovery, and Gmail approval workflows in Mitraa.

---

## 1. Job Extraction & Review-Before-Save Workflow

Users can create a job from **pasted text**, a **public job URL**, or a **job posting screenshot (OCR)**. Jobs are never saved automatically from partial extraction — the user reviews, edits, and confirms all fields before persistence.

### Sources & Extractors (`apps/api/src/utils/jobExtractor.ts`)

- **Text (`POST /api/jobs/extract-text`)**: Calls `extractJobFromText(text, "TEXT")`.
- **URL (`POST /api/jobs/extract-url`)**: Uses `urlSafety` fetcher + `extractJobFromHtml(html, finalUrl)`. Prefers JSON-LD `JobPosting` metadata (`hiringOrganization`, `jobLocation`, `jobLocationType: "TELECOMMUTE"`, `employmentType`, `validThrough`, `baseSalary`, `description`) and falls back to semantic HTML and deterministic heuristics.
- **Screenshot (`POST /api/jobs/extract-screenshot`)**: Runs OCR via `extractTextFromScreenshot(buffer, ocrEngine)` and passes the extracted text through `extractJobFromText(text, "SCREENSHOT")`.

### Extracted Fields (`packages/shared/src/schemas/job.schema.ts`)

Every extraction returns `ExtractedJobData`, and every saved `JobDTO` computes `extractedDetails: JobExtractedDetailsDTO` on read inside `JobsService.toJobDTO()` (`apps/api/src/modules/jobs/jobs.service.ts`):

- Core fields persisted in the `Job` table: `company`, `role`, `description`, `location`, `employmentType`, `experienceLevel`, `salaryRange`, `jobUrl`, `sourceType`, `status`.
- Derived `extractedDetails` (zero-migration read-time computation so existing saved jobs immediately benefit without altering production database schema):
  - `workMode` (`Remote`, `Hybrid`, `Onsite`, or `""`)
  - `minExperienceYears` / `maxExperienceYears` (`number | null`)
  - `requiredSkills` / `preferredSkills` (`string[]`)
  - `responsibilities` (`string[]`)
  - `qualifications` (`string[]`)
  - `educationRequirements` (`string[]`)
  - `applicationUrl` (`string`)
  - `applicationDeadline` (`string`)
  - `recruiterContact` (`{ name, email, phone, linkedinUrl } | null`)
  - `additionalNotes` (`string[]`)

### Safety & Integrity Rules

- **Zero fabrication**: Unknown fields remain empty strings, `null`, or `[]`.
- **Original description preserved**: In `apps/web/src/components/features/jobs/add-job-dialog.tsx`, `appendMissingMetadata()` preserves the full pasted/extracted job description verbatim and only appends user-added metadata not already present in the description.
- **Duplicate detection**: `JobsService.ensureNoDuplicateJob()` checks existing jobs scoped to the authenticated `userId` and throws HTTP `409 DUPLICATE_JOB` when either:
  - the normalized `jobUrl` matches (origin + pathname, ignoring trailing slash and query params), or
  - normalized `company` and `role` both match.
- Different users may independently save the same job (cross-user isolation).

---

## 2. Job-to-Email Auto-Population

- Both `JobDetailView` (`apps/web/src/components/features/jobs/job-detail-view.tsx`) and `JobCard` (`apps/web/src/components/features/jobs/job-card.tsx`) link to `/emails?jobId=<job.id>` via the **Create Email** action.
- Opening `/emails?jobId=...` or picking a linked job in `EmailComposerView` (`apps/web/src/components/features/emails/email-composer.tsx`):
  1. Defaults outreach purpose to `job_application` when arriving from a job.
  2. Always fetches the latest saved job record by ID via `useJob(selectedJobId)` (`GET /api/jobs/:id`), where backend ownership is verified (`404 JOB_NOT_FOUND` for missing or cross-user IDs).
  3. Runs `deriveJobComposerPatch()` (`apps/web/src/lib/composer-state.ts`) to auto-populate `company`, `role`, and recruiter email/name when present.
  4. **Preserves manual recipient edits**: Once the user types a recipient email or name (or selects one from Contact Discovery / Recent Gmail Activity), switching linked jobs updates company/role/JD context without overwriting those manual fields.
  5. Displays an **"Auto-populated from saved job"** summary banner with location, experience level, detected skills, and an expandable view of the full description sent to AI.
  6. Displays a **"Profile ready"** badge summarizing active project and skill counts from the user's Career Profile.

---

## 3. Career Profile Grounding & LangGraph Generation Flow

`OutreachService` (`apps/api/src/modules/outreach/outreach.service.ts`) orchestrates generation as a 5-node LangGraph `StateGraph`:

```text
START
  -> retrieveCareer        (loads user profile, projects, skills, experience, links, job, contact, Gmail log date)
  -> analyzeJob            (merges regex patterns + extractJobDetailsFromText().requiredSkills, capped at 12; maps to verified evidence)
  -> rankEvidenceAndLinks  (selects top 2 relevant projects, top 2 experience items, ranked skills, and up to 4 verified links)
  -> buildPrompt           (passes up to 2,500 chars of job description, matched skills, unverified gaps, and tone/action instructions)
  -> generateAndValidate   (routes through EmailGenerationService, parses strict JSON, validates URLs/factuality/word counts)
  -> END
```

Key grounding details:

- `outreach.analyzer.ts` combines `REQUIREMENT_PATTERNS` with `extractJobDetailsFromText(description).requiredSkills` so extracted job skills directly inform skill ranking and requirement-to-evidence matching.
- `outreach.prompts.ts` passes up to `2500` characters of `job.description` (raised from `600`) so responsibilities, requirements, and context are preserved for Qwen/Gemini.
- Missing requirements are placed in `analysis.gaps` and explicitly marked **"DO NOT claim"**.
- Only URLs present in the user's verified links are permitted in generated drafts.

---

## 4. Email Composer State Machine

State logic is isolated in pure helpers inside `apps/web/src/lib/composer-state.ts` and consumed by `EmailComposerView`:

```ts
type EmailComposerState =
  | "initial"
  | "generating"
  | "generated"
  | "editing"
  | "sending"
  | "sent"
  | "error";
```

### Visibility Rule (`shouldShowEmailEditor`)

- **`initial` / `generating` / `error` (with no prior or restored draft)**: Shows **only** the configuration form (outreach type, linked job, target company, role, recipient name/email, CC/BCC, custom focus, writing tone, and **Generate Templates**). Subject, Email Body, refinement actions, Save Draft, and Send Email remain **hidden**.
- **`generated` / `editing` / `sending` / `sent`** (or when a draft was restored across a Gmail OAuth round-trip via `sessionStorage`): Reveals the **3 selectable alternatives**, provider attribution badge, requirement-match metadata, refinement action bar, Subject/Body editor, and Gmail Draft/Send buttons.

### Transitions & Edit Safety

- Clicking **Generate Templates** validates inputs client-side, transitions to `generating`, and calls `POST /api/outreach/generate`.
- On success: stores 3 alternatives, populates Subject and Body from alternative #1, sets state to `generated`.
- On failure: keeps any existing draft intact (transitions to `editing` if alternatives or a restored draft exist, otherwise `error` with **Retry** and **no fake empty editor**).
- Editing Subject or Body sets `hasManualEdits = true` and state `editing`. Switching alternatives or regenerating prompts an inline **`Keep editing` / `Replace edits`** confirmation before overwriting manual changes.

---

## 5. AI Provider Routing & Fallback (`apps/api/src/modules/ai/`)

- **Primary model**: `Qwen/Qwen3-14B` via Hugging Face Inference Providers (`HuggingFaceEmailModel`, OpenAI-compatible router at `HF_BASE_URL`).
- **Fallback model**: Gemini (`GeminiEmailFallback`), invoked **only** when Qwen fails due to configuration (`missing_hf_token`), provider unavailability, timeout, rate limit, or malformed output after retry.
- **No silent fallback on client errors**: HTTP `4xx` validation/auth errors are returned directly without retrying or switching providers.
- **No fake success**: If both Qwen and Gemini fail (or neither is configured), `EmailGenerationService` throws `503 AI_NOT_CONFIGURED` / `503 AI_GENERATION_FAILED` or `502 AI_OUTPUT_INVALID`.
- **Safe structured logs**: `[email.ai]` logs `requestId`, `taskType`, `action`, `primaryProvider`, `actualProvider`, `fallbackUsed`, `fallbackReason`, `latencyMs`, and `status` — never tokens, prompts, or secrets.
- **Frontend isolation**: `HF_TOKEN` and `NEXT_PUBLIC_HF_*` never appear in `apps/web/src`. The UI displays only a subtle badge (`Qwen3 generated` or `Gemini fallback generated`).

---

## 6. Production Startup Diagnostics & Transient DB Recovery

### Startup Diagnostics (`apps/api/src/server.ts`)

Logs non-sensitive runtime status on boot:

```text
[startup.config] env=<NODE_ENV> renderDetected=<bool> hfConfigured=<bool> geminiConfigured=<bool>
```

If running on Render (`RENDER` env present) with `NODE_ENV !== "production"`, emits an explicit warning to set `NODE_ENV=production`.

### Transient PostgreSQL / Neon Recovery (`packages/database/src/index.ts`)

- `isTransientDatabaseError(error)` recognizes:
  - `PrismaClientInitializationError`
  - Prisma codes: `P1001`, `P1002`, `P1008`, `P1017`, `P2024`
  - PostgreSQL / network codes: `57P01`, `E57P01`, `57P02`, `57P03`, `ECONNRESET`, `ETIMEDOUT`, `EPIPE`
  - Messages matching administrator termination, unexpected connection close, reset, or unreachable database server.
- `withTransientDbRetry(operation, options)` waits briefly (default `250ms`), calls `prisma.$connect()`, and performs **exactly one retry** for transient errors. It immediately rethrows non-transient errors (e.g., `P2002`). It is used **strictly on read-only operations** (`checkDatabaseConnection`, user lookups, `jobs.findById`) — never on non-idempotent writes.
- `errorHandler` (`apps/api/src/middleware/errorHandler.ts`) maps transient database errors to safe HTTP `503 SERVICE_UNAVAILABLE` without leaking SQL statements, hostnames, or stack traces.

---

## 7. Gmail Draft & Send Approval Workflow

- **Manual approval boundary**: Clicking **Send Email** never sends immediately — it validates the form, generates an idempotency key, and opens `EmailApprovalDialog` showing sender, recipient, subject, and body for explicit confirmation.
- **CC/BCC & idempotency**: Comma-separated valid CC/BCC addresses and `idempotencyKey` are forwarded to the Gmail send endpoint to prevent accidental duplicate sends.
- **Draft preservation across Gmail OAuth**: Clicking **Connect Gmail** saves the active composer draft into `sessionStorage` (`applyflow_composer_draft`) and restores it on return; successful send removes it.
- **No auto-send on wake-up or retry**: Failed sends return state to `editing` with a clear error banner and require manual retry.
