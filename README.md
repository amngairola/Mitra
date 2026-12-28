# Mitraa

**Mitraa** is an AI-powered job application, referral outreach, and developer portfolio SaaS platform built for software engineers and technical job seekers. It unifies career profile management, job tracking, referral contacts, intelligent outreach generation, Gmail draft/send workflows, and a customizable public portfolio builder inside a single TypeScript monorepo.

---

## Key Features

- **Career Profile & Resume Management:** Upload PDF resumes (parsed with section separation for Projects vs. Work Experience and hyperlink extraction), manage structured skills, projects, experience, education, profile media, and categorized professional links.
- **Intelligent AI Email & Outreach Engine:** Generates personalized cold emails, job applications, founder notes, recruiter outreach, referral requests, follow-ups, general professional emails, and LinkedIn notes using **Qwen3-14B** via Hugging Face Inference Providers as primary, with **Gemini** strictly as fallback and for non-email AI tasks. Supports 5 writing tones, 6 draft refinement actions, factuality checks, and 3 alternatives per generation.
- **Job Application Tracker & Company Contact Discovery:** Track roles across statuses (`Not Applied`, `Ready to Apply`, `Applied`, `Interview`, `Offer`, `Rejected`, `Withdrawn`, `Archived`), keep application status separate from email delivery status (`NOT_SENT` / `DRAFT` / `SENT`), import jobs from text/URL/screenshot OCR, and discover published public company contacts without fabricating emails.
- **Referral Contact Management:** Store referral contacts, prevent duplicates (email, LinkedIn URL, or company + name), and draft personalized LinkedIn/email requests.
- **Gmail OAuth Integration:** Separate explicit Gmail OAuth flow (encrypted token storage, automatic refresh, idempotent sending, CC/BCC, and mandatory user approval modal before any email is sent).
- **Public Portfolio Builder:** Auto-populates from the user's Career Profile, preserves manual overrides on explicit sync, enforces strict opt-in privacy (email, phone, and resume links never auto-expose), and provides **8 distinct full-page templates**, **4 themes**, **6 accent colors**, **3 fonts**, live Desktop/Tablet/Mobile preview, SEO/JSON-LD metadata, and unique `/u/[slug]` URLs with old-slug redirects.
- **Recruiter Demo & Guest Mode:** Isolated `/guest` preview flow with Gmail sending blocked (`403 DEMO_RESTRICTED`).
- **Cold-Start Server Wake-Up Experience:** Lightweight `/api/health` endpoint paired with a single-flight frontend wake-up monitor for Render Free cold starts.

---

## Screenshots

> Add real product screenshots under `docs/screenshots/` when ready (placeholders omitted intentionally to avoid fabricated visuals).

- `Dashboard & Job Tracker` — *pending capture*
- `AI Email Composer (Qwen3-14B)` — *pending capture*
- `Public Portfolio Builder & Live Preview` — *pending capture*
- `Public Portfolio Templates (/u/[slug])` — *pending capture*

---

## Architecture

Mitraa is an **npm workspaces monorepo** using a **Next.js App Router frontend** communicating with an **Express 5 API** through a same-origin **BFF proxy (`/backend/*`)**:

- **Authentication:** NextAuth.js v5 handles Google identity (`openid email profile` only). Express issues short-lived JWT access tokens (kept in memory) and rotates HttpOnly refresh cookies backed by PostgreSQL (`RefreshToken`).
- **AI Orchestration:** Centralized under `apps/api/src/modules/ai/` and `apps/api/src/modules/outreach/` using LangGraph.js:
  - **Qwen3-14B (`Qwen/Qwen3-14B`)** via OpenAI-compatible Hugging Face Inference Providers → primary exclusively for email & outreach writing/editing.
  - **Gemini (`gemini-2.5-flash`)** via `@langchain/google-genai` → email fallback only + primary for non-email AI facades.
- **Gmail Integration:** Separate OAuth client flow at `/api/gmail/callback` with AES-256-GCM encrypted tokens in PostgreSQL.
- **Public Portfolios:** `PublicProfile` stores visibility preferences, customization, overrides, and a Career Profile snapshot; `buildPublicPortfolioDTO()` serializes a zero-ID public allowlist for both `/api/public-profile/preview` and `/u/[slug]`.
- **File Storage:** Local disk resume storage with safe user-scoped replacement cleanup (previous resume deleted on upload, retryable failure queue).

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend (`apps/web`)** | Next.js 16 (App Router, Turbopack), TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query, React Hook Form, Zod, Sonner |
| **Backend (`apps/api`)** | Node.js (>= 20), Express 5, TypeScript, Zod, Helmet, CORS, Multer, Cheerio, `pdf-parse`, Tesseract.js, `openai`, `@langchain/langgraph`, `@langchain/google-genai`, `google-auth-library` |
| **Database (`packages/database`)** | PostgreSQL, Prisma ORM 6 |
| **Shared (`packages/shared`)** | Shared Zod validation schemas & TypeScript contracts |
| **Testing** | Vitest, Supertest, PostgreSQL integration tests |
| **Deployment** | Vercel (`apps/web`), Render (`apps/api`), Neon PostgreSQL |

