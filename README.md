# ResolveAI – AI-Powered Customer Support Platform

ResolveAI is a multi-tenant customer support platform. Companies manage support tickets and teams, and an AI assistant answers common questions using the company's own documentation (RAG).

> **Status:** Phases 1 and 2 (authentication, users, tickets and teams) are complete. The knowledge base and AI features are next. See the [roadmap](#roadmap).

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
│       ├── app/              Routes: login, register, dashboard, tickets, teams, users
│       ├── components/       UI (shadcn/ui) and feature components (tickets, teams, users)
│       ├── lib/              API client, TanStack Query hooks, validation schemas
│       └── types/
├── backend/                  NestJS API
│   ├── prisma/               Schema and migrations
│   ├── src/
│   │   ├── auth/             Register, login, refresh, logout, guards
│   │   ├── users/            User management (organization-scoped)
│   │   ├── teams/            Teams and team membership
│   │   ├── tickets/          Tickets, status lifecycle, messages and internal notes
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
| `MANAGER` | Manage agents, customers and teams; assign tickets to anyone |
| `AGENT` | Work on any ticket in the organization; pick up unassigned tickets; write internal notes |
| `CUSTOMER` | Open tickets, reply to and close their own tickets (never sees internal notes) |

## Authentication design

- **Access token:** a short-lived (15 min) HS256 JWT, returned in the response body. The frontend keeps it **in memory only**, never in `localStorage`.
- **Refresh token:** an opaque 256-bit random value in an **httpOnly, SameSite=Lax cookie** scoped to `/api/auth`. The database stores only its SHA-256 hash.
- **Rotation with reuse detection:** every refresh spends the token and issues a new one in the same "family". Replaying a spent token is treated as theft, and the whole family is revoked. A 15-second grace window lets two tabs refresh at the same time without signing the user out.
- **Global guard:** every route requires a valid token unless it is marked `@Public()`. The user is reloaded on every request, so a deactivated account or a role change takes effect immediately.
- **Timing-safe login:** unknown emails are checked against a dummy Argon2 hash, so response time doesn't reveal which emails are registered.
- **Hardening:** rate limiting (10/min on login and register), an origin check against login CSRF, `helmet` security headers, strict CORS, and validated environment variables (the app refuses to start without a strong JWT secret).

## Ticket lifecycle

```mermaid
stateDiagram-v2
    [*] --> OPEN
    OPEN --> IN_PROGRESS
    OPEN --> WAITING_ON_CUSTOMER
    IN_PROGRESS --> WAITING_ON_CUSTOMER
    WAITING_ON_CUSTOMER --> IN_PROGRESS: customer replies (assigned)
    WAITING_ON_CUSTOMER --> OPEN: customer replies (unassigned)
    OPEN --> RESOLVED
    IN_PROGRESS --> RESOLVED
    WAITING_ON_CUSTOMER --> RESOLVED
    RESOLVED --> IN_PROGRESS: customer replies
    RESOLVED --> CLOSED
    OPEN --> CLOSED
    IN_PROGRESS --> CLOSED
    WAITING_ON_CUSTOMER --> CLOSED
    CLOSED --> OPEN: staff reopen
```

- **Per-organization numbers:** tickets are numbered #1, #2, ... inside each organization. The next number comes from an atomic `UPDATE ... SET ticket_sequence = ticket_sequence + 1`, so concurrent tickets never share a number.
- **Allowed moves only:** the transitions above are enforced by the API (`ticket-status.ts`, unit tested) and mirrored in the UI, which only offers valid statuses. A closed ticket can only be reopened by staff.
- **No lost updates:** every change takes a row lock on the ticket (`SELECT ... FOR NO KEY UPDATE`) inside a transaction, so two agents changing the same ticket at once are applied one after the other. When two agents click "Assign to me" together, one wins and the other gets `409`.
- **No dangling references:** the customer, assignee and team are checked and share-locked (`FOR SHARE`) in the same transaction that writes the ticket, so a team deleted or an agent deactivated at the same moment gives a clean `400`, never a `500`.
- **Clear answers under contention:** a global exception filter turns database errors no service handled (a deadlock, a lock timeout under load) into `409` or `503` "please retry" answers instead of a bare `500`, without leaking the database message.
- **Losing access hands work back:** deactivating an agent, or demoting them to customer, unassigns their unfinished tickets (with a history event) and removes them from teams, in the same transaction. Deleting a team takes it off its tickets with a `TEAM_CHANGED` event on each. These run under READ COMMITTED with explicit row locks, so a ticket assigned or a membership added at that very moment is either seen and undone, or refused.
- **Activity history:** every status, priority, assignee and team change is recorded as an event with who did it. Names are stored as a snapshot, so the history stays true after people or teams are renamed.
- **Response metrics:** `firstResponseAt`, `resolvedAt` and `closedAt` are maintained automatically for the analytics planned in Phase 4. Internal notes don't count as a first response, and a ticket closed without being resolved (spam, duplicate) keeps `resolvedAt` empty, so it doesn't count as resolved.
- **Assignment rules:** managers assign anyone. Agents pick up unassigned tickets for themselves or hand back their own, but can't take a colleague's ticket.
- **What customers see:** their own tickets, public replies, the status, priority and who is handling it. Internal notes, the team (internal routing) and priority/team history stay staff-only, and an internal note doesn't change the ticket's "updated" time.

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
| `GET` | `/api/teams`, `/api/teams/:id` | Staff |
| `POST` | `/api/teams` | Admin, manager |
| `PATCH`, `DELETE` | `/api/teams/:id` | Admin, manager |
| `PUT`, `DELETE` | `/api/teams/:id/members/:userId` | Admin, manager (only staff can join a team) |
| `POST` | `/api/tickets` | Customers (for themselves), staff (for a customer) |
| `GET` | `/api/tickets` | Signed in: staff see all tickets, customers their own. Filters: `status` (comma list), `priority`, `assigneeId` (`me`, `none` or an id), `teamId`, `search` (subject or `#number`) |
| `GET` | `/api/tickets/summary` | Signed in: counts by status, assigned to me, unassigned |
| `GET` | `/api/tickets/:id` | Ticket with its activity history |
| `PATCH` | `/api/tickets/:id` | Staff: status, priority, assignee, team, subject. Customers: close only |
| `GET` | `/api/tickets/:id/messages` | Conversation (internal notes hidden from customers) |
| `POST` | `/api/tickets/:id/messages` | Reply; staff can add `isInternal: true` notes |

All list endpoints use cursor pagination (`?limit=&cursor=` returning `{ data, nextCursor }`) on time-ordered UUIDv7 ids.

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
- [x] **Phase 2: Tickets and teams.** Ticket lifecycle with enforced transitions, per-organization numbering, assignment rules, replies and internal notes, activity history, teams, and the tickets, teams and users UI.
- [ ] **Phase 3: Knowledge base and AI.** Document upload, embeddings in pgvector, RAG chatbot, ticket classification and priority detection, reply suggestions.
- [ ] **Phase 4: Real-time and insights.** WebSocket notifications, analytics dashboard, audit logs, BullMQ background jobs.
