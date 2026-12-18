# Deploying Dazu Errands (Docker host, e.g. MKON Cloud)

> Using MKON? Start with [mkon.md](mkon.md): ready-to-paste settings. This page is the longer explanation.

Three services: **PostgreSQL**, the **backend** API, and the **frontend** website. The frontend talks to the backend from the user's phone, so both need public **HTTPS** addresses.

> **Status of this guide.** The backend build, the production install, `prisma migrate deploy`, the seed script and the frontend standalone build were all run and checked **locally without Docker** (clean install, same commands as the Dockerfiles). The `docker build` commands themselves were **not run, because Docker was not installed on the machine this was written on.** If a build fails on the host, the Dockerfile is the first place to look; both are short and commented.

## 1. Decide your two addresses first

You need both before you configure anything, because each service needs the other's address:

| | Example |
| --- | --- |
| Website (frontend) | `https://dazu.example.com` |
| API (backend) | `https://api.dazu.example.com` |

## 2. Environment variables

### PostgreSQL

| Variable | Notes |
| --- | --- |
| `POSTGRES_DB` | `dazu_errands` |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | Choose a strong password. |

If MKON gives you a managed Postgres, you only need its connection string for the backend's `DATABASE_URL`.

### Backend (`backend/Dockerfile`)

| Variable | Required | Default | Notes |
| --- | --- | --- | --- |
| `DATABASE_URL` | **yes** | | `postgresql://USER:PASSWORD@HOST:5432/dazu_errands?schema=public` |
| `JWT_SECRET` | **yes** | | At least 16 characters; use a long random string (`openssl rand -hex 32`). Changing it signs everyone out. |
| `FRONTEND_URL` | **yes** | `http://localhost:3000` | The website's address, e.g. `https://dazu.example.com`. Only this origin may call the API (CORS). Several, comma separated. |
| `DEMO_MODE` | no | `false` | `true` for testers: login codes are returned by the API and shown on screen, mock M-Pesa waits for the demo panel, and the admin gets a "reset demo data" button. A loud warning is logged at startup. **Never enable with real users.** |
| `SEED_ON_EMPTY` | no | `false` | `true` seeds the demo accounts at startup **only if the database has no users**; never changes existing data. Replaces step 5 on a fresh database. |
| `UPLOAD_DIR` | no | `/data/uploads` in the image | Where photos and documents are stored. **Ephemeral unless you mount a persistent volume on this path.** |
| `PAYMENT_PROVIDER` | no | `mock` | `mock` (default) moves no money. `daraja` is a **sandbox-only skeleton** (see below). `mpesa` is an empty stub. |
| `DARAJA_ENV` | no | `sandbox` | Only with `PAYMENT_PROVIDER=daraja`. |
| `DARAJA_CONSUMER_KEY`, `DARAJA_CONSUMER_SECRET`, `DARAJA_SHORT_CODE`, `DARAJA_PASSKEY`, `DARAJA_CALLBACK_URL` | with `daraja` | | From your Safaricom Daraja developer account (sandbox shortcode `174379`). Required when `PAYMENT_PROVIDER=daraja`, ignored otherwise. **Put them in the host's secret settings, never in Git.** Daraja refunds are not implemented. |
| `DISPATCH_INTERVAL_SECONDS` | no | `15` | How often the worker moves expired job offers on. `0` turns it off. |
| `PORT` | no | `4000` | |
| `HOST` | no | `0.0.0.0` | |
| `NODE_ENV` | no | `production` in the image | |

### Frontend (`frontend/Dockerfile`)

| Variable | When | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | **build time** (Docker build argument) | The API address, e.g. `https://api.dazu.example.com`. **It is baked into the JavaScript during the build.** Changing it later means rebuilding the image; setting it as a runtime variable does nothing. |
| `PORT` | runtime | `3000` |
| `HOSTNAME` | runtime | `0.0.0.0` (already set in the image) |

## 3. Build the images

Run from the **repository root** (the build needs `shared/` as well).

```bash
docker build -f backend/Dockerfile -t dazu-backend .
docker build -f frontend/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.dazu.example.com -t dazu-frontend .
```

If MKON builds from Git for you, point each service at its Dockerfile (`backend/Dockerfile`, `frontend/Dockerfile`), set the **build context to the repo root**, and add `NEXT_PUBLIC_API_URL` as a **build argument** on the frontend.

Both images run as the non-root `node` user and have health checks (`/api/v1/health` for the API, `/offline` for the site).

## 4. Order of deployment

