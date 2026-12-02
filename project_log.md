# Project Log — DropDate

## 2026-12-02 — Milestone 1: Headless FastAPI Backend, Vision Failover, `.ics`, Alembic & Docker/Nginx

### What Changed
- **Project & Env Setup:** Renamed project to `drop-date` in `pyproject.toml` (`requires-python >= 3.12`), removed unused auth deps (`bcrypt`, `pyjwt`, `pydantic[email]`), added `alembic`, `pydantic-settings`, `python-multipart`, `pytest-asyncio`, and `ruff`, and added `.gitignore` + `.env.example`.
- **Core Config, DB, Security & Rate Limiting (`app/core/`):**
  - `config.py`: `Settings` via `pydantic-settings` with `SecretStr` for optional server fallback keys (`ALLOW_SERVER_KEY_FALLBACK=false` by default).
  - `database.py`: Lazy SQLModel engine initialization (`get_engine()`, `get_session()`, `init_db()`).
  - `security.py`: `X-Device-Id` validation for accountless per-device scoping and in-memory `VisionKeys` extraction from `X-Gemini-Key`, `X-OpenAI-Key`, and `X-OpenRouter-Key` with redacted `__repr__`/`__str__`.
  - `rate_limit.py`: `slowapi` limiter keyed by `X-Device-Id` (or remote address fallback).
- **Database & Repository (`app/models/`, `alembic/`, `app/repositories/`):**
  - Unified `CapturedItem` (`items` table) and `ItemType` (`event` | `kill_switch`) with timezone-aware timestamps, proof image path/MIME, and no raw base64 blobs in DB.
  - Alembic setup (`alembic.ini`, `alembic/env.py`, `alembic/versions/0001_create_items_table.py`).
  - `ItemRepository` enforcing `device_id` isolation on all queries and mutations.
- **Schemas & Services (`app/schemas/`, `app/services/`):**
  - `VisionExtractionPayload` + `normalize_extraction` (localizes naive timestamps, normalizes `cancel_url`, and defaults date-only `kill_switch` renewals to `09:00` local time).
  - `ItemResponse`, `ItemListResponse`, `ItemUpdateRequest` (supports explicit `null` clearing and `event <-> kill_switch` date carry-over), and `ApiErrorResponse`.
  - `LocalImageStorageService` (magic-byte sniffing for JPEG/PNG/WebP, size enforcement, path-traversal guard).
  - `ics_service.generate_ics` (RFC 5545 CRLF, text escaping, 75-octet UTF-8 folding, `VALUE=DATE` for all-day events, +1h default end).
  - `FallbackVisionService` (`GeminiAdapter` via `x-goog-api-key` header -> `OpenAIAdapter` -> `OpenRouterAdapter`), failing over only on `429`, `5xx`, or network timeouts/transport errors and never masking `400`/non-retryable errors.
- **API & Infra (`app/routers/`, `app/main.py`, `Dockerfile`, `docker-compose.yml`, `nginx/nginx.conf`):**
  - `GET /api/v1/health`, `POST /api/v1/items/extract` (atomic extract-then-save), `GET/PATCH/DELETE /api/v1/items`, `GET /api/v1/items/{id}/image`, `GET /api/v1/items/{id}/ics`.
  - Updated `Dockerfile`, `docker-compose.yml` (`drop-date` stack with `uploads_data` volume and `prod` Nginx profile), and headless TLS `nginx/nginx.conf`.

### Verification Results
- `uv run ruff check .`: Passed (`All checks passed!`).
- `uv run pytest -v`: 17/17 passed (`test_ics_service.py`, `test_items_api.py`, `test_migrations.py`, `test_vision_failover.py`).
- Live Uvicorn smoke test on `:18080`: `GET /api/v1/health` returned `{"status":"ok","service":"drop-date"}`.
- `docker compose config -q && docker compose --profile prod config -q`: Passed (exit code 0).
- `docker build -t drop-date-backend:dev .`: Built cleanly (`python:3.12-slim` + `uv sync --frozen`).