---

## Project Structure

```text
applyflow/
├── apps/
│   ├── web/
│   │   ├── src/
│   │   │   ├── app/                # App Router pages, /u/[slug], /guest, /backend/[...path] BFF
│   │   │   ├── components/         # shadcn/ui, layout, features, portfolio templates
│   │   │   ├── hooks/              # TanStack Query hooks
│   │   │   ├── lib/                # API client, cookie proxy, outreach & portfolio helpers
│   │   │   ├── providers/          # Auth & QueryClient providers
│   │   │   └── services/           # Typed API clients
│   │   └── tests/                  # Frontend Vitest suites
│   └── api/
│       ├── src/
│       │   ├── config/             # Env validation & CORS config
│       │   ├── middleware/         # Auth, rate limit, validation, error handling
│       │   ├── modules/            # auth, profile, publicProfile, jobs, referrals, contacts, demo, gmail, ai, outreach, health
│       │   ├── repositories/       # Repository contracts & Prisma implementations
│       │   ├── routes/             # Central /api router
│       │   └── utils/              # Crypto, PDF parser, OCR, extractors, URL safety
│       └── tests/                  # API unit, fallback, security & real PG integration tests
├── packages/
│   ├── database/                   # Prisma schema & migrations
│   └── shared/                     # Shared Zod schemas & DTO types
└── docs/
    └── PUBLIC_PORTFOLIO_FUNCTIONALITY.md
```

---

## Local Development Setup

### Prerequisites

- **Node.js** `>= 20.0.0`
- **npm** `>= 10.0.0`
- **PostgreSQL** `>= 15` running locally (or a Neon connection string)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy each `.env.example` template (never commit real `.env` files):

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
cp packages/database/.env.example packages/database/.env
```

On Windows PowerShell:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
Copy-Item packages/database/.env.example packages/database/.env
```

### 3. Build Shared Packages, Validate Schema & Migrate Database

```bash
npm run build:shared
npm run db:generate
npm run db:validate
npm run build:database
cd packages/database && npx prisma migrate deploy && cd ../..
```

*(For local integration tests, also configure `TEST_DATABASE_URL` pointing to a dedicated test database such as `applyflow_test`.)*

### 4. Start Development Servers

```bash
# Terminal 1 — Express API (http://localhost:4000)
npm run dev:api

# Terminal 2 — Next.js Frontend (http://localhost:3000)
npm run dev:web
```

Verify the API health endpoint:

```bash
curl http://localhost:4000/api/health
```

### 5. Typecheck, Test & Production Build

```bash
npm run typecheck
npm test --workspace=@applyflow/api
cd apps/web && npx vitest run && cd ../..
npm run build
```

---

## Environment Variables

All keys below are sourced directly from each workspace's `.env.example` file. **Never commit secrets or prefix server-only secrets with `NEXT_PUBLIC_`.**

### Backend (`apps/api/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`development`, `test`, `production`) |
| `PORT` | `4000` | Express server port |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed frontend origin(s), comma-separated |
| `DATABASE_URL` | — | PostgreSQL connection string |
| `TEST_DATABASE_URL` | — | Optional test database URL for integration tests |
| `JWT_ACCESS_SECRET` | dev random | Strong 32+ char secret (required distinct in production) |
| `JWT_REFRESH_SECRET` | dev random | Strong 32+ char secret (required distinct in production) |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Access JWT lifetime |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | Refresh JWT lifetime |
| `REFRESH_COOKIE_NAME` | `applyflow_refresh_token` | HttpOnly refresh cookie name |
| `COOKIE_SAME_SITE` | `lax` | `strict`, `lax`, or `none` (`none` requires HTTPS) |
| `GOOGLE_CLIENT_ID` | — | Must match `AUTH_GOOGLE_ID` in `apps/web/.env.local` |
| `GOOGLE_CLIENT_SECRET` | — | Google OAuth secret for Gmail connection |
| `GMAIL_OAUTH_REDIRECT_URI` | `http://localhost:4000/api/gmail/callback` | Exact Gmail OAuth callback (distinct from NextAuth callback) |
| `GMAIL_TOKEN_ENCRYPTION_KEY` | — | 32-byte encryption key for stored Gmail tokens |
| `FRONTEND_URL` | `http://localhost:3000` | Frontend origin used for OAuth redirects |
| `UPLOAD_DIR` | `./uploads/resumes` | Resume upload directory |
| `MAX_RESUME_SIZE_MB` | `5` | Maximum uploaded PDF size |
| `GEMINI_API_KEY` | `""` | Gemini key (non-email AI tasks + email fallback) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model identifier |
| `HF_TOKEN` | `""` | Hugging Face API token for Qwen3-14B email generation |
| `HF_BASE_URL` | `https://router.huggingface.co/v1` | Hugging Face OpenAI-compatible router URL |
| `HF_MODEL` | `Qwen/Qwen3-14B` | Primary email-writing model ID |
| `HF_EMAIL_TEMPERATURE` | `0.7` | Sampling temperature for email generation |
| `HF_EMAIL_MAX_TOKENS` | `900` | Completion token cap for email generation |

