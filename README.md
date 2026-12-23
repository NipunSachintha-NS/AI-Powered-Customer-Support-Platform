# 🎧 ResolveAI – AI-Powered Customer Support Platform

[![CI](https://github.com/NipunSachintha-NS/AI-Powered-Customer-Support-Platform/actions/workflows/ci.yml/badge.svg)](https://github.com/NipunSachintha-NS/AI-Powered-Customer-Support-Platform/actions/workflows/ci.yml)

## 📌 Overview
**ResolveAI** is a full-stack customer support platform that many companies can share. Customers ask questions and get AI answers from the company's own help articles. When a question needs a person, it becomes a ticket: AI sorts it and drafts a reply, and a support agent checks and sends it.

The repository is a monorepo:

| Folder | What it is | Default URL |
|--------|------------|-------------|
| [frontend/](frontend) | Next.js web app (landing page, help center, support dashboard) | http://localhost:3000 |
| [backend/](backend) | NestJS REST API, WebSockets and background jobs | http://localhost:4000/api |
| [deploy/](deploy) | Production stack: Docker Compose and Caddy | http://localhost:8080 |

## 🛠️ Features
- 🤖 **AI Help Assistant** - Answers customers from published articles (RAG), shows its sources, and streams the answer as it is written. If the articles don't cover a question, it says so and offers a ticket.
- 🎫 **Ticket Management** - Statuses, priorities, teams, assignment, internal notes and a full activity history.
- 🏷️ **AI Ticket Triage** - Suggests a category, priority, team and one-line summary for every new ticket. Staff choices are never overwritten.
- ✍️ **AI Reply Drafts and Summaries** - Agents get a draft based on the knowledge base, and a short summary of long conversations. Nothing is sent without an agent.
- 📚 **Knowledge Base** - Write articles in Markdown, or import Markdown, text and PDF files.
- 🔎 **Hybrid Search** - Combines keyword search with search by meaning, so "money back" finds the refund policy.
- 🔔 **Live Notifications** - Replies, assignments and status changes appear instantly over WebSockets.
- 📊 **Analytics Dashboard** - Ticket volume, response and resolution times, agent workload, and how often staff change AI suggestions.
- 🔒 **Secure Authentication** - Short-lived JWTs with rotating refresh tokens, Argon2id passwords, and Google sign-in for customers.
- 🏢 **Multi-Tenant with Roles** - Each company's data is kept separate, with Admin, Manager, Agent and Customer roles.
- 🧾 **Audit Log** - Records sign-ins and changes to users, roles, teams and published articles.
- 🌙 **Dark Theme** - One dark violet look across the app, on desktop and phones.
- ⚙️ **CI Pipeline** - GitHub Actions runs linting, type checks and all tests, then starts the production stack and tests it.

The AI features need an OpenAI key. Without one, tickets, articles and keyword search still work.

## 🏗️ Tech Stack
- **Frontend:** Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Query
- **Backend:** NestJS 12, TypeScript, Zod, Prisma 7
- **Database:** PostgreSQL 17 with pgvector
- **Queues and real-time:** Redis, BullMQ, Socket.IO
- **AI:** OpenAI (`gpt-5.4-mini`, `text-embedding-3-small`)
- **Authentication:** JWT, refresh token rotation, Google Identity Services
- **Testing:** Vitest, Supertest
- **DevOps:** Docker, Docker Compose, Caddy, GitHub Actions

## 🗂️ Project Structure
```
AI-Powered-Customer-Support-Platform/
├── .github/workflows/ci.yml      # Lint, type checks, tests, production smoke test
├── backend/
│   ├── prisma/                   # Database schema and migrations
│   ├── src/
│   │   ├── auth/                 # Sign-in, tokens, Google, role guards
│   │   ├── users/ teams/         # People and teams
│   │   ├── tickets/              # Tickets, messages, status rules
│   │   ├── knowledge/            # Articles, indexing, hybrid search
│   │   ├── assistant/            # Help assistant, reply drafts, summaries
│   │   ├── triage/               # AI triage of new tickets
│   │   ├── notifications/ realtime/
│   │   └── analytics/ audit/
│   └── test/                     # End-to-end tests
├── frontend/
│   └── src/
│       ├── app/                  # Pages: landing, login, tickets, help, analytics, ...
│       ├── components/           # UI and feature components
│       └── lib/                  # API client, data hooks, validation
├── deploy/                       # Production Docker stack
├── docs/TECHNICAL.md             # Design details and API reference
└── docker-compose.yml            # PostgreSQL and Redis for development
```

## 🚀 Installation
Prerequisites: **Node.js 22.22+** (or 24), **npm 11** (`npm install -g npm@11`; npm 10 fails to install the backend) and **Docker Desktop**.

```sh
# Clone the repository
git clone https://github.com/NipunSachintha-NS/AI-Powered-Customer-Support-Platform.git
cd AI-Powered-Customer-Support-Platform
```

### 1. Database and Redis
```sh
docker compose up -d                  # PostgreSQL on port 5433, Redis on 6379
```

### 2. Backend (NestJS)
```sh
cd backend
cp .env.example .env                  # then fill it in, see below
npm install                           # also generates the Prisma client
npm run db:deploy                     # creates the tables
npm run start:dev                     # http://localhost:4000/api
```
Set these in `backend/.env`:
```env
JWT_ACCESS_SECRET=your_random_secret  # required; e.g. from: openssl rand -base64 32
OPENAI_API_KEY=your_openai_api_key    # optional; turns on the AI features
GOOGLE_CLIENT_ID=your_client_id       # optional; turns on Google sign-in for customers
```

### 3. Frontend (Next.js)
In a second terminal, from the repository folder:
```sh
cd frontend
cp .env.example .env.local
npm install
npm run dev                           # http://localhost:3000
```
Open http://localhost:3000 and create a workspace. You are its first admin.

## 🧪 Demo Data
```sh
cd backend
npm run db:seed                       # stop start:dev first
```
This creates the **Acme** workspace with 90 days of tickets. Running it again resets that workspace only. Every demo account uses the password `password123`:

| Role | Email |
|------|-------|
| Admin | `admin@resolveai.com` |
| Manager | `manager@resolveai.com` |
| Agent | `agent@resolveai.com` |
| Customer | `customer@resolveai.com` |

## ✅ Running Tests
```sh
cd backend
npm test                              # unit tests
npm run test:e2e                      # end-to-end tests, in a separate test database

cd ../frontend
npm test
```
The tests never call OpenAI, so they need no API key.

## 🚢 Deployment
The whole app runs with Docker only:
```sh
cd deploy
cp .env.example .env                  # fill in the two secrets
docker compose up -d --build          # http://localhost:8080
```
See [deployment details](docs/TECHNICAL.md#deployment) for using your own domain with HTTPS.

## 📖 Learn More
[docs/TECHNICAL.md](docs/TECHNICAL.md) explains how everything works: authentication, the ticket lifecycle, the AI pipeline, real-time updates and the full API.

## Thank you for visiting the repository! Feel free to explore and share feedback 🌟
