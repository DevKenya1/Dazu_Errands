# Architecture

Dazu Errands is an npm-workspaces monorepo, TypeScript only.

```
dazu_errands/
  shared/     Zod schemas, enums, API request/response types      (imported by backend AND frontend)
  backend/    standalone REST API (Fastify). No UI code.
  frontend/   Next.js PWA. A pure API client. Never touches the database.
  docs/       this file, API notes, generated openapi.json
```

## The rule: dependencies point inwards

The backend is split into four layers. A layer may import from layers **inside** it, never from layers outside it.

```
            +-----------------------------------------------+
            |  main.ts  (composition root: wires it all up) |
            +-----------------------------------------------+
                 |                                  |
   +-------------v-------------+      +-------------v-------------+
   |  interface/http           |      |  infrastructure           |
   |  Fastify routes, auth,    |      |  Prisma repositories,     |
   |  Zod validation, errors   |      |  mock + M-Pesa adapters,  |
   +-------------+-------------+      |  JWT, clock, event bus    |
                 |                    +-------------+-------------+
                 |  both depend on                  |
   +-------------v----------------------------------v-------------+
   |  application                                                  |
   |  use cases + the INTERFACES (ports) they need                 |
   +------------------------------+--------------------------------+
                                  |
   +------------------------------v--------------------------------+
   |  domain                                                       |
   |  entities, job state machine, ledger, tiers, haversine,      |
   |  pricing. Pure TypeScript.                                    |
   +---------------------------------------------------------------+
```

| Layer | Contains | May import | Must never import |
| --- | --- | --- | --- |
| `domain/` | Entities, `jobStateMachine`, `dispatch`, `ledger`, `tiers`, `pricing`, `geo` | `@dazu/shared`, `node:crypto` | Fastify, Prisma, any other package, other layers |
| `application/` | Use cases (`RequestErrand`, `AcceptJob`, ...), ports (repository and provider interfaces), `runJobAction` | `domain`, `@dazu/shared`, `node:crypto` | Fastify, Prisma, `infrastructure`, `interface` |
| `infrastructure/` | Prisma repositories, in-memory repositories, mock/M-Pesa adapters, JWT, config | `domain`, `application`, any library | `interface` |
| `interface/http/` | Fastify app, routes, auth hook, error mapping, presenters | `domain`, `application`, `@dazu/shared`, Fastify and Zod | `infrastructure` |
| `main.ts` | Picks the concrete classes and passes them to the use cases | everything | (nothing depends on it) |

**Why it matters.** The money rules and the job state machine are the heart of the product, and they are plain functions you can test without a server or a database. Prisma, Fastify, M-Pesa and JWT are details that can be swapped: the use cases only see interfaces such as `JobRepository` and `PaymentProvider`.

**It is enforced, not just promised.** `backend/src/architecture.test.ts` reads every import in the backend and fails the test run if a layer reaches outwards (for example `domain` importing Prisma, or `interface` importing `infrastructure`). In the frontend, an ESLint `no-restricted-imports` rule bans Prisma and backend imports, and the same test checks the frontend sources.

### How the layers work together

1. A request arrives at a route in `interface/http`. The route validates the body with a Zod schema from `@dazu/shared`, takes the actor (user id + role) from the JWT, and calls **one** use case.
2. The use case (in `application`) loads what it needs through repository interfaces inside `UnitOfWork.run(...)`, a transaction. It asks the **domain** what should happen (`transition(job, action, actor)` returns the new state and the audit event, or an error) and saves it.
3. Money moves in the same transaction as the state change: `COMPLETED` writes the release entries, `CANCELLED` writes the refund entries.
4. After the commit, the use case publishes a realtime event on the `EventBus` and the route turns the result into a DTO.

`runJobAction()` (`application/services`) is the single place a job's state changes. Every use case that moves a job goes through it, so every change writes a `JobEvent` and respects the state machine.

### Swapping things

| To change... | Write a new... | Touch |
| --- | --- | --- |
| Database | classes implementing `application/ports/repositories.ts` | `main.ts` only |
| Payments (real M-Pesa) | `PaymentProvider` (stub in `infrastructure/adapters/mpesa.ts`) | `main.ts` only |
| SMS / WhatsApp / KYC | provider implementing the port | `main.ts` only |
| Realtime (several API servers) | `EventBus` backed by Redis | `main.ts` only |
| Transport (add GraphQL, a CLI) | a new interface layer calling the same use cases | nothing else |

The API tests exploit this: they run the real routes and use cases against `InMemoryUnitOfWork` and mock providers, with no database.

## Shared package