1. **PostgreSQL.** Create the database; note the connection string.
2. **Backend.** Set `DATABASE_URL`, `JWT_SECRET`, `FRONTEND_URL`, `DEMO_MODE`; give it a public HTTPS address; mount a persistent volume on `/data/uploads` if you can. On every start it runs `prisma migrate deploy` (creates or updates the tables) and then starts the API. Wait until `https://api.dazu.example.com/api/v1/health` returns `"database":"up"`.
3. **Seed the database once** (see below).
4. **Frontend.** Build it with `NEXT_PUBLIC_API_URL` set to the backend's public address, give it a public HTTPS address.
5. If you chose the website address *after* starting the backend, set `FRONTEND_URL` on the backend now and restart it.

## 5. Seed the database once

The seed creates the five zones, the admin, five customers and eight runners (see the tester guide). It is safe to run again. Run it **inside the running backend container** (MKON's "console" / "exec" feature, or `docker exec`):

```bash
docker exec -it <backend-container> node backend/dist/seed.js
```

You should see `Seeded 5 zones, 1 admin, 5 customers, 8 runners.`

While `DEMO_MODE=true`, the admin can later wipe and re-seed everything from **More → Reset demo data**.

## 6. Start commands (what the containers run)

| Service | Command |
| --- | --- |
| backend | `sh -c "npx prisma migrate deploy --schema backend/prisma/schema.prisma && exec node backend/dist/main.js"` |
| frontend | `node frontend/server.js` |

## 7. Check that it works

On a phone with Chrome (Android):

1. **HTTPS.** Open the website. The address bar shows a padlock. Open `https://api.../api/v1/health`: you see `{"status":"ok", ... "database":"up","demoMode":true}`. Both must be `https://`: a secure page cannot call an `http://` API, and GPS and the camera only work on HTTPS.
2. **Login.** Sign up. In demo mode the code appears on screen.
3. **Install.** On the home page an **Install app** button appears (Chrome may also show an install banner or *Add to Home screen* in the ⋮ menu). Install it; it opens full screen with the teal "D" icon. If there is no install option, check:
   - `https://your-site/manifest.webmanifest` loads (JSON with icons);
   - `https://your-site/sw.js` loads (JavaScript);
   - in Chrome on a computer: DevTools → Application → *Manifest* shows no errors and *Service Workers* shows `sw.js` as activated.
4. **Offline page.** Install the app, switch the phone to airplane mode, open the app: you see "You're offline" instead of a browser error.
5. **Live updates.** Open a job as customer and, on another phone, accept it as the runner: the customer screen changes within a second or two and shows "● Live". If it only updates every 15 seconds, your proxy is buffering the event stream (see below).
6. **Photos.** As a runner, the pickup photo button opens the camera.

## 8. Things that commonly go wrong

| Symptom | Cause and fix |
| --- | --- |
| Website loads but "Cannot reach the server" | `NEXT_PUBLIC_API_URL` was wrong at **build** time (rebuild), or the API is not public/HTTPS. |
| Browser console: *blocked by CORS policy* | The backend's `FRONTEND_URL` does not exactly match the website address (including `https://`, no trailing slash). Fix it and restart the backend. |
| Login works but live tracking only refreshes every 15 s | A proxy in front of the API buffers Server-Sent Events. The API already sends `X-Accel-Buffering: no`, `Cache-Control: no-cache` and a keep-alive every 20 s. If you use Cloudflare or a similar CDN, disable buffering or caching for `/api/v1/jobs/*/stream`. The app still works through its 15 s fallback poll. |
| Photos and documents "Unavailable" after a redeploy | Uploads are on the container disk. Mount a persistent volume on `/data/uploads`, or accept that testers must re-upload after each deploy. |
| Backend restarts in a loop | Read its log. `Invalid environment configuration` lists the missing variable (usually `JWT_SECRET` or `DATABASE_URL`). |
| No offers reach runners | A runner must be **online** and have shared a location in the last **10 minutes** (keep the app open and the screen on), and be within 10 km of the pickup. |
| Install button never appears | Not on HTTPS, or the site is already installed, or the browser is Safari (iOS uses Share → Add to Home Screen). |

## 9. Security notes for a demo deployment

- `DEMO_MODE=true` publishes login codes to anyone who types a phone number. Anyone can then sign in as **any** seeded account, including the admin (+254722000000). Only use it for a private test group, on a URL you do not advertise, and turn it off afterwards.
- All money is fake (mock payment provider). No real M-Pesa calls are made.
- Uploaded ID documents are stored unencrypted on disk; delete them when the test ends.
- The receiver PIN is stored in clear text in the database (so the customer can see it). Fine for a prototype.

## 10. Reference: `docker-compose.yml`

A compose file at the repo root wires the three services together (`docker compose up --build`, with `POSTGRES_PASSWORD` and `JWT_SECRET` in a `.env` file next to it). It is a reference for your host's own configuration and is **unverified** (no Docker here).
