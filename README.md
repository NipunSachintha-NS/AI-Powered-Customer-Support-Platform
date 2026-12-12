# ResolveAI – AI-Powered Customer Support Platform

ResolveAI is a multi-tenant customer support platform. Companies manage support tickets and teams, and an AI assistant answers common questions using the company's own documentation (RAG).

> **Status:** Phase 1 (foundation and authentication) is complete. Tickets, the knowledge base and AI features are in progress. See the [roadmap](#roadmap).

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui |
| Backend | NestJS 12 (ESM), TypeScript, Zod validation |
| Database | PostgreSQL 17 + pgvector, Prisma 7 ORM |
| Cache / queues | Redis (BullMQ planned) |
| Auth | JWT access tokens + rotating refresh tokens, Argon2id |
| AI | OpenAI API (embeddings + chat), planned |
| Testing | Vitest + Supertest (e2e against a real Postgres test database) |
| Infrastructure | Docker Compose |

## Architecture

```
resolve-ai/
├── frontend/                 Next.js app
│   └── src/
│       ├── app/              Routes: (auth)/login, (auth)/register, (dashboard)/dashboard
│       ├── components/       UI (shadcn/ui), auth forms, providers
│       ├── lib/              API client, validation schemas
│       └── types/
├── backend/                  NestJS API
│   ├── prisma/               Schema and migrations
│   ├── src/
│   │   ├── auth/             Register, login, refresh, logout, guards
│   │   ├── users/            User management (organization-scoped)
│   │   ├── rate-limit/       Global and auth-specific throttling
│   │   ├── prisma/           Shared PrismaService
│   │   ├── config/           Zod-validated environment
│   │   └── common/           Decorators, middleware
│   └── test/                 End-to-end tests
└── docker-compose.yml        PostgreSQL (pgvector) and Redis
```

### Multi-tenancy

Every company is an **organization**. Users belong to one organization, and every query is scoped by `organizationId`. A user from another organization is simply "not found" (404), so tenants can't detect each other's data.

### Roles

| Role | Can do |
| --- | --- |
| `ADMIN` | Everything in the organization, including managing admins and managers |
| `MANAGER` | Manage agents and customers, view all users |
| `AGENT` | Handle support tickets |
| `CUSTOMER` | Submit tickets and chat with the AI assistant |

## Authentication design

- **Access token:** a short-lived (15 min) HS256 JWT, returned in the response body. The frontend keeps it **in memory only**, never in `localStorage`.
- **Refresh token:** an opaque 256-bit random value in an **httpOnly, SameSite=Lax cookie** scoped to `/api/auth`. The database stores only its SHA-256 hash.
- **Rotation with reuse detection:** every refresh spends the token and issues a new one in the same "family". Replaying a spent token is treated as theft, and the whole family is revoked. A 15-second grace window lets two tabs refresh at the same time without signing the user out.
- **Global guard:** every route requires a valid token unless it is marked `@Public()`. The user is reloaded on every request, so a deactivated account or a role change takes effect immediately.
- **Timing-safe login:** unknown emails are checked against a dummy Argon2 hash, so response time doesn't reveal which emails are registered.
- **Hardening:** rate limiting (10/min on login and register), an origin check against login CSRF, `helmet` security headers, strict CORS, and validated environment variables (the app refuses to start without a strong JWT secret).

## Getting started

### Prerequisites

- Node.js 22.22+ (or 24 LTS)
- **npm 11** (`npm install -g npm@11`). npm 10 has a dependency-resolution bug that breaks `npm install` in the backend.
- Docker Desktop

### 1. Start PostgreSQL and Redis

```bash
docker compose up -d
```

Postgres is exposed on host port **5433**, so it doesn't clash with a local Postgres on 5432.

### 2. Backend (http://localhost:4000/api)

```bash
cd backend
cp .env.example .env
# Set JWT_ACCESS_SECRET in .env, e.g. the output of: openssl rand -base64 32
npm install            # also generates the Prisma client
npm run db:deploy      # apply database migrations
npm run start:dev
```

### 3. Frontend (http://localhost:3000)

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000, create a workspace, and you're signed in as its admin.

## API overview

| Method | Endpoint | Access |
| --- | --- | --- |
| `GET` | `/api/health` | Public |
| `POST` | `/api/auth/register` | Public: creates an organization and its admin |
| `POST` | `/api/auth/login` | Public |
| `POST` | `/api/auth/refresh` | Refresh cookie |
| `POST` | `/api/auth/logout` | Refresh cookie |
| `GET` | `/api/auth/me` | Signed in |
| `GET` | `/api/users` | Admin, manager (cursor pagination, search, filters) |
| `POST` | `/api/users` | Admin (any role), manager (agents and customers) |
| `GET` | `/api/users/:id` | Admin and manager: any user; others: only themselves |
| `PATCH` | `/api/users/:id` | Admin, manager |
| `PATCH` | `/api/users/me` | Signed in |
| `POST` | `/api/users/me/password` | Signed in (signs out every session) |

## Testing

```bash
cd backend
npm test              # unit tests
npm run test:e2e      # end-to-end tests against an isolated resolveai_test database
npm run lint
```

The e2e suite creates and migrates a separate `resolveai_test` database, and truncates it before each test. It refuses to run against any database whose name doesn't end in `_test`.

## Roadmap

- [x] **Phase 1: Foundation.** Docker, Prisma schema, JWT auth with refresh rotation, RBAC, users module, login and register UI.
- [ ] **Phase 2: Tickets and teams.** Ticket lifecycle, assignment, comments, teams and departments.
- [ ] **Phase 3: Knowledge base and AI.** Document upload, embeddings in pgvector, RAG chatbot, ticket classification and priority detection, reply suggestions.
- [ ] **Phase 4: Real-time and insights.** WebSocket notifications, analytics dashboard, audit logs, BullMQ background jobs.
