# API notes

Base URL (development): `http://localhost:4000/api/v1`

- Interactive docs (Swagger UI): http://localhost:4000/api/v1/docs
- Machine-readable: http://localhost:4000/api/v1/openapi.json, and a committed copy at [`docs/openapi.json`](openapi.json) (refresh with `npm run openapi`)
- Request and response shapes live in [`shared/src/schemas.ts`](../shared/src/schemas.ts)

## Conventions

- JSON in, JSON out. Amounts are whole KES integers. Dates are ISO-8601 strings. Phones are `+254XXXXXXXXX` (any common Kenyan format is accepted on input).
- Authenticate with `Authorization: Bearer <token>` (token from `/auth/otp/verify`).
- Every error has the same shape:

  ```json
  { "error": { "code": "WRONG_PIN", "message": "Wrong PIN (4 attempts left)" } }
  ```

| HTTP | Meaning | Example codes |
| --- | --- | --- |
| 400 | Bad input | `VALIDATION_ERROR`, `INVALID_CODE`, `NAME_REQUIRED`, `WRONG_PIN` |
| 401 | Not signed in | `UNAUTHENTICATED`, `INVALID_TOKEN` |
| 402 | Payment did not go through | `PAYMENT_FAILED` |
| 403 | Signed in but not allowed | `FORBIDDEN`, `ACTOR_NOT_ALLOWED`, `NOT_YOUR_JOB` |
| 404 | Not found | `NOT_FOUND` |
| 409 | Not allowed in the current state | `ILLEGAL_TRANSITION`, `OFFER_EXPIRED`, `PIN_LOCKED`, `NOT_VERIFIED` |
| 429 | Too many tries | `OTP_LOCKED` |

## Endpoints

| Method and path | Who | Use case |
| --- | --- | --- |
| `GET /health` | anyone | (health check, includes database status) |
| `POST /auth/otp/request` | anyone | `RequestOtp` |
| `POST /auth/otp/verify` | anyone | `VerifyOtp` (creates the account on first sign-in) |
| `GET /me` | signed in | `GetMe` |
| `POST /quotes` | anyone | `GetQuote` |
| `POST /jobs` | customer | `RequestErrand` (takes payment, holds it, offers the job) |
| `GET /jobs` | signed in | `ListMyJobs` |
| `GET /jobs/:id` | customer, runner, admin | `GetJob` |
| `GET /jobs/:id/events` | customer, runner, admin | `GetJobEvents` (audit log) |
| `GET /jobs/:id/stream` | customer, runner, admin | realtime (Server-Sent Events) |
| `POST /jobs/:id/dispatch` | admin | `OfferJob` |
| `POST /jobs/:id/accept` | offered runner | `AcceptJob` |
| `POST /jobs/:id/decline` | offered runner | `DeclineJob` |
| `POST /jobs/:id/advance` `{action}` | runner | `AdvanceJobStatus` |
| `POST /jobs/:id/deliver` `{pin}` | runner | `VerifyDeliveryPin` |
| `POST /jobs/:id/complete` | customer, admin | `CompleteJob` (releases payment) |
| `POST /jobs/:id/cancel` | customer, admin | `CancelJob` (refunds) |
| `POST /jobs/:id/dispute` | customer, runner, admin | `DisputeJob` |
| `POST /jobs/:id/resolve-dispute` `{outcome}` | admin | `ResolveDispute` |
| `GET /runners/me` | runner | `GetRunnerProfile` |
| `PUT /runners/me/status` | runner | `SetRunnerOnline` |
| `PUT /runners/me/location` | runner | `UpdateRunnerLocation` |
| `POST /panic` | customer, runner | `RaisePanicAlert` |

`HoldPayment`, `ReleasePayment` and `RefundPayment` also exist as use cases; they run inside `RequestErrand` and the job transitions, and have no route of their own.

The receiver PIN (`receiverPin`) is returned only to the customer who owns the job.

### Stage 2 additions

