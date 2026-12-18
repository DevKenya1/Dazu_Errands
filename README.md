# Dazu Errands

A trusted errand and delivery service for Nairobi, Kenya. Customers request errands, verified runners do them, and trust and safety is built in. Currency is KES, phone numbers are +254.

**This is Stage 1:** backend foundations only (database, job state machine, money ledger, seed data, tests). The web app is a placeholder home page.

## Stack

TypeScript, Next.js (App Router) + Tailwind, PostgreSQL + Prisma 6, Vitest. No PostGIS: coordinates are decimal columns and distance uses a haversine helper.

## Setup on Windows (PowerShell)

You need Node 20+ (tested on 22), npm, Git and PostgreSQL 14+ running locally.

1. **Install dependencies**

   ```powershell
   npm install
   ```

   This also runs `prisma generate`.

2. **Create your `.env`**

   ```powershell
   Copy-Item .env.example .env
   ```

   Edit `DATABASE_URL` if your Postgres user or password isn't `postgres`/`postgres`:

   ```
   DATABASE_URL="postgresql://USER:PASSWORD@127.0.0.1:5432/dazu_errands?schema=public"
   ```

   Prisma creates the `dazu_errands` database on first migrate if the user is allowed to. To create it yourself:

   ```powershell
   psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE dazu_errands;"
   ```

3. **Create the tables and load seed data**

   ```powershell
   npm run db:migrate
   npm run db:seed
   ```

   (`db:migrate` runs `prisma migrate dev`, which also seeds on a fresh database. Running `db:seed` again is safe.)

4. **Run the tests**

   ```powershell
   npm test
   ```

5. **Start the app**

   ```powershell
   npm run dev
   ```

   Open http://localhost:3000.

### Optional: Docker

If you'd rather run Postgres in Docker, install Docker Desktop and run a container that matches the default connection string:

```powershell
docker run -d --name dazu-pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=dazu_errands postgres:16
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start Next.js on port 3000 |
| `npm test` | Run all unit tests once (no database needed) |
| `npm run test:watch` | Re-run tests on change |
| `npm run typecheck` | TypeScript check |
| `npm run db:migrate` | Apply/create Prisma migrations |
| `npm run db:seed` | Load zones, admin, customers, runners |
| `npm run db:reset` | Drop and recreate the database, then seed (**destroys all data**) |
| `npm run demo` | End-to-end smoke test of the services against your seeded database |

## What's where

| Path | Purpose |
| --- | --- |
| `prisma/schema.prisma` | All tables. Money is whole KES (`Int`); coordinates are `Decimal(9,6)` |
| `prisma/seed.ts` | 5 zones, 1 admin, 5 customers, 8 runners (tiers 0 to 3), sample prices |
| `src/lib/jobs/stateMachine.ts` | **Pure** state machine: a transitions table plus `transition()`. Produces the patch and the `JobEvent` for every change |
| `src/lib/jobs/dispatch.ts` | **Pure** runner ranking and the 3-minute timeout / reassignment plan |
| `src/lib/jobs/jobService.ts` | Database glue: `createJob`, `applyAction`, `dispatchJob`. The only code that writes job state |
| `src/lib/ledger/ledger.ts` | **Pure** double-entry builders (`hold`, `release`, `refund`) and the balance check |
| `src/lib/ledger/ledgerService.ts` | Writes ledger entries inside the same DB transaction as the job change |
| `src/lib/pricing.ts` | Base fee + per-km price by errand type, and the platform fee split |
| `src/lib/geo.ts` | Haversine distance |
| `src/lib/adapters/index.ts` | `PaymentProvider`, `SmsProvider`, `WhatsAppProvider`, `KycProvider` interfaces and mock versions |

## Rules built in

- **States:** REQUESTED → OFFERED → ACCEPTED → AT_PICKUP → PICKED_UP → IN_TRANSIT → AT_DROPOFF → DELIVERED → COMPLETED, plus CANCELLED, DISPUTED, FAILED_REASSIGN. Anything not in the table is rejected, and each action lists who may do it (customer, runner, admin, system).
- **Delivery PIN:** DELIVERED needs the receiver's 4-digit PIN. Five wrong attempts lock delivery. Wrong attempts are logged.
- **Offers:** a runner has 3 minutes to accept. After that, `dispatchJob` offers the job to the next nearest eligible runner (online, in range, not already tried), or moves it to FAILED_REASSIGN. Run `dispatchPending` on a timer to drive this (not wired up yet).
- **Tiers** (from approved verifications): 0 none, 1 ID + selfie, 2 + guarantor, 3 + police clearance. Tier 0 can't take jobs. Goods declared at KES 10,000 or more go to tier 3 only.
- **Money:** payment is held in escrow when the job is created, released to the runner (minus the 15% platform fee) on COMPLETED, and refunded on CANCELLED or an upheld dispute. Each ledger transaction must balance, and release/refund fail unless the full amount is in escrow, so money cannot be paid out twice.

## Known limits (Stage 1)

- No authentication or screens yet.
- The receiver PIN is stored in clear text so the customer can see it. Fine for a prototype.
- Nothing calls `dispatchPending` on a schedule yet, and runner location freshness isn't checked.
- Distance is straight-line × 1.3, not real road routing.
- The adapters are interfaces with mocks only. No real M-Pesa, SMS, WhatsApp or KYC.
- Prisma 6 reads the seed command from `package.json`; it prints a deprecation notice about Prisma 7.
