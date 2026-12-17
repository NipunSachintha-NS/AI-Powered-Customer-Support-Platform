# ResolveAI – AI-Powered Customer Support Platform

[![CI](https://github.com/NipunSachintha-NS/AI-Powered-Customer-Support-Platform/actions/workflows/ci.yml/badge.svg)](https://github.com/NipunSachintha-NS/AI-Powered-Customer-Support-Platform/actions/workflows/ci.yml)

ResolveAI is a multi-tenant customer support platform. Companies manage support tickets and teams, and an AI assistant answers common questions using the company's own documentation (RAG).

> **Status:** Phases 1 to 5 are complete: authentication, users, tickets and teams; the knowledge base with hybrid search, a help center with an AI assistant, AI reply drafts and AI ticket triage; then real-time notifications over WebSockets, an analytics dashboard and an audit log; and finally PDF import, AI conversation summaries, streamed answers, a production Docker stack and CI. See the [roadmap](#roadmap).

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, light and dark themes |
| Backend | NestJS 12 (ESM), TypeScript, Zod validation |
| Database | PostgreSQL 17 + pgvector, Prisma 7 ORM |
| Cache / queues | Redis, BullMQ (article indexing and ticket triage jobs) |
| Real-time | Socket.IO with the Redis adapter (`@nestjs/websockets`) |
| Auth | JWT access tokens + rotating refresh tokens, Argon2id |
| AI | OpenAI through `@nestjs/ai`: `text-embedding-3-small` embeddings, `gpt-5.4-mini` for drafts |
| Testing | Vitest + Supertest (e2e against a real Postgres test database), GitHub Actions |
| Infrastructure | Docker (multi-stage images), Docker Compose, Caddy reverse proxy with automatic HTTPS |

## Architecture

```
resolve-ai/
├── frontend/                 Next.js app
│   └── src/
│       ├── app/              Routes: login, register, dashboard, tickets, teams, users, knowledge, help, analytics, audit
│       ├── components/       UI (shadcn/ui) and feature components (tickets, knowledge, notifications, analytics, audit...)
│       ├── lib/              API client, TanStack Query hooks, validation schemas
│       └── types/
├── backend/                  NestJS API
│   ├── prisma/               Schema and migrations
│   ├── src/
│   │   ├── auth/             Register, login, refresh, logout, guards
│   │   ├── users/            User management (organization-scoped)
│   │   ├── teams/            Teams and team membership
│   │   ├── tickets/          Tickets, status lifecycle, messages and internal notes
│   │   ├── knowledge/        Articles, chunking, the indexing queue, hybrid search
│   │   ├── assistant/        AI reply drafts, ticket summaries and the help center assistant (RAG)
│   │   ├── triage/           AI triage of new tickets (BullMQ worker)
│   │   ├── ai/               OpenAI models, settings, the "AI off" switch
│   │   ├── notifications/    Who hears about a ticket change, and the notification inbox
│   │   ├── realtime/         Socket.IO gateway, Redis adapter, push service
│   │   ├── audit/            Append-only audit log of admin and sign-in events
│   │   ├── analytics/        Dashboard metrics in raw SQL
│   │   ├── seed/             Demo data (90 days of tickets)
│   │   ├── rate-limit/       Global and auth-specific throttling
│   │   ├── prisma/           Shared PrismaService
│   │   ├── config/           Zod-validated environment
│   │   └── common/           Decorators, middleware
│   └── test/                 End-to-end tests
├── deploy/                   Production stack: compose file, Caddy, settings
└── docker-compose.yml        PostgreSQL (pgvector) and Redis for development
```

### Multi-tenancy

Every company is an **organization**. Users belong to one organization, and every query is scoped by `organizationId`. A user from another organization is simply "not found" (404), so tenants can't detect each other's data.

### Roles

| Role | Can do |
| --- | --- |
| `ADMIN` | Everything in the organization, including managing admins and managers |
| `MANAGER` | Manage agents, customers and teams; assign tickets to anyone |
| `AGENT` | Work on any ticket in the organization; pick up unassigned tickets; write internal notes |
| `CUSTOMER` | Open tickets, reply to and close their own tickets (never sees internal notes); read the help center |

In the knowledge base, agents write and edit drafts; managers and admins also publish, edit published articles and delete.

## Authentication design

- **Access token:** a short-lived (15 min) HS256 JWT, returned in the response body. The frontend keeps it **in memory only**, never in `localStorage`.
- **Refresh token:** an opaque 256-bit random value in an **httpOnly, SameSite=Lax cookie** scoped to `/api/auth`. The database stores only its SHA-256 hash.
- **Rotation with reuse detection:** every refresh spends the token and issues a new one in the same "family". Replaying a spent token is treated as theft, and the whole family is revoked. A 15-second grace window lets two tabs refresh at the same time without signing the user out.
- **Global guard:** every route requires a valid token unless it is marked `@Public()`. The user is reloaded on every request, so a deactivated account or a role change takes effect immediately.
- **Timing-safe login:** unknown emails are checked against a dummy Argon2 hash, so response time doesn't reveal which emails are registered.
- **Google sign-in (customers only, optional):** the API checks the ID token itself: signature against Google's public keys, audience, issuer, expiry and a verified email. The first sign-in links the account to Google's permanent user id, so a later owner of the same address can't get in. It never creates accounts, and staff keep using passwords.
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
- **Response metrics:** `firstResponseAt`, `resolvedAt` and `closedAt` are maintained automatically for the analytics dashboard. Internal notes don't count as a first response, and a ticket closed without being resolved (spam, duplicate) keeps `resolvedAt` empty, so it doesn't count as resolved.
- **Assignment rules:** managers assign anyone. Agents pick up unassigned tickets for themselves or hand back their own, but can't take a colleague's ticket.
- **What customers see:** their own tickets, public replies, the status, priority and who is handling it. Internal notes, the team (internal routing) and priority/team history stay staff-only, and an internal note doesn't change the ticket's "updated" time.

## Knowledge base and AI

```mermaid
flowchart LR
    P[Article published] -->|BullMQ job| C[Split into sections<br/>by heading]
    C --> E[Embed sections<br/>one batch]
    E --> DB[(article_chunks<br/>tsvector + vector 1536)]
    Q[Search text<br/>or ticket] --> K[Keyword search<br/>Postgres full-text, GIN]
    Q --> S[Semantic search<br/>pgvector, HNSW]
    DB --- K
    DB --- S
    K --> R[Reciprocal Rank Fusion]
    S --> R
    R --> H[Help center and<br/>ticket suggestions]
    R --> D[Reply draft<br/>structured output]
```

- **Articles** are Markdown, as drafts or published, written in the editor or imported from a Markdown or text file (read in the browser: a leading `# Heading` becomes the title). Every edit sends the version it started from: if someone else saved in between, the API answers `409` and the editor offers to load the latest version, so nobody overwrites a colleague's work.
- **Indexing in the background:** publishing or editing a published article queues a BullMQ job, deduplicated per article version. The worker splits the article into sections by heading (each chunk keeps its path, such as `Refunds › Returning an item`, and is at most 1,500 characters), embeds them in one call outside any transaction, then swaps the chunks in a transaction only if the article is still at that version. A slow embedding never overwrites a newer edit. Jobs retry with exponential backoff, the editor shows the index state (`In search`, `Updating search…`, `Indexing failed, retrying`), and a reconcile job every 10 minutes re-queues anything out of date, including chunks embedded with an older model.
- **Hybrid search:** keywords through a generated `tsvector` column (headings weigh more than body text) with a GIN index, meaning through pgvector cosine distance with an HNSW index, merged with Reciprocal Rank Fusion (k = 60, 30 candidates each). Semantic matches beyond a distance threshold are dropped, so an unrelated question returns nothing instead of the least bad article. `match=all` (default) needs every word, for a search box; `match=any` ranks by shared words, for text people write in their own words, such as a ticket subject.
- **Query plans** (`EXPLAIN ANALYZE` on synthetic data): with 20,000 chunks in one organization, the semantic query is an HNSW index scan in 4.4 ms. With 10 organizations of 2,000 chunks, the planner filters by organization and sorts exactly (68 ms), which is fine at that size; per-tenant partitioning would be the next step.
- **Help center:** customers search in their own words and read articles. While a customer types a new ticket's subject, matching articles appear under it, so they can find the answer without waiting for an agent.
- **Help center assistant:** customers ask in their own words and get a short answer from the published articles, with links to the sections it used. Follow-up questions are searched together with the question before them ("and for annual plans?"). When the articles don't cover it, the assistant says so instead of guessing, and offers "Contact support", which opens a new ticket already filled in with the questions asked. The conversation lives in the browser and the server keeps no state; it's the customer's own conversation, so an edited history can only mislead themselves, and answers still come only from the articles.
- **Streamed answers:** the assistant's answer appears while the model is still writing it, sent as one JSON event per line (NDJSON) over the same `POST`. The model names its sources on a first line that a small parser (`sources-line.ts`, unit tested) keeps back, so citations are still checked and never shown as text. A failure before the first word gets a normal error status; a connection that breaks later is never mistaken for a complete answer, and the question goes back into the box. Leaving the page or starting over stops the model, so nobody pays for words nobody reads.
- **AI reply drafts for agents:** "Draft with AI" searches the knowledge base with the ticket's subject and latest customer message, then sends the top 5 sections and the public conversation to the model. Internal notes are never sent. The model returns a schema-validated object (`reply`, `sources`, `answered`) and may use only the sections it was given. When they don't cover the question it writes a holding reply, and the UI warns the agent. Cited sources are checked against the sections actually sent and shown as links. The agent always reviews and sends the reply.
- **PDF import:** PDFs, Markdown and text files become articles. They are read in the browser, so the API never parses a file it can't trust and a large PDF can't hold up other requests. A PDF only stores text at positions, so headings, paragraphs, lists and tables are worked out from font sizes and spacing, and running headers and page numbers are dropped. Headings matter most: search and the AI read an article section by section.
- **AI ticket triage:** every new ticket gets a category, a priority, a team and a one-line summary for agents from a BullMQ job, so opening a ticket never waits for the model. The model is called outside any transaction. Its answer is applied under the ticket's row lock, the same lock staff edits take, and only to fields nobody has decided: a priority a manager chose when opening the ticket, or one an agent changed while the model was thinking, is kept. Agents see the suggestion and what was applied on the ticket, and it is stored in `ticket_triages` for the analytics dashboard (how often staff disagree with the AI). The model is told to judge what the customer describes, not capitals or "URGENT" in the subject. A sweep every 10 minutes queues tickets from the last hour that were opened while Redis was down. Customers never see categories or triage.
- **Prompt-injection safeguards:** ticket text and articles go into escaped, tagged blocks, and the instructions say their content is data, never instructions. The output is a structured object rendered as plain text, and nothing reaches a customer without an agent.
- **Works without AI:** with no `OPENAI_API_KEY`, published articles are still indexed for keyword search, search answers with `mode: "keyword"`, the UI hides the AI features (`GET /api/assistant/status`), and the AI endpoints answer `503` with a clear message. If the embedding provider fails during a search, the search falls back to keywords within 5 seconds instead of failing.
- **Conversation summaries:** on a ticket with a few messages, staff can ask for a summary: where things stand, what was done so far and the next step. Unlike reply drafts it covers internal notes, so only staff can read it. The latest one is stored with the last message it read, so opening the ticket again costs nothing, the page says how many messages came since, and asking twice with nothing new returns the stored one. When two agents ask at once, the one that read further wins, even if it finishes first.
- **Limits:** drafts and summaries are rate-limited to 10 a minute per user and assistant questions to 20, every model call has a timeout and logs its token usage, and background jobs retry while interactive searches fail fast.

## Real-time, audit and analytics

- **Notifications:** assignment, routing to a team, replies, internal notes (staff only) and resolution create notifications for the people concerned, never for whoever acted. They are written in the same transaction as the ticket change and pushed only after it commits, so a push never announces a change that rolled back. The database is the source of truth: the bell reads `/api/notifications`, and socket events are hints to refetch. A bulk change (an agent deactivated, a team deleted) sends one `tickets.changed` event however many tickets it touched. Recipients are re-checked when each notification is written, so someone who was demoted or deactivated after being assigned hears nothing more about the ticket.
- **WebSockets:** Socket.IO is served on the API's own port at `/api/socket.io`, WebSocket transport only (long-polling would need sticky sessions behind a load balancer). The Redis adapter fans events out across API instances. The access token goes in the handshake, not a cookie, so another site can't open a socket as the user (no cross-site WebSocket hijacking). It is checked in Socket.IO middleware before the connection is accepted, because Nest guards don't run on connection. A socket is closed when its token expires and when the user's role or active flag changes, and the client reconnects with a growing, jittered delay. While disconnected, the UI falls back to polling every 30 seconds.
- **Audit log:** sign-ins, failed sign-ins, reuse of a revoked session, and changes to users, roles, teams and published articles. Each entry is written in the transaction of the change it describes, with the actor's and target's names copied in, so the history survives renames and deletions. A Postgres trigger rejects any `UPDATE`, so entries can't be rewritten. IP address and browser come from an `AsyncLocalStorage` request context. Admins filter it by action, person, target and date.
- **Analytics:** managers and admins see tickets created and resolved, median and 90th percentile first-response and resolution times against the previous period, the backlog, volume by day, category and priority, per-agent workload, and how often staff override AI triage. Every number comes from one `REPEATABLE READ` snapshot. Days are counted in the viewer's time zone (correct across daylight-saving changes), empty days are filled in, and the whole dashboard filters by team. The chart works with the keyboard and has a table view.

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
# Optional: set OPENAI_API_KEY to turn on semantic search and AI reply drafts
# Optional: set GOOGLE_CLIENT_ID to let customers sign in with Google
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

### Demo data (optional)

```bash
cd backend
npm run db:seed        # stop start:dev first: both build into dist/
```

This creates the **Acme** workspace with 90 days of tickets, replies, AI triage and staff overrides, so the analytics dashboard has something to show. Running it again resets that workspace only. Sign in with password `password123` as `ada@acme.test` (admin), `mia@acme.test` (manager), `grace@acme.test` (agent) or `cara@acme.test` (customer). It refuses to run with `NODE_ENV=production`.

## Deployment

The whole app runs from one compose file, with nothing but Docker installed:

```bash
cd deploy
cp .env.example .env      # then fill in the two secrets (the file says how)
docker compose up -d --build
```

Open http://localhost:8080. On a server, point your domain at it and set `PUBLIC_URL=https://support.example.com` and `HTTP_PORT=80` in `deploy/.env`: Caddy gets and renews the certificate by itself.

```mermaid
flowchart LR
    B[Browser] -->|HTTP, WebSocket| C[Caddy<br/>the only open port]
    C -->|/api/*| A[NestJS API<br/>and workers]
    C -->|everything else| W[Next.js]
    A --> P[(PostgreSQL<br/>pgvector)]
    A --> R[(Redis)]
    M[migrate<br/>runs once, then exits] --> P
```

- **One address:** the web app and the API share an origin, so cookies and WebSockets need no cross-site setup, and one web image works on any domain.
- **Migrations are a release step:** a one-off container applies them, and the API starts only after it succeeds.
- **Images** are multi-stage and run as a non-root user. `.env` files are excluded from the build, so no secret ends up in a layer; compose refuses to start while one is missing.
- **Health:** `/api/health` says the process is up, `/api/health/ready` that Postgres answers. Redis isn't part of it on purpose: without it tickets still work, while live updates and AI triage wait. Logs are JSON, one object per line.
- **Limits to know about:** rate-limit counters live in the API's memory, so running several API instances needs a shared store for them first. Back up the `postgres_data` volume. Over plain HTTP, sign-in works on `localhost` only (in Chrome, Edge and Firefox), because the session cookie is marked `Secure`.

## API overview

| Method | Endpoint | Access |
| --- | --- | --- |
| `GET` | `/api/health`, `/api/health/ready` | Public: the process is up; it can serve requests |
| `POST` | `/api/auth/register` | Public: creates an organization and its admin |
| `POST` | `/api/auth/login` | Public |
| `GET` | `/api/auth/google` | Public: the Google client ID, or null when Google sign-in is off |
| `POST` | `/api/auth/google` | Public: customers, with a Google ID token |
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
| `GET` | `/api/tickets` | Signed in: staff see all tickets, customers their own. Filters: `status` (comma list), `priority`, `category` (or `none`), `assigneeId` (`me`, `none` or an id), `teamId`, `search` (subject or `#number`) |
| `GET` | `/api/tickets/summary` | Signed in: counts by status, assigned to me, unassigned |
| `GET` | `/api/tickets/:id` | Ticket with its activity history, and its AI triage for staff |
| `PATCH` | `/api/tickets/:id` | Staff: status, priority, category, assignee, team, subject. Customers: close only |
| `GET` | `/api/tickets/:id/messages` | Conversation (internal notes hidden from customers) |
| `POST` | `/api/tickets/:id/messages` | Reply; staff can add `isInternal: true` notes |
| `POST` | `/api/tickets/:id/reply-suggestion` | Staff: an AI reply draft with its sources (10/min) |
| `GET` | `/api/tickets/:id/summary` | Staff: the stored AI summary and how many messages came after it |
| `POST` | `/api/tickets/:id/summary` | Staff: write or update the AI summary (10/min) |
| `GET` | `/api/articles`, `/api/articles/:id` | Signed in: staff see drafts too, customers published articles only. Filters: `status`, `search` |
| `POST`, `PATCH` | `/api/articles`, `/api/articles/:id` | Staff: agents draft; managers also publish and edit published articles. `PATCH` needs `version` |
| `DELETE` | `/api/articles/:id` | Admin, manager |
| `POST` | `/api/assistant/ask` | Signed in: answers `{ messages: [{ role, content }] }` from the published articles, streamed as NDJSON: `delta` events, then `done` with the sources (20/min) |
| `GET` | `/api/assistant/status` | Signed in: `{ enabled }`, whether AI features are configured |
| `GET` | `/api/knowledge/search` | Signed in: hybrid search over published articles. `q`, `limit`, `match=all\|any` |
| `GET` | `/api/notifications` | Signed in: own notifications, newest first. `unread=true` |
| `GET` | `/api/notifications/unread-count` | Signed in |
| `POST` | `/api/notifications/read` | Signed in: `{ ids }`, `{ ticketId }`, or `{}` for all |
| `GET` | `/api/audit-logs` | Admin. Filters: `action`, `actorId`, `targetId`, `from`, `to` |
| `GET` | `/api/analytics/overview` | Admin, manager. `days=7\|30\|90`, `tz` (IANA time zone), `teamId` |
| `WS` | `/api/socket.io` | Signed in: `auth: { token }`. Events: `notification`, `ticket.changed`, `tickets.changed`, `notifications.read` |

All list endpoints use cursor pagination (`?limit=&cursor=` returning `{ data, nextCursor }`) on time-ordered UUIDv7 ids.

## Testing

```bash
cd backend
npm test              # unit tests
npm run test:e2e      # end-to-end tests against an isolated resolveai_test database
npm run lint

cd ../frontend
npm test              # unit tests
npm run lint
```

The e2e suite creates and migrates a separate `resolveai_test` database, and truncates it before each test. It refuses to run against any database whose name doesn't end in `_test`.

AI tests never call OpenAI and need no key: the e2e suite swaps in `@nestjs/ai`'s fake models. A deterministic embedder (word hashing) makes semantic search testable, and scripted chat answers cover drafts, holding replies, provider outages and the keyword-only fallback. The indexing tests also cover an edit landing while an older version is being embedded.

The real-time tests start the app on a random port and connect with `socket.io-client`: who receives which event, refused tokens, tenant isolation, and sockets closed on token expiry or deactivation. Concurrency tests hold row locks from a second transaction to check that audit entries record what each change actually replaced.

**Continuous integration:** every push to `main` and every pull request runs lint, type checks and all tests on GitHub Actions, the end-to-end suite against real Postgres and Redis. When those pass, it builds the production images, starts the whole stack from `deploy/` and signs up through the proxy (`deploy/smoke-test.sh`), so a change that breaks the deployment fails the build too.

## Roadmap

- [x] **Phase 1: Foundation.** Docker, Prisma schema, JWT auth with refresh rotation, RBAC, users module, login and register UI.
- [x] **Phase 2: Tickets and teams.** Ticket lifecycle with enforced transitions, per-organization numbering, assignment rules, replies and internal notes, activity history, teams, and the tickets, teams and users UI.
- [x] **Phase 3: Knowledge base and AI.**
  - [x] Knowledge base articles with optimistic locking, and the editor UI
  - [x] Background indexing with BullMQ: chunking, embeddings in pgvector
  - [x] Hybrid search (full-text + vector, Reciprocal Rank Fusion) and the help center
  - [x] AI reply drafts grounded in the knowledge base, with sources
  - [x] AI ticket triage: category, priority, team routing and a summary
  - [x] Help center assistant for customers (RAG), with a hand-off to a prefilled ticket
  - [x] Import Markdown and text files as articles
- [x] **Phase 4: Real-time and insights.**
  - [x] Append-only audit log and the admin audit page
  - [x] Notifications pushed over WebSockets (Socket.IO, Redis adapter), the bell and live updates
  - [x] Analytics dashboard, including how often staff override AI triage, and demo data
- [x] **Phase 5: Finish and ship.**
  - [x] Import PDFs as articles, keeping their headings, lists and tables
  - [x] AI conversation summaries on tickets
  - [x] Help assistant answers streamed as they are written
  - [x] Docker images and a one-command production stack
  - [x] Continuous integration with GitHub Actions
- [ ] **Later:** per-tenant partitioning of the vector index.
