# Before48: Scheduler Runbook

Quick-reference commands for running, testing, migrating, and building **Before48: Scheduler** (`apps/mobile/` + `apps/api/`).

---

## 1. Local Development Startup

### Mobile App (`apps/mobile/` — Standalone Expo React Native)
```bash
cd apps/mobile
npm run dev
```

Other Expo shortcuts (inside `apps/mobile/`):
```bash
npm run android           # Launch directly in a running Android Emulator
npx expo start -c         # Restart Metro with a cleared cache (after app.json / package changes)
```

### Phase 2 Backend (`apps/api/` — FastAPI)
Bind to `0.0.0.0` so both Android emulators and physical phones on your Wi-Fi LAN can reach it:
```bash
cd apps/api
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Health check:
```bash
curl http://127.0.0.1:8000/api/v1/health
```

---

## 2. Docker & Infrastructure

Run from the repository root:

### Start Postgres + Backend (Local Dev)
```bash
docker compose up -d --build
```

### Start Production Stack (with Headless Nginx TLS Proxy)
```bash
docker compose --profile prod up -d --build
```

### Validate Compose & Build Image
```bash
docker compose config -q && docker compose --profile prod config -q
docker build -t before48-api:dev ./apps/api
```

### Stop Containers
```bash
docker compose down
```

---

## 3. Database & Alembic Migrations (`apps/api/`)

Copy `.env.example` to `.env` at the repo root before running against PostgreSQL (never commit `.env`):
```bash
cd apps/api
uv run alembic upgrade head       # Apply all migrations
uv run alembic downgrade -1       # Roll back last migration
uv run alembic revision -m "msg"  # Create a new migration script
```

---

## 4. Dependencies

### Backend (`apps/api/`)
```bash
cd apps/api
uv lock && uv sync
```

### Mobile (`apps/mobile/`)
```bash
cd apps/mobile
npm install
npx expo install <package-name>   # Preferred for Expo/React Native native modules
```

---

## 5. Verification, Linting & Tests

### Backend (`apps/api/`)
```bash
cd apps/api
uv run ruff check .
uv run pytest -v
```

### Mobile (`apps/mobile/`)
```bash
cd apps/mobile
npm run typecheck
npm run lint
npm test
npx expo config --type public
npx expo export --platform android --output-dir /tmp/before48-android-export && rm -rf /tmp/before48-android-export
```

---

## 6. Building a Standalone Android `.apk` & Pushing OTA Updates

### Build Standalone `.apk` (First Time or After Native Plugin Changes)
```bash
cd apps/mobile
npx eas-cli build -p android --profile preview      # Internal sideloadable .apk (channel: preview)
npx eas-cli build -p android --profile production   # Production .apk (channel: production)
```

### Push Over-The-Air (OTA) Updates (Notifies Users on App Open)
Before running `eas-cli update`, edit `expo.extra.releaseLabel` and `expo.extra.releaseNotes` in `apps/mobile/app.json` so users see **"What's New"** in the update modal (keep `expo.version` unchanged for JS-only OTAs so existing APKs receive it):
```bash
cd apps/mobile
npx eas-cli update --branch preview --environment preview --message "Describe your update"
npx eas-cli update --branch production --environment production --message "Describe your update"
```


---

## 7. Free Cloud Sync Deployment (Render + Neon PostgreSQL)

Deploy `apps/api/` for \$0/month so Before48 can sync across devices over mobile data without your PC running:

1. **Create a free Neon Postgres database** at [neon.tech](https://neon.tech):
   - Create a project (e.g., `before48`) and copy the **Connection string** (`postgresql://neondb_owner:...@ep-xxx.aws.neon.tech/neondb?sslmode=require`).
2. **Deploy `apps/api/` on Render** at [render.com](https://render.com):
   - Push this repo to GitHub, then choose **New → Blueprint** and select the repo (Render reads [`render.yaml`](./render.yaml) automatically: Docker runtime, `rootDir: apps/api`, free plan, health check `/api/v1/health`, auto-generated `JWT_SECRET`).
   - When prompted for `DATABASE_URL`, paste your Neon connection string.
   - On startup, the container automatically runs `alembic upgrade head` against Neon and binds to Render's `$PORT`.
3. **Optional — Enable 6-Digit Email Verification via Brevo (Recommended for Public/Production):**
   - Without Brevo configured, new accounts are auto-verified for local/self-hosted convenience. To require 6-digit OTP email confirmation on new signups:
     1. Create a free [Brevo](https://www.brevo.com) account (300 emails/day free) and verify a **Sender** email (e.g., your Gmail) under **Senders, Domains & Dedicated IPs**.
     2. Create an API key under **SMTP & API → API Keys**.
     3. In Render → **Environment**, set `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` (plus optional `BREVO_SENDER_NAME`, default `Before48`).
4. **Verify deployment:**
   ```bash
   curl https://<your-service>.onrender.com/api/v1/health
   ```
   *(Note: Render's free tier spins down after 15 minutes of inactivity; the first request after idle takes ~30–50 seconds to wake up.)*
5. **Connect from the Before48 Android app:**
   - Open **API Keys & Settings → Cloud Account & Multi-Device Sync**, tap **Create Account**, and enter the 6-digit verification code sent to your email (if Brevo is enabled).
