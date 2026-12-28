# Public Portfolio Builder — Functional & Technical Documentation

This document describes the **implemented** Public Portfolio Builder in Mitraa—how Career Profile data flows automatically into a shareable developer portfolio, how privacy and plan-tier rules are enforced, how synchronization preserves manual overrides, and how all eight templates and four themes work internally.

---

## 1. Feature Overview

The Public Portfolio Builder turns a user's existing Mitraa Career Profile into a customizable, read-only public website hosted at `/u/[slug]`.

- **Auto-populated on first open** from existing database records (`User`, `UserProfile`, `Skill`, `Education`, `Experience`, `Project`, `ProfessionalLink`, and `ProfileMedia`).
- **Strictly opt-in for sensitive items:** private account email (`User.email`), public phone numbers, and Resume PDF links are never automatically exposed.
- **Explicit Career Profile synchronization** refreshes imported metadata and cleans up deleted source IDs without overwriting fields the user manually edited.
- **Eight distinct full-page templates** across `Free`, `Pro`, and `Business` tiers, enforced server-side.
- **Live customization** for **4 themes**, **6 accent colors**, and **3 typography styles**, plus desktop/tablet/mobile preview modes.
- **SEO-ready public rendering** with dynamic metadata, Open Graph/Twitter cards, canonical URLs, `robots` indexing toggle, and JSON-LD `Person` schema.

---

## 2. Overall Architecture

```text
Career Profile (PostgreSQL / Prisma)
  User · UserProfile · Skill · Education · Experience · Project · ProfessionalLink · ProfileMedia
          │
          ▼
PublicProfileService (apps/api/src/modules/publicProfile/publicProfile.service.ts)
  ├── buildSuggestedDraft()     → first-time builder auto-population (GET /api/public-profile/me)
  ├── buildCareerSnapshot()     → normalized baseline stored in PublicProfile.careerSnapshot
  ├── syncFromCareerProfile()   → explicit refresh preserving overriddenFields (POST /api/public-profile/sync)
  ├── computeCompleteness()     → score + missing profile items guidance
  └── buildPublicPortfolioDTO() → safe, zero-ID projection shared by Preview & Public API
          │
          ├── Private Owner API (requireAuth + userId scope)
          │     GET  /api/public-profile/me
          │     PUT  /api/public-profile/me
          │     POST /api/public-profile/sync
          │     GET  /api/public-profile/preview
          │     POST /api/public-profile/publish
          │     POST /api/public-profile/unpublish
          │
          └── Public Rate-Limited API (no auth)
                GET  /api/public-profile/check-slug/:slug  (60 req/min/IP)
                GET  /api/public-profile/:slug             (120 req/min/IP, published only)
          │
          ▼
Frontend (apps/web)
  ├── Builder UI:     src/components/features/profile/public-portfolio-card.tsx
  ├── Full Preview:   src/app/(app)/profile/preview/page.tsx
  ├── Public Route:   src/app/u/[slug]/page.tsx (SSR + metadata + JSON-LD)
  ├── View Shell:     src/components/portfolio/public-portfolio-view.tsx
  ├── 8 Templates:    src/components/portfolio/portfolio-templates.tsx
  └── Style Tokens:   src/components/portfolio/portfolio-theme.ts
```

---

## 3. User Journey (Builder to Published URL)

1. User opens **Career Profile → Public Portfolio Builder**.
2. `usePublicProfileSettings()` calls `GET /api/public-profile/me`.
3. If no `PublicProfile` row exists yet, the backend returns `suggestedDraft`, `suggestedSlug`, and `completeness` derived automatically from the authenticated user's Career Profile.
4. User clicks **Build Portfolio** (or **Customize Portfolio** if already saved).
5. The editor opens with an auto-populated **Live Draft Preview** (Desktop / Mobile switcher).
6. User selects a **template**, **theme**, **accent color**, and **typography**; edits public-facing overrides (`displayName`, `headline`, `about`, `locationOverride`, `availabilityOverride`, `profileImage`, opt-in `contactEmail` / `publicPhone`), **certifications**, **achievements**, **section visibility toggles**, **featured/hidden projects**, and **visible links**.
7. User clicks **Save Changes** (`PUT /api/public-profile/me`). Unsaved changes trigger both an inline badge and a browser `beforeunload` warning.
8. User clicks **Full Preview** (`/profile/preview`) to inspect **Owner** vs. **Public** views across Desktop, Tablet, and Mobile viewports.
9. User clicks **Publish Portfolio** (`POST /api/public-profile/publish`), making `/u/[slug]` live and shareable via Copy Link, LinkedIn, or WhatsApp.

