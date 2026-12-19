# Dazu Errands

A trusted errand and delivery service for Nairobi, Kenya. Customers request errands, verified runners do them, and trust and safety is built in. Currency is KES, phone numbers are +254.

**Stage 2 (this repo): a working prototype for testers on real Android phones.** Customers, runners and admins each have a mobile-first PWA. Money and SMS are pretend (DEMO_MODE), everything else is real: the job state machine, escrow ledger, dispatch with timeouts, PIN-checked delivery, photo proof, live tracking, panic alerts, runner verification, admin tools.

| Folder | What it is |
| --- | --- |
| [`backend/`](backend) | Standalone REST API: Fastify, Zod, Prisma + PostgreSQL, JWT (phone + SMS code), Server-Sent Events, file uploads. Clean architecture. |
| [`frontend/`](frontend) | Next.js (App Router) + Tailwind PWA with Leaflet / OpenStreetMap maps. A pure API client; it never touches the database. |
| [`shared/`](shared) | Zod schemas, enums and TypeScript types used by both (and by a future Expo app). |
| [`e2e/`](e2e) | Playwright end-to-end test (customer + runner + admin in real browsers). |
| [`docs/`](docs) | [`deploy.md`](docs/deploy.md), [`tester-guide.md`](docs/tester-guide.md), [`architecture.md`](docs/architecture.md), [`api.md`](docs/api.md), generated [`openapi.json`](docs/openapi.json) |

## Run it on your computer (Windows, PowerShell)

You need Node 20+ (tested on 22), npm, Git, and PostgreSQL 14+ on 127.0.0.1:5432. Docker is not needed.

```powershell
npm install
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env.local
npm run db:migrate
npm run db:seed
npm run dev
```

- Website: http://localhost:3000, API: http://localhost:4000/api/v1/health, API docs: http://localhost:4000/api/v1/docs
- `backend\.env` expects PostgreSQL user `postgres` / password `postgres`; edit `DATABASE_URL` if yours differs.
- The example env turns **DEMO_MODE on**: login codes appear on screen and the mock M-Pesa shows an approve/decline panel. See [docs/tester-guide.md](docs/tester-guide.md) for accounts and scenarios.
- To see the phone experience on your computer, open Chrome DevTools → device toolbar. To use a real phone on the same Wi-Fi you need HTTPS for GPS and camera, so use a deployment (below).

## Deploy for testers

Two Docker images (backend, frontend) plus PostgreSQL. Ready-to-paste settings for MKON are in **[docs/mkon.md](docs/mkon.md)**; everything else is in **[docs/deploy.md](docs/deploy.md)**: environment variables, build commands, deploy order, seeding, and how to check HTTPS and PWA install.

```bash
docker build -t dazu .                         # root Dockerfile: ONE image, APP=backend (default) or APP=frontend
docker build -f frontend/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.example.com -t dazu-frontend .
```

(The Dockerfiles were written without Docker available; the same steps were verified locally. See the note at the top of deploy.md.)

## Commands (from the repo root)

| Command | What it does |
| --- | --- |
| `npm run dev` | Backend (port 4000) and frontend (port 3000) together |
| `npm test` | Unit and API tests (shared + backend). No database needed |
| `npm run e2e` | Browser end-to-end test on its own database `dazu_e2e` and ports 3300/4300 (stop `npm run dev` first) |
| `npm run typecheck` / `npm run lint` | Type check all packages / ESLint the frontend |
| `npm run build` | Production build of the frontend |
| `npm run build -w backend` | Production bundle of the API (`backend/dist`) |
| `npm run start:web` | Serve the production frontend (needed to test the service worker / install prompt) |
| `npm run db:migrate` / `db:seed` | Apply migrations / load the demo accounts (safe to repeat) |
| `npm run db:reset` | Drop and recreate the dev database, then seed (**destroys data**) |
| `npm run smoke` | End-to-end check of the API against your real seeded database |
| `npm run openapi` | Regenerate `docs/openapi.json` |

## Tests

`npm test` runs in under a minute with no database: the state machine (every legal and illegal transition, PINs, tiers, offer timeouts, stale locations), the double-entry ledger, pricing, haversine, **API integration tests through the real routes and use cases** for every route (in-memory storage, mock providers), the dispatch worker, the Daraja skeleton, and an architecture test that fails if a layer imports something it shouldn't. `npm run e2e` repeats the happy path in headless Chromium on phone-sized screens against real PostgreSQL. `npm run smoke` is a quicker real-database check.

## What is real and what is stubbed

| Real | Stubbed or mock |
| --- | --- |
| Everything in the app flow: login, errands, dispatch, tracking, PIN, photos, ratings, panic, admin | **Payments**: mock provider with a demo approve/decline panel. `PAYMENT_PROVIDER=daraja` is a sandbox-only skeleton (STK push and status work, refunds do not) |
| Escrow ledger, refunds, failed-refund retry | **SMS / WhatsApp / KYC**: mocks (login codes shown on screen in DEMO_MODE; KYC "approves" unless the name contains FAIL) |
| Runner verification queue and tiers (admin approves documents) | Uploaded files are on the container disk unless you mount a volume |
| Live updates (SSE) and GPS location sharing | Event bus is in-process (one API server). Runners must keep the app open: a web page cannot track in the background |
| PWA: install, offline page, Kiswahili labels on main buttons | Receiver PIN stored in clear text so the customer can see it |

## Notes

- `next` is also listed in the root `package.json` so npm hoists it where `eslint-config-next` can find it. Leave it there.
- Never commit `.env` files. Only `.env.example` templates are tracked.
