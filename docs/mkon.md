# Deploying on MKON Cloud: copy-paste settings

Two MKON projects, both built from the **same root `Dockerfile`**, and one PostgreSQL database. The `APP` variable decides which app a container runs. Everything is compiled when the image is built; **nothing is built when a container starts**, so there is no `.next` folder to corrupt at boot.

| | Backend project | Frontend project |
| --- | --- | --- |
| Build from | `Dockerfile` in the repo root | the same `Dockerfile` |
| Build context | repo root (`.`) | repo root (`.`) |
| `APP` | `backend` (or leave it unset) | **`frontend`** |
| Port | `4000` | `4000` |
| Needs a database | yes | **no** |
| Start command | none: the image's entrypoint is used | none: the image's entrypoint is used |

Leave MKON's own "build command" and "start command" fields **empty**: the image already knows how to start. Do not run `npm run build` or `npm start` on the host.

Order: **1. PostgreSQL → 2. backend → 3. frontend.** Decide the two public HTTPS addresses first; the API's address here is `https://errands-api.mkontech.app`, and the website's address is whatever MKON gives the frontend project (written below as `https://YOUR-WEBSITE-ADDRESS`).

---

## 1. Backend project

Paste into the project's environment variables:

```env
APP=backend
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/dazu_errands?schema=public
JWT_SECRET=CHANGE_ME_to_a_long_random_string_of_at_least_32_characters
FRONTEND_URL=https://YOUR-WEBSITE-ADDRESS
DEMO_MODE=true
SEED_ON_EMPTY=true
PAYMENT_PROVIDER=mock
DISPATCH_INTERVAL_SECONDS=15
UPLOAD_DIR=/data/uploads
PORT=4000
HOST=0.0.0.0
NODE_ENV=production
```

| Variable | What it does |
| --- | --- |
| `APP` | `backend` runs the API. It is also the default, so projects deployed before `APP` existed keep working unchanged. |
| `DATABASE_URL` | **CHANGE ME.** How the API reaches PostgreSQL (from MKON's database page, or `postgresql://user:password@host:5432/dbname?schema=public`). Keep `?schema=public`. Special characters in the password (`@ : / ?`) must be URL-encoded. |
| `JWT_SECRET` | **CHANGE ME.** Signs login tokens. At least 16 characters, ideally 32+ random ones (`openssl rand -hex 32`, or in PowerShell: `-join ((48..57)+(97..122) \| Get-Random -Count 48 \| % {[char]$_})`). Changing it signs everyone out. Never put it in Git. |
| `FRONTEND_URL` | **CHANGE ME.** The website's exact address with `https://` and no trailing slash. Only this site may call the API (CORS). Wrong value = the website shows "Cannot reach the server". |
| `DEMO_MODE` | `true` for testers: login codes appear on screen instead of SMS, the pretend M-Pesa waits for the demo approve/decline panel, and the admin gets "Reset demo data". **Anyone can then log in as anyone, including the admin.** Private test groups only; set `false` afterwards. |
| `SEED_ON_EMPTY` | `true` = at startup, if the database has **no users at all**, create the demo accounts (admin, 5 customers, 8 runners). If there is even one user it does nothing and never changes data, so it is safe to leave on. The log says what it did (`SEED_ON_EMPTY: ...`). |
| `PAYMENT_PROVIDER` | `mock` = no real money. Leave as is. |
| `DISPATCH_INTERVAL_SECONDS` | How often the API moves job offers that nobody answered within 3 minutes to the next runner. |
| `UPLOAD_DIR` | Where runner documents and delivery photos are saved. **Lost on every redeploy unless a persistent volume is attached at `/data/uploads`.** |
| `PORT` | Port the API listens on. MKON must route to the same port (`4000`). If MKON injects its own `PORT`, the API follows it. |
| `HOST` | Listen on all interfaces (needed inside Docker). |
| `NODE_ENV` | Production mode. |

At every start the entrypoint runs `prisma migrate deploy` (creates or updates the tables), then starts the API. The log begins with `[entrypoint] APP=backend: ...`. Check it: `https://errands-api.mkontech.app/api/v1/health` should show `"database":"up"`.

---

## 2. Frontend project

Same repository, same `Dockerfile`, same build context. **No database, no `DATABASE_URL`, no secrets.**

Runtime environment variables:

```env
APP=frontend
PORT=4000
```

Build argument (only if the API address is not the default):

```env
NEXT_PUBLIC_API_URL=https://errands-api.mkontech.app
```

| Variable | What it does |
| --- | --- |
| `APP` | **`frontend`** runs the prebuilt website (a Next.js standalone server) instead of the API. An unknown value stops the container with a clear error. |
| `PORT` | Port the website listens on (default `4000` if you leave it out). It always binds to `0.0.0.0`. Make MKON route to this port. |
| `NEXT_PUBLIC_API_URL` | **A BUILD argument, not a runtime variable.** The API's address, written into the website's JavaScript while the image is built. It **defaults to `https://errands-api.mkontech.app`**, so you only need to pass it if the API lives somewhere else (`--build-arg NEXT_PUBLIC_API_URL=...`). Setting it as a runtime variable does nothing; to change it, rebuild the frontend project. |

The backend's `FRONTEND_URL` must equal this website's address, and the website's `NEXT_PUBLIC_API_URL` must equal the API's address. If login fails, check those two first.

The log begins with `[entrypoint] APP=frontend: starting the website (prebuilt standalone server) on 0.0.0.0:4000`. Check it: open the website, `/offline` and `/login` should load with styling.

---

## 3. After the first deploy

1. `https://errands-api.mkontech.app/api/v1/health` shows `status: ok`, `database: up`, `demoMode: true`.
2. Open the website on a phone. Sign in as the admin (`0722 000 000`; the code shows on screen). Test accounts: [tester-guide.md](tester-guide.md).
3. Testing finished? Set `DEMO_MODE=false` on the backend and restart.

## 4. Building by hand

```bash
docker build -t dazu .                                    # one image for both apps
docker run --env-file backend.env -p 4000:4000 dazu       # the API
docker run -e APP=frontend -e PORT=4000 -p 4000:4000 dazu # the website (use another host port if both run locally)
docker build --build-arg NEXT_PUBLIC_API_URL=https://other-api.example.com -t dazu-web .   # website for a different API address
```

`backend/Dockerfile` and `frontend/Dockerfile` still build one app each, as before.

## 5. What was and was not verified

Docker was not available where this was written, so **`docker build` itself has never been run on this Dockerfile.** What was checked, locally and without Docker, using the same steps the Dockerfile performs: the production-only install, the backend bundle, the standalone frontend build, the image's folder layout, and the entrypoint script in both modes (backend with `APP` unset, frontend, an unknown `APP`, and a missing static folder). The website served its CSS and JavaScript files with status 200 and the API started and answered `/health`. Not verified: the Dockerfile syntax and caching, running as the non-root user, file ownership, the `HEALTHCHECK`, and anything MKON-specific.

### Without Docker (not recommended)

Building on the host is what caused the corrupted `.next` folders. If you must: set `NEXT_PUBLIC_API_URL`, then `npm ci`, `npm run build -w frontend`, `npm start` from the repo root. `npm start` (`frontend/scripts/start.mjs`) listens on `PORT` (default 3000) on `0.0.0.0`.