---

## 4. Automatic Career Profile Fetching

- **Handler:** `PublicProfileService.getMySettings(userId)` in [publicProfile.service.ts](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/api/src/modules/publicProfile/publicProfile.service.ts).
- **Source models:** `User` (`name`, `planTier` — **never** `email`, `passwordHash`, or `googleId`), `UserProfile`, `Skill`, `Education`, `Experience`, `Project`, `ProfessionalLink`, `ProfileMedia`.
- **Excluded private models:** `Resume` (`fileUrl`, `extractedText`), `RefreshToken`, `Job`, `ReferralContact`, `DiscoveredContact`, `GmailConnection`, `GmailMessageLog`.
- **Derived defaults in `buildSuggestedDraft()`:**
  - `displayName`: `User.name`
  - `headline`: first 2 `UserProfile.preferredRoles` joined by `|`, falling back to latest `Experience.designation`, or `"Software Engineer"` if projects exist.
  - `about`: `UserProfile.summary`.
  - `locationOverride`: `UserProfile.location`.
  - `availabilityOverride`: `UserProfile.availability` (`showAvailability` enabled only if non-empty).
  - `featuredProjectIds`: up to 2 projects prioritizing entries with live/GitHub URLs.
  - `visibleLinkIds`: active non-resume, non-video HTTP/HTTPS links only.
  - Safe sections enabled automatically when source data exists (`about`, `location`, `skills`, `education`, `experience`, `projects`, `projectLinks`, `professionalLinks`, `introVideo`, `walkthroughVideos`).
  - **Sensitive fields forced `false`:** `contactEmail`, `contactPhone`, `resumeLink`, `profileImage`.

---

## 5. Database Models & Relationships