### Next Steps
- **Milestone 2:** Scaffold and implement the Expo React Native Android app in `frontend/` (device UUID + BYOK `expo-secure-store` Settings, `expo-image-picker` upload flow, Unified Home Feed with filter pills, Generate-Then-Edit card with Event <-> Kill Switch switching, one-tap `.ics` share, Kill Switch 48h `expo-notifications` scheduling, and proof thumbnail zoom).

## 2026-12-02 — Milestone 2: Expo React Native Android App (`frontend/`)

### What Changed
- **Expo Project & Android Config (`frontend/`):**
  - Scaffolded Expo SDK 58 TypeScript app (`strict: true`), installed `expo-secure-store`, `expo-image-picker`, `expo-notifications`, `expo-file-system`, `expo-sharing`, `expo-crypto`, `expo-linking`, `expo-build-properties`, `@react-navigation/native-stack`, `@react-native-community/datetimepicker`, `vitest`, and `eslint`.
  - Configured `app.json` (`com.dropdate.app`, Android notification & gallery permissions, `usesCleartextTraffic: true` via `expo-build-properties`), `eas.json` (`apk` profiles for development/preview/production), and `frontend/.env.example` (`EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:8000`).
- **1:1 Contracts & Services (`frontend/src/types/`, `frontend/src/api/`, `frontend/src/services/`, `frontend/src/utils/`):**
  - `types/api.ts` & `api/validators.ts`: Strict 1:1 TypeScript interfaces and runtime type-guards matching `app/schemas/item.py` (zero `any`).
  - `services/secureStorage.ts`: Hardware-backed `expo-secure-store` persistence for `X-Device-Id`, BYOK Vision keys (`X-Gemini-Key`, `X-OpenAI-Key`, `X-OpenRouter-Key`), server URL override, and scheduled notification IDs.
  - `api/client.ts`: Fetch client for `/api/v1/health`, multipart `/api/v1/items/extract`, `/api/v1/items`, `/ics`, and `/image`.
  - `services/notificationLogic.ts` & `services/notificationService.ts`: 48-hour Kill Switch local alert scheduler (`-48h` when `>48h` remains, urgent `<48h` reminder, automatic cancel/reschedule on edit or `is_canceled`).
  - `services/icsExportService.ts`: Downloads `.ics` via `expo-file-system` (`File` + `Paths.cache`) and opens the native Android share/calendar sheet via `expo-sharing`.
- **UI Screens & Components (`frontend/src/screens/`, `frontend/src/components/`, `frontend/App.tsx`):**
  - `HomeScreen`: Unified feed with `All | Events | Kill Switches` filter pills, Settings indicator, prominent Upload Screenshot FAB, loading overlay, and `ExtractionErrorBanner` (with Retry + Open API Keys).
  - `ItemDetailScreen`: Tap-to-zoom screenshot proof (`ProofZoomModal`), 1-tap `Event <-> Kill Switch` reclassification, inline editors + Android native DateTimePicker, Save Changes, Export `.ics`, Open Cancel Page, and Delete.
  - `SettingsScreen`: Masked BYOK key inputs, `localhost`-blocking server URL override + `Test Connection`, notification permission toggle, and `X-Device-Id` display.

### Verification Results
- `cd frontend && npm run typecheck` (`tsc --noEmit`): Passed (0 errors).
- `cd frontend && npm run lint` (`eslint .`): Passed (0 errors, 0 warnings).
- `cd frontend && npm test` (`vitest run`): 11/11 passed across `validators.test.ts`, `notificationLogic.test.ts`, and `dateUtils.test.ts`.
- `cd frontend && npx expo config --type public`: Passed.
- `cd frontend && npx expo export --platform android`: Bundled 970 modules cleanly (`2.2MB` `.hbc`).
- `uv run ruff check . && uv run pytest -v`: Passed (17/17 backend tests).

### Next Steps
- Start backend (`docker compose up -d` or `uv run uvicorn app.main:app --host 0.0.0.0 --port 8000`) and run `cd frontend && npx expo start --android` for emulator/device testing, or `eas build -p android --profile preview` to produce a sideloadable `.apk`.
