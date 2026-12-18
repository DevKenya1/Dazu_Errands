# Deploying on MKON Cloud: copy-paste settings

Two services (plus PostgreSQL). Replace the three things marked `CHANGE ME`; paste the rest as they are. For the longer explanation and troubleshooting see [deploy.md](deploy.md).

| Service | Dockerfile | Build context | Port |
| --- | --- | --- | --- |
| **backend** (API) | `Dockerfile` (in the repo root) | repo root (`.`) | `4000` |
| **frontend** (website) | `frontend/Dockerfile` | repo root (`.`) | `3000` |

(`backend/Dockerfile` builds the same backend image; use either.) Both builds need the whole repo as the build context, because they include the `shared/` folder.

Order: **1. PostgreSQL → 2. backend → 3. frontend**. You need the two public HTTPS addresses first (for example `https://api.dazu.example.com` and `https://dazu.example.com`), because each service needs the other's address.

---

## 1. Backend: environment variables

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/dazu_errands?schema=public
JWT_SECRET=CHANGE_ME_to_a_long_random_string_of_at_least_32_characters
FRONTEND_URL=https://dazu.example.com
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
| `DATABASE_URL` | **CHANGE ME.** How the API reaches PostgreSQL. Take it from MKON's database page, or build it as `postgresql://user:password@host:5432/dbname?schema=public`. Keep `?schema=public` on the end. If the password has special characters (`@ : / ?`) they must be URL-encoded. |
| `JWT_SECRET` | **CHANGE ME.** The key that signs login tokens. At least 16 characters; use 32 or more random ones (generate with `openssl rand -hex 32`, or in PowerShell: `-join ((48..57)+(97..122) \| Get-Random -Count 48 \| % {[char]$_})`). If you change it, everybody is signed out. Never put it in Git. |
| `FRONTEND_URL` | **CHANGE ME.** The website's exact address, with `https://` and no trailing slash. Only this site may call the API (CORS). Wrong value = the website shows "Cannot reach the server". |
| `DEMO_MODE` | `true` for testers: login codes appear on screen instead of SMS, the pretend M-Pesa waits for the demo approve/decline panel, and the admin gets a "Reset demo data" button. **Anyone can then log in as anyone (including the admin)**: use it only for a private test group and switch it to `false` afterwards. |
| `SEED_ON_EMPTY` | `true` = when the API starts and the database has **no users at all**, it creates the demo accounts (admin, 5 customers, 8 runners). If there is even one user it does nothing and never changes data, so it is safe to leave on. This replaces running the seed by hand. The log says what it did (`SEED_ON_EMPTY: ...`). |
| `PAYMENT_PROVIDER` | `mock` = no real money. Leave as is. |
| `DISPATCH_INTERVAL_SECONDS` | How often the API checks for job offers nobody answered within 3 minutes and moves them to the next runner. |
| `UPLOAD_DIR` | Where runner documents and delivery photos are saved. **They are lost on every redeploy unless you attach a persistent volume at `/data/uploads`.** |
| `PORT` | The port the API listens on. MKON must route to the same port (`4000`). If MKON injects its own `PORT`, the API follows it. |
| `HOST` | Listen on all network interfaces (needed inside Docker). |
| `NODE_ENV` | Production mode. |

On every start the container first runs `prisma migrate deploy` (creates or updates the tables), then starts the API. Check it worked: `https://api.dazu.example.com/api/v1/health` should show `"database":"up"`.

---

## 2. Frontend: build argument and environment variables

```env
NEXT_PUBLIC_API_URL=https://api.dazu.example.com
PORT=3000
HOSTNAME=0.0.0.0
```

| Variable | What it does |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | **CHANGE ME. This one is a BUILD argument, not a runtime setting.** The API's public address with `https://`, no trailing slash. It is written into the website's JavaScript while the image is built, so setting it only at runtime does nothing. In MKON add it as a **build argument** (`--build-arg NEXT_PUBLIC_API_URL=...`). If you change the API address later, **rebuild** the frontend. The build refuses to start if it is missing. |
| `PORT` | The port the website listens on (`3000`). |
| `HOSTNAME` | Listen on all interfaces (needed inside Docker). Already set in the image. |

---

### Frontend without Docker (build and start commands)

If MKON builds the website with commands instead of the Dockerfile, set the same `NEXT_PUBLIC_API_URL` as an environment variable **before the build step**, then:

| Step | Command (from the repo root) |
| --- | --- |
| Install | `npm ci` |
| Build | `npm run build -w frontend` |
| Start | `npm start` |

`npm start` runs `frontend/scripts/start.mjs`: it listens on the `PORT` variable (default 3000), binds to `0.0.0.0`, and works for both a normal build and a standalone build (`NEXT_OUTPUT=standalone`, which plain `next start` refuses to serve). The Docker image is unaffected and still runs `node frontend/server.js`.

## 3. After the first deploy

1. Open `https://api.dazu.example.com/api/v1/health`: expect `status: ok`, `database: up`, `demoMode: true`.
2. Open the website on a phone. Sign in as the admin (`0722 000 000`, the code shows on screen) to see the seeded data. All test accounts are in [tester-guide.md](tester-guide.md).
3. If login or maps fail, check the two addresses first: the frontend's `NEXT_PUBLIC_API_URL` (needs a rebuild to change) and the backend's `FRONTEND_URL` (needs a restart).
4. Private testers only: when testing ends set `DEMO_MODE=false` on the backend and restart.

## 4. Quick reference: building by hand

```bash
docker build -t dazu-backend .
docker build -f frontend/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.dazu.example.com -t dazu-frontend .
```

(Docker was not available where these files were written, so the image builds themselves are unverified; the same steps were run locally without Docker. See the note at the top of [deploy.md](deploy.md).)