Defined in [schema.prisma](file:///c:/Users/AMAN/Desktop/jober/applyflow/packages/database/prisma/schema.prisma) and extended non-destructively via migration `20261228140000_phase9_portfolio_builder_sync`.

| Model | Role | Key Fields / Indexes |
| --- | --- | --- |
| `PublicProfile` | Stores per-user public settings, overrides, snapshot, and publish state (`1:1` with `User`). | `userId @unique`, `slug @unique`, `isPublished`, `allowIndexing`, `templateId`, `theme`, `accentColor`, `fontFamily`, `displayName`, `headline`, `about`, `locationOverride`, `availabilityOverride`, `profileImage`, `contactEmail`, `showContactEmail`, `publicPhone`, `showPhone`, `showAvailability`, `visibleSections (Json)`, `featuredProjectIds[]`, `hiddenProjectIds[]`, `visibleLinkIds[]`, `certifications (Json)`, `achievements (Json)`, `careerSnapshot (Json)`, `overriddenFields[]`, `lastSyncedAt`. Indexed on `slug`. |
| `PublicProfileSlugRedirect` | Preserves old URLs when a user renames their published slug. | `oldSlug @unique`, `publicProfileId`, `onDelete: Cascade`. Indexed on `publicProfileId`. |
| Career models (`UserProfile`, `Skill`, `Education`, `Experience`, `Project`, `ProfessionalLink`, `ProfileMedia`) | Source of truth for imported profile data. | Scoped strictly by `userId` with `onDelete: Cascade`. |

---

## 6. Data Mapping, Deduplication & Normalization

Implemented in `buildPublicPortfolioDTO()` and `buildCareerSnapshot()`:
- **URL safety:** `getSafeHttpUrl()` accepts only `http:` and `https:` URLs; blocks `javascript:` and malformed strings.
- **Deduplication:**
  - Skills deduplicated case-insensitively.
  - Projects deduplicated by normalized `name`.
  - Experience deduplicated by normalized `company::designation`.
  - Education deduplicated by normalized `institution::degree`.
  - Links deduplicated by normalized lowercase URL; videos deduplicated by URL.
- **Skill grouping:** `groupSkillsByCategory()` in [portfolio-utils.ts](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/web/src/lib/portfolio-utils.ts) organizes skills into `Languages`, `Frontend`, `Backend`, `Databases`, `AI & GenAI`, `Tools & DevOps`, and `Other`.
- **Video embedding:** `resolveVideoEmbed()` safely converts YouTube (`youtube-nocookie.com`), Vimeo, Loom, and direct/Cloudinary video URLs; unknown hosts fall back to external links.

---

## 7. Public vs. Private Field Handling

`PublicPortfolioDTO` ([publicProfile.schema.ts](file:///c:/Users/AMAN/Desktop/jober/applyflow/packages/shared/src/schemas/publicProfile.schema.ts)) acts as an explicit allowlist serializer:
- Emits **zero** database IDs (`id`, `userId`), **zero** `User.email`, **zero** auth tokens, **zero** resume PDF URLs/extracted text, and **zero** job/referral/Gmail records.
- `contactEmail` is emitted only when `showContactEmail && visibleSections.contactEmail && settings.contactEmail`.
- `contactPhone` is emitted only when `showPhone && visibleSections.contactPhone && settings.publicPhone`.
- `resumeLink` is emitted only when `visibleSections.resumeLink` is enabled AND a `RESUME` link ID is explicitly included in `visibleLinkIds`.
- Direct API saves (`PUT /api/public-profile/me`) without `visibleSections` default to `DEFAULT_PUBLIC_VISIBLE_SECTIONS` (only `name: true` and `headline: true`).

---

## 8. Career Profile Synchronization Strategy

- **Model:** Hybrid **snapshot + explicit overrides** (`careerSnapshot` + `overriddenFields`).
- **Endpoint:** `POST /api/public-profile/sync` (authenticated, user-scoped).
- **Behavior when no `PublicProfile` exists yet:** Creates an unpublished private draft (`isPublished: false`) from `buildSuggestedDraft()` and persists `careerSnapshot` + `lastSyncedAt`.
- **Behavior when `PublicProfile` already exists:**
  - Captures a fresh `careerSnapshot` from PostgreSQL.
  - Computes a diff (`addedProjects`, `addedSkills`, `addedExperience`, `addedEducation`, `addedLinks`, `removedProjectIds`, `removedLinkIds`, `preservedOverrides`).
  - Prunes deleted source IDs from `hiddenProjectIds`, `featuredProjectIds`, and `visibleLinkIds`.
  - Updates non-overridden fields (`headline`, `about`) only when they are **not** listed in `overriddenFields`.
  - **Never** changes `contactEmail`, `publicPhone`, `profileImage`, `certifications`, `achievements`, `isPublished`, or `visibleSections`.
- Opening the editor **never** silently overwrites saved portfolio edits.

---

## 9. Manual Edits & Overrides

When saving via `PUT /api/public-profile/me`, `PublicProfileService.upsertMySettings()` records any user-provided non-empty custom value among `displayName`, `headline`, `about`, `locationOverride`, `availabilityOverride`, `profileImage`, `contactEmail`, and `publicPhone` into `overriddenFields`. Those fields stay protected during future sync operations.

---

## 10. All Eight Portfolio Templates

All eight templates live in [portfolio-templates.tsx](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/web/src/components/portfolio/portfolio-templates.tsx), accept identical `FullTemplateProps`, contain zero hardcoded personal data, and render genuinely distinct full-page structures:

| Template | Tier | Layout & Visual Identity |
| --- | --- | --- |
| **Basic** | Free | Minimal single-column portfolio with centered identity, concise link stack, and clean vertical sections. |
| **Profile Card** | Free | Framed digital business card with gradient banner, 4 stat columns (`Projects`, `Skills`, `Roles`, `Degrees`), and accessible tabbed views (`Overview`, `Work & Roles`, `Stack & Edu`). |
| **Product Cards** | Pro | Project-first SaaS showcase opening directly into large 2-column visual project cards with initial watermarks, featured badges, stack chips, and prominent Live/Source CTAs. |
| **Leaderboard** | Pro | Achievement- and milestone-focused executive index (no gaming aesthetic) featuring a 4-KPI summary strip, numbered achievements table, and ranked project index. |
| **Carousel** | Pro | Keyboard-accessible (`ArrowLeft` / `ArrowRight`) interactive project spotlight with numbered slides, Prev/Next buttons, and slide dots, paired with full supporting sections below. |
| **Editorial** | Pro | Magazine monograph layout with serif display masthead, horizontal issue rule, pull-quote bio, numbered chapters (`Chapter 01`, `Chapter 02`), and italic metadata. |
| **Bento** | Business | Asymmetric 4-column responsive widget grid combining Identity, Availability, Snapshot Metrics, Project cards, and Links cluster. |
| **Boutique** | Business | High-craft studio layout with subtle dot-grid hero banner and alternating two-column split bands for featured case studies. |

---

## 11. Themes, Accent Colors & Typography

Managed in [portfolio-theme.ts](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/web/src/components/portfolio/portfolio-theme.ts) and persisted on `PublicProfile`:
- **4 Themes:** `navy` (Deep Navy), `obsidian`, `slate`, `paper` (Light). Public visitors also get a top-bar light/dark toggle.
- **6 Accent Colors:** `orange`, `sky`, `emerald`, `violet`, `rose`, `neutral` (applied to CTAs, section eyebrows, timeline dots, active tabs, and visual project washes).
- **3 Typography Options:** `sans` (Modern Sans), `serif` (Editorial Serif), `mono` (Technical Mono).

---

## 12. Template Switching & Live Preview

- **Inside the Builder (`PublicPortfolioCard`):** `buildDraftPortfolioDTO()` builds a real-time client preview matching backend visibility rules so every template, theme, accent, font, edit, cert, achievement, project order, and toggle updates instantaneously with Desktop / Mobile framing.
- **Dedicated Preview Page (`/profile/preview`):** Fetches `GET /api/public-profile/preview`, supports **Owner** vs. **Public** modes, **Desktop / Tablet / Mobile** viewports, and live query-initialized selectors for Template, Theme, Accent Color, and Typography.

---

## 13. Save & Update Operations

- Frontend validates slug format, availability, email syntax, and opt-in contact fields before calling `PUT /api/public-profile/me`.
- Backend validates body via `upsertPublicProfileSchema` (Zod), enforces slug uniqueness and redirect ownership (`409 CONFLICT`), drops any foreign project/link IDs silently, enforces plan-tier access (`403 TEMPLATE_UPGRADE_REQUIRED`), and persists atomically inside a Prisma transaction.
- React Query updates `queryKeys.publicProfile.me` immediately and invalidates `queryKeys.publicProfile.preview`.

---

## 14. Publishing & Unpublishing

- `POST /api/public-profile/publish` sets `isPublished = true`. If settings have not been saved yet, returns `400 NOT_CONFIGURED`.
- `POST /api/public-profile/unpublish` sets `isPublished = false`.
- While unpublished, `GET /api/public-profile/:slug` and `/u/[slug]` (as well as any old-slug redirects) return `404`.

---

## 15. Public URL & Slug Generation

- `slugifyBase()` generates a normalized lowercase URL-safe base slug from `User.name` (avoiding reserved routes in `RESERVED_PUBLIC_SLUGS`).
- `suggestUniqueSlug()` checks availability and appends `-2`, `-3`, … up to `-50` if needed.
- `publicSlugSchema` enforces 3–48 chars, lowercase alphanumeric + single hyphens, and reserved-word protection.
- Changing an existing slug records a `PublicProfileSlugRedirect` row so old published links issue a redirect via Next.js `redirect()`.

---

## 16. API Endpoints

| Method & Path | Auth | Rate Limit | Purpose |
| --- | --- | --- | --- |
| `GET /api/public-profile/me` | Required | — | Owner settings + `suggestedDraft` + `completeness` + `planTier`. |
| `PUT /api/public-profile/me` | Required | — | Save customization, visibility, overrides, certs, achievements, slug. |
| `POST /api/public-profile/sync` | Required | — | Explicit Career Profile sync preserving `overriddenFields`. |
| `GET /api/public-profile/preview` | Required | — | Owner preview returning `PublicPortfolioDTO` + `hiddenSections`. |
| `POST /api/public-profile/publish` | Required | — | Publish portfolio to `/u/[slug]`. |
| `POST /api/public-profile/unpublish` | Required | — | Unpublish portfolio (public returns 404). |
| `GET /api/public-profile/check-slug/:slug` | Optional | 60/min/IP | Check slug format & availability (allows owner's own slug). |
| `GET /api/public-profile/:slug` | None | 120/min/IP | Fetch published `PublicPortfolioDTO` or `{ redirectTo }`. |

---

## 17. Authentication & Authorization

- All owner endpoints pass through `requireAuth` (JWT access token verified in middleware) and derive `userId` strictly from `req.authUser.id`.
- Foreign project/link IDs submitted in `featuredProjectIds`, `hiddenProjectIds`, or `visibleLinkIds` are stripped against the owner's actual database records.
- Unauthenticated requests to owner endpoints return `401`.
- `GET /api/public-profile/:slug` sets `Cache-Control: no-store` so unpublish actions take effect immediately.

---

## 18. Free, Pro & Business Restrictions

- **Free:** `basic`, `profile-card`
- **Pro:** `product-cards`, `leaderboard`, `carousel`, `editorial`
- **Business:** `bento`, `boutique`
- Enforced identically on both frontend (`canUsePortfolioTemplate`) and backend (`PUT /api/public-profile/me` → `403 TEMPLATE_UPGRADE_REQUIRED`).
- Paid billing is **not** active; selecting a locked template shows a transparent informational dialog allowing users to preview all templates while keeping Free templates publishable.

---

## 19. SEO & Metadata

Handled in [page.tsx](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/web/src/app/u/[slug]/page.tsx) and `buildPortfolioMetadataModel()`:
- Dynamic `<title>` (`Name — Headline`) and truncated 160-char meta description.
- `robots` honors `allowIndexing` (`index, follow` vs. `noindex, nofollow`).
- Canonical URL generated when `NEXT_PUBLIC_APP_URL` or `AUTH_URL` is configured.
- Open Graph (`type: "profile"`) and Twitter card metadata.
- XSS-escaped JSON-LD `Person` schema using only public-approved DTO fields.
- Semantic HTML landmarks (`header`, `main`, `section`, `article`, `nav`, `footer`) and focus-visible keyboard rings.

---

## 20. Error Handling & Edge Cases

- Missing or empty Career Profile: shows completeness score, missing-item hints, and clean empty-canvas state inside templates.
- Broken avatar images: `onError` falls back cleanly to initials avatar.
- Unsafe URLs (`javascript:`, malformed): stripped on both backend and frontend via `getSafeHttpUrl` / `getSafeExternalUrl`.
- Duplicate slug or hijacking an active redirect: returns `409 CONFLICT`.
- Unreachable backend or missing slug on `/u/[slug]`: renders Next.js `notFound()`.
- Long project descriptions, large skill/project lists, missing dates: wrapped gracefully with responsive grids and `line-clamp` where appropriate.

---

## 21. Testing Coverage

- **API tests:** [public-profile.test.ts](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/api/tests/public-profile.test.ts) and `postgres.integration.test.ts` cover auth gating, opt-in privacy defaults, zero private-data leakage, foreign-ID exclusion, slug redirects, rate limiting, auto-populated `suggestedDraft`, explicit `POST /api/public-profile/sync` override preservation, opt-in phone gating, certifications/achievements, and server-side plan-tier enforcement (`403 TEMPLATE_UPGRADE_REQUIRED`).
- **Frontend tests:** [portfolio-builder.test.ts](file:///c:/Users/AMAN/Desktop/jober/applyflow/apps/web/tests/portfolio-builder.test.ts) covers all 8 templates, 4 themes, 6 accent colors, 3 font families, tier gating helper, skill grouping, video embed resolution, SEO metadata generation, and zero hardcoded personal data checks.

---

## 22. Environment Variables & Configuration

No new mandatory secrets are required for the Public Portfolio Builder.

| Variable | Workspace | Purpose |
| --- | --- | --- |
| `BACKEND_API_URL` | `apps/web` | Server-only Express API URL used by `/u/[slug]` SSR fetch. |
| `NEXT_PUBLIC_APP_URL` | `apps/web` | Optional canonical site origin for Open Graph, canonical links, and JSON-LD `url`. |
| `AUTH_URL` | `apps/web` | Fallback canonical origin if `NEXT_PUBLIC_APP_URL` is unset. |

---

## 23. Implementation Decisions & Current Limitations

- **Billing / Subscriptions:** Plan tiers (`FREE`, `PRO`, `BUSINESS`) are stored on `User.planTier` and enforced server-side, but automated checkout/billing is not implemented.
- **Image Hosting:** Profile pictures use user-provided HTTP/HTTPS URLs; direct avatar file upload to Cloudinary is not wired inside the Public Portfolio Builder.
- **Resume PDFs:** Resume links reference opted-in external/URL links from Professional Links; private uploaded PDF files remain private by default.
- **Certifications & Achievements:** Managed inside the Public Portfolio Builder (`PublicProfile.certifications` / `achievements`) because there are no separate normalized Career Profile tables for them yet.
- **Uncommitted Changes:** Keep schema migration `20261228140000_phase9_portfolio_builder_sync` deployed in production before shipping the updated API and web builds.