| Method and path | Who | Use case |
| --- | --- | --- |
| `POST /payments/checkout` | customer | `StartCheckout`: starts the (mock) M-Pesa prompt; the job is created only once paid |
| `GET /payments/:id` | customer | `GetPaymentIntent` (poll while the prompt is open) |
| `POST /payments/:id/demo-resolve` | customer, DEMO_MODE only | `SimulatePayment` |
| `POST /jobs/:id/share`, `DELETE /jobs/:id/share` | customer | `CreateTrackingLink`, `RevokeTrackingLink` |
| `GET /public/track/:token` | **anyone with the link** | `GetPublicTracking` (read-only, no phones/PIN/price) |
| `POST /jobs/:id/rating` | customer | `RateJob` |
| `POST /jobs/:id/complaints` | customer, runner | `FileComplaint` (optionally also holds the payment) |
| `POST /uploads` (multipart), `GET /files/:id` | runner uploads; owner, admin or job parties download | `UploadFile`, `GetFile` |
| `POST /jobs/:id/photos` | runner | `AttachJobPhoto` (pickup / drop-off proof) |
| `GET/POST /runners/me/verifications`, `GET /runners/me/earnings` | runner | `SubmitVerification`, `ListMyVerifications`, `GetEarnings` |
| `GET /admin/verifications`, `POST /admin/verifications/:id/review` | admin | `ListPendingVerifications`, `ReviewVerification` (runs the KYC check, recomputes the tier) |
| `GET /admin/runners`, `GET /admin/jobs?scope=active\|disputed\|all` | admin | `ListRunners`, `ListAdminJobs` |
| `GET /admin/panic`, `POST /admin/panic/:id` | admin | `ListPanicAlerts`, `UpdatePanicAlert` (acknowledge, resolve, false alarm) |
| `GET /admin/complaints`, `POST /admin/complaints/:id/resolve` | admin | `ListComplaints`, `ResolveComplaint` |
| `POST /admin/demo/reset` | admin, DEMO_MODE only | `ResetDemoData` |
| `GET/POST /favourites`, `DELETE /favourites/:runnerId` | customer | `ListFavouriteRunners`, `AddFavouriteRunner`, `RemoveFavouriteRunner` |
| `GET/POST /circles`, `POST /circles/:id/members`, `DELETE /circles/:id/members/:userId` | customer | household circle use cases |

`GET /health` now also reports `demoMode`. In DEMO_MODE `POST /auth/otp/request` returns `demoCode`. A POST with a JSON content type and an empty body is accepted as "no body".

Background work (no HTTP route): `DispatchPendingJobs` every `DISPATCH_INTERVAL_SECONDS` (default 15) expires offers and reassigns; runners whose last location is older than 10 minutes are skipped. `RetryFailedRefunds` runs in the same tick.
## Trying it by hand (PowerShell)

Start the API (`npm run dev`), then:

```powershell
$api = "http://localhost:4000/api/v1"
$json = @{ "content-type" = "application/json" }

# 1. Ask for a code. It is printed in the backend console by the mock SMS.
Invoke-RestMethod -Method Post "$api/auth/otp/request" -Headers $json -Body '{"phone":"0700000001"}'

# 2. Sign in with the code from the console (seeded customer: Wanjiku Kamau)
$auth = Invoke-RestMethod -Method Post "$api/auth/otp/verify" -Headers $json -Body '{"phone":"0700000001","code":"123456"}'
$h = @{ Authorization = "Bearer $($auth.token)"; "content-type" = "application/json" }

# 3. Request an errand
$job = Invoke-RestMethod -Method Post "$api/jobs" -Headers $h -Body (@{
  errandType = "PARCEL"; description = "Documents to CBD"
  pickup  = @{ lat = -1.2676; lng = 36.8108; landmark = "Opposite Sarit Centre" }
  dropoff = @{ lat = -1.2864; lng = 36.8172; landmark = "Kencom House"; receiverPhone = "0722000222" }
} | ConvertTo-Json -Depth 5)
$job | Select-Object id, status, priceKes, receiverPin
```

## Seeded accounts (after `npm run db:seed`)

Sign in with the phone number; read the code in the backend console.

| Role | Phones |
| --- | --- |
| Admin | +254722000000 |
| Customers | +254700000001 to +254700000005 |
| Runners | +254711000001 (tier 3, Westlands), 002 (tier 2, Westlands), 003 (tier 3, Kilimani), 004 (tier 1, CBD), 005 (tier 2, CBD), 006 (tier 3, Upper Hill), 007 (tier 1, Lang'ata), 008 (tier 0, offline) |

A runner must go online (`PUT /runners/me/status`) to be offered jobs; seeded runners 001 to 007 start online, 008 is unverified and cannot go online.
