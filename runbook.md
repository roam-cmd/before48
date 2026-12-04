# Before48: Scheduler Runbook

Quick-reference commands for running, testing, migrating, and building **Before48: Scheduler**.

---

## 1. Local Development Startup

### Backend (FastAPI)
Bind to `0.0.0.0` so both Android emulators and physical phones on your Wi-Fi LAN can reach it:
```bash
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Health check:
```bash
curl http://127.0.0.1:8000/api/v1/health
```

### Frontend (Expo React Native)
```bash
cd frontend
npm run dev
```

Other Expo shortcuts (inside `frontend/`):
```bash
npm run android           # Launch directly in a running Android Emulator
npx expo start -c         # Restart Metro with a cleared cache (after .env / app.json / package changes)
```

### Connecting Your Phone or Emulator
- **Physical Android phone (Expo Go):**
  1. Connect phone and PC to the same Wi-Fi network.
  2. Scan the QR code from `npm run dev` in **Expo Go**.
  3. In **DropDate → API Keys & Server**, set **Backend Server** to `http://<YOUR_LAN_IP>:8000` (use the IP shown by Metro, e.g. `http://192.168.100.141:8000`, port `8000`).
  4. Paste at least one Vision API key (Gemini / OpenAI / OpenRouter) and tap **Save Settings**.
- **Android Emulator:** Uses `http://10.0.2.2:8000` by default (press `a` in Metro).
- **Manual reload in Expo:** Press `r` in the Metro terminal, or shake your phone → **Reload**.

---

## 2. Docker & Infrastructure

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
docker build -t drop-date-backend:dev .
```

### Stop Containers
```bash
docker compose down
```

---

## 3. Database & Alembic Migrations

Copy `.env.example` to `.env` before running against PostgreSQL (never commit `.env`):
```bash
uv run alembic upgrade head       # Apply all migrations
uv run alembic downgrade -1       # Roll back last migration
uv run alembic revision -m "msg"  # Create a new migration script
```

---

## 4. Dependencies

### Backend (`uv`)
```bash
uv lock && uv sync
```

### Frontend (`npm` / `expo`)
```bash
cd frontend
npm install
npx expo install <package-name>   # Preferred for Expo/React Native native modules
```

---

## 5. Verification, Linting & Tests

### Backend
```bash
uv run ruff check .
uv run pytest -v
```

### Frontend
```bash
cd frontend
npm run typecheck
npm run lint
npm test
npx expo config --type public
npx expo export --platform android --output-dir /tmp/dropdate-android-export && rm -rf /tmp/dropdate-android-export
```

---

## 6. Building a Standalone Android `.apk` & Pushing OTA Updates

### Build Standalone `.apk` (First Time or After Native Plugin Changes)
```bash
cd frontend
npx eas-cli build -p android --profile preview      # Internal sideloadable .apk (channel: preview)
npx eas-cli build -p android --profile production   # Production .apk (channel: production)
```

### Push Over-The-Air (OTA) Updates (Notifies Users on App Open)
Before running `eas-cli update`, edit `expo.extra.releaseLabel` and `expo.extra.releaseNotes` in `frontend/app.json` so users see **"What's New"** in the update modal (keep `expo.version` unchanged for JS-only OTAs so existing APKs receive it):
```bash
cd frontend
npx eas-cli update --branch preview --message "Describe your update"
npx eas-cli update --branch production --message "Describe your update"
```
