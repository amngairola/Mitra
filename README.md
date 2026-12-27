# ApplyFlow

ApplyFlow is an AI-powered job application and referral management platform.

This repository is currently at **Phase 1 (Project Initialization & Architecture)**. No authentication, dashboard pages, AI features, Gmail/Cloudinary integrations, or domain database models have been added yet.

## Tech Stack

- **Frontend (`apps/web`)**: Next.js (App Router), TypeScript, Tailwind CSS v4, shadcn/ui, TanStack Query, React Hook Form, Zod
- **Backend (`apps/api`)**: Node.js, Express 5, TypeScript, CORS, dotenv, Zod
- **Database (`packages/database`)**: PostgreSQL, Prisma ORM 6
- **Shared (`packages/shared`)**: Shared TypeScript types and Zod schemas
- **Package manager**: npm workspaces

## Folder Structure

```text
applyflow/
  apps/
    web/
      src/
        app/              # Next.js App Router pages, layout, global CSS
        components/       # Reusable UI (shadcn/ui) and layout components
        hooks/            # TanStack Query hooks
        lib/              # API client, public env validation, utilities
        providers/        # Client providers (QueryClientProvider)
        services/         # Typed API service functions
        types/            # Frontend type exports
    api/
      src/
        config/           # Environment variable validation & CORS config
        middleware/       # Error handler, 404 handler, Zod request validator
        modules/          # Feature modules (health check in Phase 1)
        routes/           # Central /api router mounting feature modules
        utils/            # AppError class & Zod validation helpers
        app.ts            # Express app factory
        server.ts         # HTTP server startup & graceful shutdown
  packages/
    shared/
      src/
        schemas/          # Shared Zod schemas (e.g. health response contract)
        types/            # Shared TypeScript API types
    database/
      prisma/
        schema.prisma     # PostgreSQL datasource & Prisma generator
      src/
        index.ts          # PrismaClient singleton & connection check helper
  package.json            # npm workspace configuration & root scripts
  tsconfig.base.json      # Shared strict TypeScript compiler options
  .gitignore
  README.md
```

## Prerequisites

- **Node.js** >= 20
- **npm** >= 10
- **PostgreSQL** running locally or remotely (e.g. PostgreSQL 15+)

## Local Setup

### 1. Install dependencies

From the `applyflow/` root:

```bash
npm install
```

### 2. Configure environment variables

Copy each `.env.example` file to `.env` (never commit `.env` files):

```bash
# Backend API
cp apps/api/.env.example apps/api/.env

# Frontend (public variables only)
cp apps/web/.env.example apps/web/.env.local

# Database CLI (Prisma reads .env in packages/database/)
cp packages/database/.env.example packages/database/.env
```

On Windows PowerShell:

```powershell
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env.local
Copy-Item packages/database/.env.example packages/database/.env
```

Update `DATABASE_URL` in both `apps/api/.env` and `packages/database/.env` with your PostgreSQL connection string.

### 3. Build shared packages and generate Prisma client

```bash
npm run db:generate
npm run build:shared
npm run build:database
```

*(Note: `npm run build` builds all packages and apps in dependency order.)*

### 4. Validate Prisma schema and push when PostgreSQL is ready

```bash
npm run db:validate
npm run db:push
```

### 5. Run development servers

Run in separate terminals from `applyflow/`:

```bash
# Backend API (http://localhost:4000)
npm run dev:api

# Frontend Web (http://localhost:3000)
npm run dev:web
```

Verify the backend health endpoint:

```bash
curl http://localhost:4000/api/health
```

## Root Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev:web` | Start Next.js dev server on port 3000 |
| `npm run dev:api` | Start Express API with `tsx watch` on port 4000 |
| `npm run build` | Build shared, database, API, and web workspaces |
| `npm run typecheck` | Run TypeScript typechecking across all workspaces |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:validate` | Validate `prisma/schema.prisma` |
| `npm run db:push` | Push Prisma schema to PostgreSQL |
| `npm run db:migrate` | Create and apply a Prisma migration in dev |
| `npm run db:studio` | Open Prisma Studio |

## Environment Variables

### Backend (`apps/api/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`development`, `test`, `production`) |
| `PORT` | `4000` | Port for the Express HTTP server |
| `CORS_ORIGIN` | `http://localhost:3000` | Allowed frontend origin(s), comma-separated |
| `DATABASE_URL` | — | PostgreSQL connection URL |

### Database (`packages/database/.env`)

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_URL` | — | PostgreSQL connection URL for Prisma CLI commands |

### Frontend (`apps/web/.env.local`)

| Variable | Default | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:4000` | Public base URL of the Express API |

## Architecture Notes

- **Workspace dependencies**: `apps/api` consumes `@applyflow/shared` and `@applyflow/database`; `apps/web` consumes only `@applyflow/shared` so backend/database code is never bundled into the browser.
- **Error handling**: Express 5 forwards rejected promises from `async` handlers automatically to `apps/api/src/middleware/errorHandler.ts`.
- **No secrets in client code**: Only `NEXT_PUBLIC_API_URL` is read in `apps/web/src/lib/env.ts`.
# Mitra
