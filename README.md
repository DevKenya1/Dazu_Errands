# Dazu Errands

A trusted errand and delivery service for Nairobi, Kenya. Customers request errands, verified runners do them, and trust and safety is built in. Currency is KES, phone numbers are +254.

**Stage 1** (this repo): the backend API with all the money, state-machine and safety rules, a seeded database, and a placeholder PWA home page that talks to the API. There are no customer or runner screens yet.

| Folder | What it is |
| --- | --- |
| [`backend/`](backend) | Standalone REST API: Fastify, Zod, Prisma + PostgreSQL, JWT (phone + SMS code), Server-Sent Events. Clean architecture. |
| [`frontend/`](frontend) | Next.js (App Router) + Tailwind PWA. A pure API client; it never touches the database. |
| [`shared/`](shared) | Zod schemas, enums and TypeScript types used by both (and by a future Expo app). |
| [`docs/`](docs) | [`architecture.md`](docs/architecture.md), [`api.md`](docs/api.md), generated [`openapi.json`](docs/openapi.json) |

## Setup on Windows (PowerShell)

You need Node 20+ (tested on 22), npm, Git, and PostgreSQL 14+ running on 127.0.0.1:5432. Docker is not needed.

```powershell
# 1. Install everything (all three packages, and generate the Prisma client)
npm install

# 2. Create the env files
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local

# 3. Create the database tables and load the seed data
npm run db:migrate
npm run db:seed

# 4. Run backend and frontend together
npm run dev
```

- Frontend: http://localhost:3000 (shows the result of `GET /api/v1/health`)
- API: http://localhost:4000/api/v1/health
- API docs: http://localhost:4000/api/v1/docs

`backend\.env` expects PostgreSQL user `postgres` with password `postgres`. If yours differs, edit `DATABASE_URL`:

```
DATABASE_URL="postgresql://USER:PASSWORD@127.0.0.1:5432/dazu_errands?schema=public"
```

Prisma creates the `dazu_errands` database if the user is allowed to. Otherwise: `psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE dazu_errands;"`.

**Logging in during development:** the SMS provider is a mock that prints the login code in the backend console (look for `[MockSMS]`). See [docs/api.md](docs/api.md) for seeded phone numbers and a PowerShell walkthrough.

## Commands (run from the repo root)

| Command | What it does |
| --- | --- |
| `npm run dev` | Backend (port 4000) and frontend (port 3000) together |
| `npm run dev:backend` / `npm run dev:frontend` | One at a time |
| `npm test` | All tests: shared and backend. No database needed |
| `npm run typecheck` | TypeScript check for all packages |
| `npm run lint` | ESLint (frontend) |
| `npm run build` | Production build of the frontend |
| `npm run start:web` | Serve the production frontend (needed to test the service worker / install prompt) |
| `npm run db:migrate` | Apply Prisma migrations |
| `npm run db:seed` | Load zones, admin, customers, runners (safe to repeat) |
| `npm run db:reset` | Drop and recreate the database, then seed (**destroys all data**) |
| `npm run smoke` | End-to-end check against your real seeded database, through the HTTP API |
| `npm run openapi` | Regenerate `docs/openapi.json` |

## Tests

`npm test` runs, in a few seconds and without a database:

- the job state machine (every legal and illegal transition, PIN rules, tier rules, offer timeout and reassignment)
- the double-entry ledger, pricing, haversine
- **API integration tests** through the real Fastify routes and use cases (in-memory storage, mock providers), covering every use case that has an HTTP route
- an architecture test that fails if a layer imports something it shouldn't (see `docs/architecture.md`)

`npm run smoke` repeats the main flow against real PostgreSQL to prove the Prisma repositories behave the same.

## What is real and what is stubbed

| Real | Stubbed or mock |
| --- | --- |
| REST API, validation, JWT auth, OTP flow | SMS: mock prints codes to the console |
| Job state machine, audit log, dispatch with timeouts | Payments: mock provider (M-Pesa class exists but throws "not implemented") |
| Double-entry ledger, escrow, refunds | WhatsApp, KYC: mocks |
| Prisma + PostgreSQL, seed data | No admin tools for approving runner verification yet |
| Server-Sent Events for status and runner location | Event bus is in-process (one API server only) |
| PWA: manifest, icons, service worker, offline page | Receiver PIN stored in clear text so the customer can see it |

## Notes

- The service worker is only registered in production builds. To try installing the app: `npm run build`, then `npm run start:web`, and open http://localhost:3000 in Chrome or Edge.
- `next` is also listed in the root `package.json` so npm hoists it where `eslint-config-next` can find it. Leave it there.