### Frontend (`apps/web/.env.local`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | — | NextAuth v5 secret (server-only, distinct from JWT secrets) |
| `AUTH_URL` | `http://localhost:3000` | NextAuth base URL |
| `AUTH_GOOGLE_ID` | — | Google Sign-In client ID (must match `GOOGLE_CLIENT_ID`) |
| `AUTH_GOOGLE_SECRET` | — | Google Sign-In client secret |
| `BACKEND_API_URL` | `http://localhost:4000` | Server-only API URL for `/backend/*` BFF & SSR routes |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Public fallback API base URL |
| `NEXT_PUBLIC_PRIVACY_CONTACT_EMAIL` | `""` | Optional public privacy contact email |
| `NEXT_PUBLIC_APP_URL` | `""` | Optional canonical site origin for portfolio SEO / OG URLs |

### Database CLI (`packages/database/.env`)

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URL used by Prisma CLI migrations and Studio |

---

## Documentation

- [Public Portfolio Builder Functionality](docs/PUBLIC_PORTFOLIO_FUNCTIONALITY.md) — Architecture, auto-population, snapshot/override sync, privacy rules, all 8 templates, APIs, SEO, and testing.

---

## Deployment

- **Frontend (Vercel):** Set Root Directory to `apps/web`. Build command runs `npm run build:shared --prefix ../.. && next build` so `@applyflow/shared` is built automatically. Configure `BACKEND_API_URL` to your Render API URL, `NEXT_PUBLIC_APP_URL` to your Vercel domain, and register `https://YOUR-VERCEL-DOMAIN/api/auth/callback/google` in Google Cloud Console.
- **Backend (Render):** Build `@applyflow/shared`, `@applyflow/database` (including `prisma generate`), and `@applyflow/api`. Set `GMAIL_OAUTH_REDIRECT_URI` to `https://YOUR-RENDER-DOMAIN/api/gmail/callback` and register the exact URI in Google Cloud Console. Run `prisma migrate deploy` before serving updated builds.
- **Database (Neon PostgreSQL):** Provide Neon's pooled/direct `DATABASE_URL` in Render and Prisma migration environments.

---

## Security & Privacy

- All private API routes require verified JWT access tokens and scope queries strictly to `req.authUser.id`.
- Refresh tokens are hashed in PostgreSQL, rotated atomically with reuse detection, and stored exclusively in HttpOnly cookies.
- Gmail OAuth tokens are encrypted at rest; Gmail sending requires an explicit user approval dialog and idempotency key.
- Google Sign-In requests only `openid email profile`; Gmail scopes are requested separately only when connecting Gmail.
- Public portfolio APIs serialize an explicit allowlist (`PublicPortfolioDTO`) containing zero internal IDs, private emails, resume text, jobs, referrals, or Gmail data.
- Secrets (`HF_TOKEN`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`) remain strictly server-side and are redacted from logs and API errors.

---

## Current Limitations

- **Live Qwen3-14B inference** requires supplying your own `HF_TOKEN` locally and on Render; without it, email generation automatically falls back to Gemini (when `GEMINI_API_KEY` is configured).
- **Subscription billing** is not yet implemented; `Pro` and `Business` portfolio templates are gated server-side by `User.planTier` and can be previewed freely, while `Basic` and `Profile Card` are available on the `Free` tier.
- **Google OAuth consent screen verification** must be completed in Google Cloud Console for public access beyond approved test users.
- **Resume file storage** defaults to local disk; ephemeral container hosts should be paired with persistent object storage if long-term PDF retention is required.

---

## Contributing

1. Fork or branch off `main`.
2. Keep frontend/backend changes aligned with shared Zod schemas in `packages/shared`.
3. Never commit `.env` files, credentials, or generated build artifacts.
4. Run `npm run typecheck`, relevant Vitest suites, and `npm run build` before opening a pull request.