`shared/` holds everything the client and server must agree on: enums (job states, roles, errand types), Zod schemas for every request and response, and the TypeScript types inferred from them. It is consumed as TypeScript source (no build step), by Next.js (`transpilePackages`) and by the backend (`tsx`). A future Expo / React Native app can import the same package and the same typed client (`frontend/src/lib/api/client.ts` has no browser-only code besides `EventSource`).

## Job life cycle

```
REQUESTED -> OFFERED -> ACCEPTED -> AT_PICKUP -> PICKED_UP -> IN_TRANSIT -> AT_DROPOFF
                |                                                               |
   (no accept in 3 min: next            DELIVER needs the receiver's 4-digit PIN |
    nearest eligible runner)                                                    v
                |                                                           DELIVERED -> COMPLETED (payment released)
                v
        FAILED_REASSIGN (no runner left; admin can retry)

CANCELLED (customer, before pickup; payment refunded)
DISPUTED  (from ACCEPTED..DELIVERED; admin resolves: REFUND -> CANCELLED, RELEASE -> COMPLETED)
```

The table of legal moves, and who may make each (customer, runner, admin, system), is `TRANSITIONS` in `domain/jobStateMachine.ts`. Anything not in the table is rejected.

Dispatch (`domain/dispatch.ts`): runners must be online, located, within 10 km of the pickup and not already offered the job; the nearest is offered first. Jobs declared at KES 10,000 or more go to tier 3 runners only. Offers last 3 minutes. A timer in `main.ts` calls `DispatchPendingJobs` every 30 seconds (`DISPATCH_INTERVAL_SECONDS`).

## Money

Amounts are whole KES. Each ledger transaction is a group of entries with equal debits and credits:

| Event | Debit | Credit |
| --- | --- | --- |
| Hold (job created) | CASH | ESCROW |
| Release (COMPLETED) | ESCROW | RUNNER_EARNINGS (price minus fee), PLATFORM_REVENUE (fee) |
| Refund (CANCELLED / dispute upheld) | ESCROW | CASH |

`buildRelease` and `buildRefund` refuse to run unless the full amount is still in escrow, so money cannot leave twice.

## Realtime

`GET /api/v1/jobs/:id/stream` is a Server-Sent Events stream. It sends the current status first, then `job.status`, `runner.location` and `panic` events as they happen (shapes: `JobStreamEventSchema` in `shared`). Browsers cannot set headers on `EventSource`, so the token goes in `?access_token=`. The bus is in-process; running more than one API instance needs a shared bus (Redis).

## Auth

Phone number + SMS code. `POST /auth/otp/request` texts a 6-digit code (stored hashed, valid 5 minutes, five wrong tries lock it). `POST /auth/otp/verify` checks it, creates the account on first sign-in, and returns a JWT (7 days). In development the SMS adapter is a mock that prints the code in the backend console. Admins cannot self-register; they come from the seed.

## Where to look

| I want to... | Open |
| --- | --- |
| change a business rule | `backend/src/domain/` |
| add an endpoint | a use case in `application/usecases/`, a route in `interface/http/routes/`, schemas in `shared/src/schemas.ts` |
| change the database | `backend/prisma/schema.prisma`, then `backend/src/infrastructure/prisma/repositories.ts` |
| see all the wiring | `backend/src/main.ts` |

## Stage 2 notes

**Pay first, then the job exists.** `StartCheckout` asks the payment provider (mock M-Pesa) to prompt the customer and stores a `PaymentIntent`. The job is only created when the payment succeeds (`settleIntent`: claims the success with an optimistic update so two polls can never create two jobs, then creates the job, the escrow hold and the first offer in one transaction). The state machine therefore never has an "unpaid" state and was not changed.

**Files.** Photos and documents go through a `FileStorage` port (local disk in `UPLOAD_DIR`; memory in tests). Database rows (`StoredFile`, `JobPhoto`) say who owns what; `GetFile` allows the owner, an admin, or anyone allowed to view the job the photo is attached to. Photo proof is enforced in the app screens (the Confirm buttons stay disabled until a photo is attached) but not by the API.

**Dispatch worker.** `startDispatchWorker` (infrastructure) calls `DispatchPendingJobs` and `RetryFailedRefunds` on a timer, never overlapping itself. The pure `planDispatch` skips runners whose location is older than 10 minutes.

**Demo mode.** One flag, `DEMO_MODE`, passed to the use cases as `settings.demoMode`. It makes `RequestOtp` return the code, makes the mock payment provider wait for the demo panel, and enables `ResetDemoData`. Without it none of those paths exist.

**Tiers come from approvals.** `ReviewVerification` runs the `KycProvider` on approval, then recomputes the runner's tier with the domain function `computeTier` from everything approved (latest record per type).