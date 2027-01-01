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

## 2026-12-03 — Device-Only Proof Storage, Quota Reset Countdown & In-App Calendar

### What Changed
- **Device-Only Proof Storage:**
  - Backend: Added Alembic migration `0002_drop_server_image_columns.py` dropping `image_path` and `image_mime_type` from `items`, replaced `LocalImageStorageService` with in-memory `ImageValidationService`, removed `GET /api/v1/items/{id}/image` and `image_url` from `ItemResponse`.
  - Frontend: Added `src/services/localProofStorage.ts` (`saveLocalProof`, `getLocalProofUri`, `deleteLocalProof` under `Paths.document/proofs`), wired `HomeScreen` and `ItemDetailScreen` to save/read/delete screenshots locally so thumbnails and tap-to-zoom never go blank.
- **Quota Reset Time & Live Countdown:**
  - Backend: Added `extract_retry_at` in `app/services/vision/_http.py` parsing `Retry-After`, OpenAI/OpenRouter rate-limit headers, Gemini `error.details[].retryDelay`, and falling back to next midnight Pacific (`America/Los_Angeles`) on Gemini `429`. Surfaced soonest `retry_at` on `AllVisionProvidersFailedError` and `ApiErrorResponse`.
  - Frontend: Updated `types/api.ts`, `api/validators.ts`, `api/client.ts`, and `ExtractionErrorBanner.tsx` to display a live 1-second countdown (`Quota resets in ~Xh Ym (at HH:MM)`) and lock **Retry** until the reset window passes.
- **In-App Month Calendar (`react-native-calendars`):**
  - Added `src/utils/calendarUtils.ts` and a `List | Calendar` toggle in `HomeScreen` rendering a month grid with multi-dot markers (blue = Event, red = active Kill Switch, grey = canceled Kill Switch) and the selected day's items underneath.

### Verification Results
- `uv run ruff check .` & `uv run pytest -v`: 20/20 passed (including `0002` Alembic upgrade/downgrade and quota reset parsers).
- `cd frontend && npm run typecheck && npm run lint && npm test`: Passed (0 errors, 12/12 Vitest tests passed).
- `cd frontend && npx expo export --platform android`: Bundled 1,295 modules cleanly (`2.9MB` `.hbc`).

### Next Steps
- Run `uv run alembic upgrade head` against your local Postgres container, restart `uvicorn`, and reload Expo Go (`r`) to use the new Calendar view, local screenshot proofs, and quota reset countdown.

## 2026-12-03 — Overdue Labels, Custom Recurrence, Manual Entry, Multi-Dot Calendar & Save Navigation

### What Changed
- **Backend (`app/models/`, `alembic/`, `app/schemas/`, `app/services/`, `app/routers/`):**
  - Added `RepeatFrequency` (`none | daily | weekly | monthly | yearly`), `repeat_interval`, and `repeat_until` to `CapturedItem` with Alembic migration `0003_add_recurrence_fields.py` (applied to Postgres).
  - Updated Vision extraction schemas/prompt (`prompts.py`, `schemas/vision.py`) so AI extracts billing/event recurrence from screenshots automatically.
  - Added `POST /api/v1/items` (`create_item_manual`) for creating Events and Kill Switches manually without a screenshot.
  - Added RFC 5545 `RRULE` output (`FREQ=...;INTERVAL=...;UNTIL=...`) in `ics_service.py`.
- **Frontend (`frontend/src/`):**
  - Added **Overdue** amber badge (`ItemCard.tsx`) and amber dot (`#D97706`) to the Calendar legend (`Event`, `Kill Switch`, `Overdue`, `Canceled`).
  - Updated `calendarUtils.ts` to emit **multiple dots per day** when items overlap (up to 5 per day) and project recurring occurrences across any visible month (`onMonthChange`).
  - Hid `All | Events | Kill Switches` filter pills while in Calendar view.
  - Updated `notificationLogic.ts` so recurring Kill Switches schedule 48h alerts for the next upcoming renewal.
  - Added side-by-side **`+ Upload Screenshot`** and **`+ Manual`** bottom buttons (`HomeScreen.tsx`), pre-filling the selected date from Calendar view, plus full Create mode and custom Repeat UI (`None | Daily | Weekly | Monthly | Yearly`, interval, optional end date) in `ItemDetailScreen.tsx`.
  - Auto-navigated back to `Home` immediately after `Save Changes`, `Create Item`, or `Save Settings` (`ItemDetailScreen.tsx`, `SettingsScreen.tsx`).

### Verification Results
- `uv run ruff check .` & `uv run pytest -v`: 22/22 passed.
- `uv run alembic upgrade head`: Postgres migrated to `0003_add_recurrence_fields`.
- `cd frontend && npm run typecheck && npm run lint && npm test`: 0 errors, 13/13 Vitest tests passed.
- `cd frontend && npx expo export --platform android`: Bundled 1,295 modules cleanly (`2.9MB` `.hbc`).

## 2026-12-03 — Camera Capture Option

### What Changed
- Added `CAMERA` Android permission and `cameraPermission` plugin copy in `frontend/app.json`.
- Added `handleTakePhoto` (`ImagePicker.requestCameraPermissionsAsync` + `ImagePicker.launchCameraAsync`) and a **Camera** button in `frontend/src/screens/HomeScreen.tsx` alongside **Upload** and **`+`**; captured photos run through the same extraction pipeline and save locally to `Paths.document/proofs/<itemId>.<ext>` via `saveLocalProof`.

### Verification Results
- `cd frontend && npm run typecheck && npm run lint && npm test && npx expo config --type public`: Passed (0 errors, 13/13 Vitest tests passed).

## 2026-12-03 — Tasks Flow, Capture Chooser & Dual-Tab Calendar

### What Changed
- **Backend (`app/models/`, `alembic/`, `app/schemas/`, `app/services/vision/`, `app/routers/`):**
  - Added `ItemType.TASK` (`"task"`) and `is_completed: bool` on `CapturedItem` with migration `0004_add_task_completed.py` (applied to Postgres).
  - Added `capture_mode` (`"event_or_kill_switch" | "task"`) to `POST /api/v1/items/extract` and `VisionContext` / `prompts.py` so the AI extracts a Task when requested.
  - Updated `POST /api/v1/items` and `PATCH /api/v1/items/{id}` to support `task`, `is_completed`, and 3-way type switching.
- **Frontend (`frontend/src/`):**
  - Updated 1:1 contracts (`types/api.ts`, `api/validators.ts`, `api/client.ts`).
  - Added `buildTaskDaySummaries` in `utils/calendarUtils.ts` with 4 distinct task-day badge colors: **Not Started** (`#7C3AED` purple), **Incomplete** (`#0EA5E9` sky, showing `done/total`), **Overdue** (`#D97706` amber), and **Done** (`#16A34A` green).
  - Updated `HomeScreen.tsx`:
    - List view pills: `Events` | `Tasks` | `Kill Switches`.
    - Calendar view pills: `Events` (Events + Kill Switches multi-dot) | `Tasks` (custom count/progress badge per day, zero overlap with Events).
    - 2-option chooser modal (`Event / Bill` vs `Task`) when tapping **Camera** or **Upload**.
  - Updated `ItemCard.tsx` (1-tap `Done` toggle for Tasks) and `ItemDetailScreen.tsx` (3-way `Event | Task | Kill Switch` selector in Create & Edit modes).

### Verification Results
- `uv run ruff check .` & `uv run pytest -v`: 23/23 passed.
- `uv run alembic upgrade head`: Postgres upgraded to `0004_add_task_completed`.
- `cd frontend && npm run typecheck && npm run lint && npm test`: 0 errors, 14/14 Vitest tests passed.
- `cd frontend && npx expo export --platform android`: Bundled 1,295 modules (`3MB` `.hbc`).

## 2026-12-03 — Dark-Teal Palette & React Bits-Inspired Intro Sequence

### What Changed
- **Theme (`frontend/src/theme/colors.ts`, `frontend/app.json`, all screens/components):**
  - Applied the full 4-color dark-teal palette (`#040D12` background, `#183D3D` surfaces/cards/calendar, `#5C8374` primary buttons/highlight pill, `#93B1A6` accents/subtext/water drop) across `App.tsx`, `HomeScreen.tsx`, `ItemDetailScreen.tsx`, `SettingsScreen.tsx`, `ItemCard.tsx`, `ExtractionErrorBanner.tsx`, `ProofZoomModal.tsx`, and `react-native-calendars`, while keeping distinct semantic status colors for badges and calendar markers.
- **Native React Bits-Inspired Intro (`frontend/src/components/intro/`, `frontend/src/screens/IntroScreen.tsx`):**
  - Installed `react-native-svg` via `npx expo install`.
  - Built `CrystalizedBall.tsx` (counter-rotating organic plasma rings + rising square stardust particles in `#183D3D`/`#5C8374`/`#93B1A6`, crackle energy pulse on tap, falling `#93B1A6` water drop into the center, concentric expanding ripples, and smooth dissolve).
  - Built `RotatingText.tsx` (`Drop` + `#5C8374` highlight pill with staggered per-character vertical slide-up cycling `date!` → `events!` → `tasks!` over 4 seconds).
  - Wired `IntroScreen` as the initial screen in `App.tsx` with smooth fade transition into `Home`.

### Verification Results
- `cd frontend && npm run typecheck && npm run lint && npm test`: 0 errors, 14/14 Vitest tests passed.
- `cd frontend && npx expo config --type public`: Passed.
- `cd frontend && npx expo export --platform android`: Bundled 1,412 modules cleanly (`3.2MB` `.hbc`).

## 2026-12-03 — Home Redesign, Snug RotatingText Intro, Search, Bottom Icon Nav & Connected Task Timeline

### What Changed
- **Backend (`app/models/`, `alembic/`, `app/schemas/`, `app/repositories/`, `app/routers/`):**
  - Added `linked_event_id` (nullable indexed UUID) to `CapturedItem` with Alembic migration `0005_add_linked_event_id.py` (applied to Postgres) and automatic child unlinking when a parent Event is deleted.
- **Intro Polish (`frontend/src/components/intro/RotatingText.tsx`, `frontend/src/screens/IntroScreen.tsx`):**
  - Removed `CrystalizedBall.tsx`; app now launches straight into faster, snug-fitting `RotatingText` (`Drop` + word-hugging `#5C8374` pill cycling `date!` → `events!` → `tasks!` in `2.4s`).
- **Home Redesign & Connected Tasks (`frontend/src/components/`, `frontend/src/screens/`):**
  - Installed `@expo/vector-icons` (`Ionicons`).
  - Added `BottomNavBar.tsx` (floating dark-teal dock with expanding active pill for `Events`, `Tasks`, `Kill Switch`, `Calendar`, and `API Keys` icon).
  - Redesigned `ItemCard.tsx` into compact dark-teal pill cards (circular proof thumbnail/icon left, title/subtitle center, dark time/date pill right, compact action strip below, and category labels in Search mode).
  - Added `TaskTimelineView.tsx`: Event-linked tasks visually branch beneath their parent Event node with `#5C8374`/`#93B1A6` connecting lines, while standalone tasks connect along a vertical glowing node-and-line timeline rail.
  - Updated `HomeScreen.tsx` with top-right **Search** + **`+`** circular buttons, live cross-category Search with `Event`/`Task`/`Kill Switch` labels, and a unified **`+`** bottom sheet (`Event / Bill` vs `Task` + **Camera**, **Upload Screenshot**, **Manual Entry**).
  - Added **Link to Event** pill selector for Tasks in `ItemDetailScreen.tsx`.

### Verification Results
- `uv run ruff check .` & `uv run pytest -v`: 23/23 passed.
- `uv run alembic upgrade head`: Postgres upgraded to `0005_add_linked_event_id`.
- `cd frontend && npm run typecheck && npm run lint && npm test`: 0 errors, 14/14 Vitest tests passed.
- `cd frontend && npx expo export --platform android`: Bundled 1,377 modules (`3.4MB` `.hbc`).

---

## 2026-12-03 — Analytics Dashboard, Swipeable Sectioned Tasks, Lean Search & Intro Join/Split

### What Changed
- **Backend (`task_completions` + `GET /api/v1/analytics`):**
  - Added `TaskCompletion` model (`app/models/completion.py`) and Alembic migration `0006_create_task_completions.py` (applied to PostgreSQL).
  - Auto-records/removes `TaskCompletion` entries when toggling `is_completed` on tasks in `PATCH /api/v1/items/{id}`, and cleans up completions on item deletion.
  - Added `GET /api/v1/analytics?timezone=...` (`app/routers/analytics.py`, `app/schemas/analytics.py`) returning KPIs (`done_today`, `current_streak`, `upcoming_events`, `upcoming_bills`, `active_tasks`, `completed_total`), a 12-week Mon–Sun activity heatmap, and 7-day daily completion bars.
  - Added `event_end >= event_start` validation for `ItemType.TASK` in `app/routers/items.py`.
- **Frontend:**
  - **Intro (`RotatingText.tsx`):** Joined `"Dropdate!"` as a single title on the first frame, then split into `"Drop"` + `"events!"` and `"tasks!"`.
  - **Progress / Analytics Tab (`AnalyticsView.tsx`, `BottomNavBar.tsx`, `HomeScreen.tsx`):** Made `Progress` the default landing tab in the 5-tab bottom dock (`Progress`, `Events`, `Tasks`, `Bills`, `Calendar`), moved **API Keys** to a circular key button in the top header (with coral alert dot when unconfigured), and built a Bklit-UI-styled `react-native-svg` Analytics dashboard (3 KPI cards, 12-week Mon–Sun interactive heatmap with tap-a-day tooltip, 7-day bar chart).
  - **Tasks Redesign (`SwipeableTaskCard.tsx`, `TaskTimelineView.tsx`, `ItemCard.tsx`, `ItemDetailScreen.tsx`):** Added full time-range formatting (`07:00 – 08:30`) and optional task `End Time` picker; grouped active tasks into **Linked to Events**, **Daily**, **Weekly**, **Monthly & Yearly**, and **One-Time** sections; added a dedicated **Done** section; replaced the bulky task switch row with pure-RN horizontal swipe-to-complete (swipe left = Done, swipe right on Done = Undo).
  - **Lean Search Cards (`ItemCard.tsx`, `HomeScreen.tsx`):** Passed `compact={searchOpen}` to hide action strips in Search mode.

### Verification
- `uv run alembic upgrade head` — upgraded to `0006_create_task_completions`
- `uv run ruff check . && uv run pytest -v` — 0 lint errors, 23/23 tests passed
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 TS/ESLint errors, 14/14 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1492 modules)

### Next Steps
- Test live on Android via Expo Go / EAS APK (`uvicorn app.main:app --reload --host 0.0.0.0 --port 8000` + `cd frontend && npx expo start`).

---

## 2026-12-03 — Interactive First-Run App Walkthrough & API Key / Manual Mode Guide

### What Changed
- Added tutorial completion persistence (`getTutorialCompleted` / `setTutorialCompleted`) in `frontend/src/services/secureStorage.ts`.
- Built 5-step interactive coachmark walkthrough in `frontend/src/components/TutorialOverlay.tsx` that previews live tabs (`Progress`, `Tasks`, `Calendar`) and includes a dedicated **AI Keys vs. Manual Mode** step explaining that BYOK AI keys are 100% optional, with direct action buttons to **Set Up API Keys Now** or **Use Manual Mode (No AI Key)**.
- Wired auto-launch on first run in `frontend/src/screens/HomeScreen.tsx` and updated the Manual Entry subtitle when no API key is configured.
- Added an optional/manual-mode clarification note and a **Replay App Tutorial** button in `frontend/src/screens/SettingsScreen.tsx`.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 14/14 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1493 modules)

---

## 2026-12-03 — Multi-Item Vision Extraction, Recurring Task Auto-Reset & SVG Spotlight Tutorial

### What Changed
- **Multi-Item Vision Extraction & Batch Review:**
  - Upgraded Vision schemas and prompts (`app/schemas/vision.py`, `app/services/vision/prompts.py`, `app/services/vision/_http.py`, `gemini_adapter.py`, `openai_adapter.py`, `openrouter_adapter.py`, `fallback_service.py`) to extract `{"items": [...]}` so checklists (e.g., Google Keep) and multi-event schedules split into separate items instead of merging into one note, while recognizing checkbox lists as tasks and inferring per-item repeat frequency.
  - Added `POST /api/v1/items/extract-preview` and `POST /api/v1/items/batch` (`app/routers/items.py`, `app/schemas/item.py`, `app/repositories/item_repository.py`).
  - Built `frontend/src/components/BatchReviewModal.tsx` and wired `HomeScreen.tsx` to route single-item extractions straight to `ItemDetailScreen` and multi-item extractions to the interactive Batch Review modal (checkboxes, inline title edit, quick Type & Repeat cycle chips, "Save Selected (N)").
- **Recurring Task Cycle Auto-Reset:**
  - Added `is_in_same_completion_cycle` and `sync_recurring_task_resets` in `app/repositories/item_repository.py` (invoked on `GET /api/v1/items` and `GET /api/v1/items/{id}`). Daily/Weekly/Monthly/Yearly tasks stay in Done for their current cycle and automatically reappear as Active on the next cycle while preserving all historical `TaskCompletion` rows for Analytics.
- **True SVG Spotlight 6-Step Tutorial:**
  - Upgraded `frontend/src/components/TutorialOverlay.tsx` with `react-native-svg` `<Mask>` cutouts + glowing accent border around exact `measureInWindow` coordinates of the Bottom Dock, `+`, `Key`, `Search`, and `Calendar` card (`statusBarTranslucent` for exact Android alignment).
  - Added a dedicated Calendar walkthrough step (Events multi-dot view vs. Tasks 4-color count badges) and updated the BYOK AI Keys step with transparent, reassuring phrasing alongside Manual Mode.

### Verification
- `uv run ruff check . && uv run pytest -v` — 0 errors, 24/24 tests passed
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 14/14 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1494 modules)

---

## 2026-12-03 — 100% Standalone On-Device Mode (SQLite + Direct BYOK Vision) & OTA Update Prompt

### What Changed
- **Custom DropDate "DD" Calendar Icon:** Generated and exported 1024×1024 `icon.png`, transparent `android-icon-foreground.png`, `#040D12` `android-icon-background.png`, Material You `android-icon-monochrome.png`, `splash-icon.png`, and `favicon.png` in `frontend/assets/`.
- **100% Standalone On-Device Storage & Logic (Zero Server Required):**
  - Installed `expo-sqlite` and built `frontend/src/services/localDb.ts` with local `captured_items` and `task_completions` tables, recurring task cycle auto-reset (`isInSameCompletionCycle`), and 84-day heatmap + 7-day bar analytics.
  - Built `frontend/src/services/localVisionService.ts` for direct on-device BYOK Vision LLM failover (`Gemini -> OpenAI -> OpenRouter`) with multi-item checklist/schedule extraction.
  - Built `frontend/src/services/localIcsService.ts` for on-device RFC 5545 `.ics` export (with `RRULE`, all-day `VALUE=DATE`, and line folding) + unit tests in `frontend/src/__tests__/localIcsService.test.ts`.
  - Updated `frontend/src/api/client.ts` to route all CRUD, analytics, extraction, and `.ics` calls to the on-device services while preserving exact 1:1 contracts.
- **OTA Updates with Launch-Time User Notification:**
  - Installed `expo-updates`, configured `runtimeVersion`, `updates` (`checkAutomatically: "NEVER"`), and EAS channels (`preview`, `production`) in `frontend/app.json` and `frontend/eas.json`.
  - Built `frontend/src/services/updateService.ts` and `frontend/src/components/UpdatePromptModal.tsx`, wired into `frontend/App.tsx` (notifies user on app open with **Update Now / Later**) and `frontend/src/screens/SettingsScreen.tsx` (**Check for App Updates** button, removed obsolete Backend Server URL requirement).
- Updated `runbook.md` with `npx eas-cli update --branch preview|production` commands.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 17/17 Vitest tests passed
- `cd frontend && npx expo config --type public && npx expo export --platform android` — bundled cleanly (1538 modules)

---

## 2026-12-03 — README.md & 10-Second Animated Walkthrough GIF

### What Changed
- Generated a smooth 10-second animated walkthrough GIF (`docs/demo.gif`, 18 fps, 367 KB) showcasing the Intro animation, Progress heatmap/bars, Swipeable Tasks timeline, Calendar, and Multi-Item Batch Review modal.
- Created a concise, human-readable `README.md` displaying the DropDate "DD" logo and demo GIF, outlining features, current limitations (no cloud sync, Android-only / no iOS build yet, `.ics` export vs. OAuth calendar sync, BYOK AI requirement), and self-setup instructions pointing to `runbook.md` (including APK signing / OTA update security boundaries).

---

## 2026-12-03 — Rebranded to Before48: Scheduler (Icon, Intro, Package ID, Docs & Demo GIF)

### What Changed
- Generated a new **Before48** dark-teal Calendar + `"48"` + countdown clock arc icon and exported all 6 PNGs (`icon.png`, `android-icon-foreground.png`, `android-icon-background.png`, `android-icon-monochrome.png`, `splash-icon.png`, `favicon.png`) in `frontend/assets/`.
- Updated `frontend/app.json` (`name: "Before48"`, `scheme: "before48"`, `android.package: "com.before48.scheduler"`, permission prompts) while preserving the linked EAS `projectId`.
- Updated `frontend/src/screens/IntroScreen.tsx` to `"Before48"` → `"Before events!"` → `"Before tasks!"` → `"Before bills!"`.
- Updated all user-facing strings across `HomeScreen.tsx`, `TutorialOverlay.tsx`, `UpdatePromptModal.tsx`, `SettingsScreen.tsx`, `localIcsService.ts`, `localVisionService.ts`, `README.md`, `runbook.md`, and re-rendered `docs/demo.gif`.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test && npx expo config --type public` — 0 errors, 17/17 Vitest tests passed

---

## 2026-12-03 — Portfolio Polish: MIT License, Untracked `.agents`, & Releases README

### What Changed
- Untracked `.agents` from the Git index (`git rm -r --cached .agents`) while keeping local `.agents/` rules intact.
- Added MIT `LICENSE` at repo root.
- Enhanced `README.md` with a **Download Android APK** Releases badge, **Why I Built This** story, **Architecture & Engineering Highlights**, and License link.

---

## 2026-12-03 — Tutorial Step 3 Cleanup, Removed Synthetic GIF & Security Audit

### What Changed
- Removed the two inline choice buttons (`Set Up API Keys Now` / `Continue with Manual Mode`) from Step 3 of `frontend/src/components/TutorialOverlay.tsx` (and cleaned up unused props/handlers in `HomeScreen.tsx`) so it cleanly spotlights the Key icon and keeps the existing explanation intact.
- Deleted the synthetic `docs/demo.gif` and removed it from `README.md` so a genuine phone screen recording can be added once the `.apk` is installed.
- Audited API key handling across `secureStorage.ts`, `localVisionService.ts`, and `app/core/security.py` — confirmed zero hardcoded secrets, zero `console.log()` calls, zero server-side key storage.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 17/17 Vitest tests passed

---

## 2026-12-03 — Gemini 3 Model Fix & Mobile Performance Optimizations

### What Changed
- **Fixed Deprecated Gemini Model Error (`frontend/src/services/localVisionService.ts`):**
  - Updated `GEMINI_MODELS` from deprecated `gemini-2.5-flash` to `["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"]` with `thinkingConfig: { thinkingLevel: "LOW" }`.
  - Added automatic model failover when a model returns `404` or `"no longer available"` / `"deprecated"`, plus `Retry-After` extraction on `429`.
- **Performance Optimizations:**
  - **Android Keystore In-Memory Cache (`secureStorage.ts`):** Cached `deviceId`, `visionKeys`, and `tutorialCompleted` in memory after first read (synced on every write) to eliminate repeated Keystore decryption stalls on screen focus.
  - **Launch Pre-Warming (`IntroScreen.tsx`, `localDb.ts`):** Pre-warms SQLite + SecureStore cache during the intro animation so `HomeScreen` opens immediately.
  - **SQLite Indexes & Query Pruning (`localDb.ts`):** Added indexes on `created_at DESC` and `item_type`, guarded recurring-task reset sync to once per calendar day, and projected only needed columns in `dbGetAnalytics`.
  - **Zero-Flicker Focus & Optimistic Updates (`HomeScreen.tsx`):** Suppressed full-screen loading spinner on return focuses (`hasLoadedOnceRef`), made swipe-to-complete and cancel toggle optimistic (0ms perceived latency), lowered `ImagePicker` quality to `0.65` for 2–3× faster AI uploads, and memoized `AnalyticsView`, `ItemCard`, and `BottomNavBar` with `React.memo`.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 17/17 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1538 modules)

---

## 2026-12-03 — Faster AI Extraction & Missed Tasks (Broken Chain Rail + Done vs. Missed Analytics)

### What Changed
- **AI Extraction Speedups (`frontend/src/services/localVisionService.ts`):**
  - Prioritized `gemini-3.5-flash-lite` first (followed by `gemini-3.6-flash`, `gemini-3.8-flash`) with in-memory `preferredGeminiModel` caching.
  - Added `mediaResolution: "MEDIA_RESOLUTION_MEDIUM"` to Gemini `generationConfig`, trimmed per-model timeout to `18s`, and tightened `SYSTEM_PROMPT`.
- **Missed Tasks Engine (`localDb.ts`, `types/api.ts`, `validators.ts`, `app/schemas/analytics.py`):**
  - Computed per-day missed scheduled tasks across the 84-day heatmap and 7-day bar chart (`missed`), weekly completion rate (`weekly_completion_rate`), `missed_this_week`, and active `missed_task_reasons` (`Missed yesterday`, `Overdue · Nd`, `Missed last week`).
- **Broken-Chain Missed Timeline (`TaskTimelineView.tsx`, `HomeScreen.tsx`):**
  - Added a top **Missed · Broken Chain** section featuring dashed coral vertical rails, hollow `!` alert nodes, broken dash connectors, and per-task missed-reason tags; swiping left repairs the chain into `Done`.
- **Done vs. Missed Analytics (`AnalyticsView.tsx`):**
  - Added coral missed-day dot markers & tooltip counts on the 12-week heatmap, weekly completion rate under Streak and on the Last 7 Days header pill, and upgraded the 7-day chart into a paired **Done vs. Missed** bar chart.

### Verification
- `uv run ruff check . && uv run pytest -v` — 0 errors, 24/24 tests passed
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 17/17 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1538 modules)

---

## 2026-12-03 — Themed Modals & Toasts, Multi-Select Bulk Actions, Custom Kill Switch Timing & Event/Daily Notifications

### What Changed
- **Themed Modals & Toasts (`ConfirmModal.tsx`, `ToastBanner.tsx`):**
  - Replaced all stock Android `Alert.alert` dialogs across `HomeScreen.tsx`, `ItemDetailScreen.tsx`, and `SettingsScreen.tsx` with dark-teal themed `ConfirmModal` dialogs matching the app palette (`#040D12 / #183D3D / #5C8374 / #93B1A6`).
  - Added confirmations for **Save Changes** (edit mode), **Discard Unsaved Changes** (intercepting back navigation when dirty), **Delete Item**, **Bulk Delete**, **Clear Done Tasks**, **Save API Keys**, and **Replay App Tutorial**.
  - Added floating `ToastBanner` with **Undo** support for quick actions (swiping tasks Done, toggling Kill Switch canceled, exporting `.ics`, bulk operations).
- **Multi-Select & Bulk Convenience (`HomeScreen.tsx`, `ItemCard.tsx`, `SwipeableTaskCard.tsx`, `TaskTimelineView.tsx`, `localDb.ts`, `app/routers/items.py`):**
  - Added long-press and header Select icon to enter **Selection Mode** on Events, Tasks, and Kill Switches, with a floating action bar for **Select All / Deselect All**, **Mark Done** (Tasks), and **Delete (N)**.
  - Added a one-tap **Clear Done** button on the Tasks Done section header.
  - Added `dbDeleteItemsBulk` (SQLite) and `POST /api/v1/items/bulk-delete` (FastAPI).
- **Customizable Kill Switch Timing + Daily Task & Event Notifications (`notificationLogic.ts`, `notificationService.ts`, `ItemDetailScreen.tsx`, `0007_add_alert_lead_hours.py`):**
  - Added `alert_lead_hours` (default `48`, up to 90 days) across SQLite (`localDb.ts`), PostgreSQL (`0007_add_alert_lead_hours.py`), and schemas; added preset pills (`24h`, `48h`, `3 Days`, `1 Week`, `2 Weeks`, `1 Month`) + custom days input on Kill Switches.
  - Added **3-day-before Event reminders** (`computeEventReminderSchedule`) and a smart **6:00 PM summary notification** (6 hours before midnight reset) for incomplete Daily Tasks (`computeDailyTasksSummarySchedule` + `syncDailyTasksReminder`).

### Verification
- `uv run alembic upgrade head` — upgraded to `0007_add_alert_lead_hours`
- `uv run ruff check . && uv run pytest -v` — 0 errors, 24/24 tests passed
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1540 modules)

---

## 2026-12-03 — OTA Update "What's New" Release Notes & Metadata

### What Changed
- Added `expo.extra.releaseLabel` and `expo.extra.releaseNotes` in `frontend/app.json` (keeping `expo.version` unchanged for JS-only OTAs so `runtimeVersion` stays compatible with installed APKs).
- Updated `frontend/src/services/updateService.ts` (`UpdateInfo`, `extractUpdateInfo`) to parse `releaseLabel`, `publishedAt`, and `releaseNotes` from `Updates.checkForUpdateAsync()`'s manifest.
- Updated `frontend/src/components/UpdatePromptModal.tsx`, `frontend/App.tsx`, and `frontend/src/screens/SettingsScreen.tsx` to display the release label, publish date, and **"What's New"** bullet list before the user taps **Update Now**.
- Documented the release-notes workflow in `runbook.md`.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed

---

## 2026-12-04 — Broken Chain "Swipe left to confirm" Flow

### What Changed
- Changed **MISSED · BROKEN CHAIN** swipe behavior in `TaskTimelineView.tsx`, `SwipeableTaskCard.tsx`, `HomeScreen.tsx`, and `secureStorage.ts`:
  - Hint now reads **"Swipe left to confirm"** and swiping left reveals a sage **Confirm** backdrop instead of **Done**.
  - Confirming acknowledges the missed cycle for today (persisted per local date in `expo-secure-store`) and moves the task directly into its normal active section (**Daily**, **Weekly**, **Monthly & Yearly**, **One-Time**, or **Linked to Events**) **without** marking it completed yet, with an **Undo** toast.
  - Yesterday's missed analytics history remains intact.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed

---

## 2026-12-04 — Keyboard Visibility Fix, Task-to-Task Branches, Task Deadlines, Focus Timer & Heatmap Day Breakdown

### What Changed
- **Keyboard Visibility (`ItemDetailScreen.tsx`, `SettingsScreen.tsx`, `BatchReviewModal.tsx`):**
  - Wrapped form views in `KeyboardAvoidingView` with `keyboardShouldPersistTaps="handled"` and auto-scroll on Notes focus (`scrollViewRef.scrollToEnd`) so the Android keyboard never covers typed notes.
- **Task-to-Task Linking, Deadlines & Time Limits (`localDb.ts`, `0008_task_parent_deadline_limit.py`, `ItemDetailScreen.tsx`, `TaskTimelineView.tsx`, `ItemCard.tsx`):**
  - Added `linked_task_id`, `deadline_at`, and `time_limit_minutes` across SQLite, PostgreSQL/Alembic (`0008_task_parent_deadline_limit`), Pydantic schemas, and TypeScript types.
  - Tasks can now link to either an **Event** or another **Task**; child tasks render as nested sub-branches under their parent Task in `TaskTimelineView.tsx` (with cycle guards).
  - Added optional **Deadline** picker on Tasks (`Due <date>` chip on cards + 24h local deadline reminder via `computeTaskDeadlineSchedule`).
- **Focus Timer Modal (`FocusTimerModal.tsx`, `notificationService.ts`, `HomeScreen.tsx`):**
  - Added optional **Time Limit** presets (`15m`, `30m`, `45m`, `60m`, `90m`, or custom minutes) on Tasks, a quick-play `30m ▶` button on `ItemCard.tsx`, and a **Start Timer** button in `ItemDetailScreen.tsx`.
  - Built `FocusTimerModal.tsx` with SVG progress ring, wall-clock countdown (survives app background/screen lock + schedules OS alert), Pause/Resume, **Finish Early (Done)**, Stop, and automatic completion at `00:00`.
- **Clickable Heatmap Day Breakdown (`AnalyticsView.tsx`, `localDb.ts`):**
  - Populated `day_details` in `dbGetAnalytics()` and made the `"3 Dec · 5 done · 4 missed"` pill clickable, opening a **Day Breakdown Modal** listing completed and missed items for that date (tapping any row jumps straight to `ItemDetailScreen`).

### Verification
- `uv run ruff check . && uv run pytest -v` — 0 errors, 24/24 tests passed (including `0008` Alembic upgrade/downgrade test)
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed
- `cd frontend && npx expo export --platform android` — bundled cleanly (1541 modules)

---

## 2026-12-04 — Fix All-Day Overdue Bug in `isItemOverdue`

### What Changed
- Fixed `isItemOverdue` in `frontend/src/utils/calendarUtils.ts` so **All-Day / Date Only** tasks, events, and kill switches stay active until `23:59:59` local time (instead of turning Overdue mid-day based on their hidden clock timestamp), and timed tasks respect `deadline_at` and `event_end` before marking Overdue.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed

---

## 2026-12-04 — Streamlined Task Form (Zero-Overlap Timing Modes)

### What Changed
- Refactored the Task form in `frontend/src/screens/ItemDetailScreen.tsx`:
  - Replaced the separate `All-Day` switch + stacked `End Time` + `Time Limit` sections with a single 3-pill **Timing** selector: **`Any Time`** (date only), **`Time Block`** (Start + optional End time), and **`Focus Timer`** (Time Limit presets + custom minutes + Start Timer).
  - Hid **Deadline** on recurring tasks (`repeatFrequency !== "none"`) so recurring tasks use **Start Date** + **Repeat End Date** cleanly without overlapping with Deadline; kept **Deadline (Optional · One-Time)** for one-time tasks.

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed

---

## 2026-12-04 — Fix Tree-Branch Line Alignment for Connected Tasks & Events

### What Changed
- Fixed branch geometry in `frontend/src/components/TaskTimelineView.tsx`:
  - Added continuous left trunk pass-through (`subBranchRow`) alongside nested Task → Task sub-branches so the main vertical rail never breaks between sibling tasks.
  - Extended the first child's top stem (`railLineTopAttached`) so sub-tasks attach flush to the bottom of their parent card with zero floating gap.
  - Aligned Event → Task child rails (`eventChildrenWrap`, `marginLeft: 15`) directly under the center of the Event icon circle (`x = 26px`).

### Verification
- `cd frontend && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 Vitest tests passed

---

## 2026-12-04 — Monorepo Restructure (`apps/mobile` + `apps/api`) & Low-RAM Persistent Focus Timer

### What Changed
- **Monorepo Layout:**
  - Moved `frontend/` → `apps/mobile/` and backend (`app/`, `tests/`, `alembic/`, `alembic.ini`, `pyproject.toml`, `uv.lock`, `Dockerfile`, `nginx/`) → `apps/api/`.
  - Removed stale root `.venv`, `.pytest_cache`, `.ruff_cache`, `uploads` and created clean `apps/api/.venv` via `uv sync`.
  - Updated `docker-compose.yml`, `.gitignore`, `README.md`, and `runbook.md` for `apps/mobile/` and `apps/api/` (ready for Phase 2 User Accounts + Multi-Device Cloud Sync later).
- **Persistent Focus Timer + Sticky Android Notification Drawer:**
  - Added `ActiveFocusTimer` persistence (`getActiveFocusTimer` / `saveActiveFocusTimer`) in `apps/mobile/src/services/secureStorage.ts` so active timers survive app backgrounding and Android low-RAM kills.
  - Added silent ongoing Android notification channel (`focus-timer-ongoing`) and `showOngoingFocusTimerNotification` / `dismissOngoingFocusTimerNotification` in `apps/mobile/src/services/notificationService.ts` (`sticky: true`, `autoDismiss: false`, shows end time in notification drawer, tap returns to timer).
  - Updated `FocusTimerModal.tsx` to hydrate from persisted timer state, keep running on minimize (`chevron-down` / hardware back), and clear on Stop / Finish Early / Auto-Finish.
  - Updated `HomeScreen.tsx` and `App.tsx` to auto-complete timers that expired while killed in background, display a live floating **Focusing / Paused** timer bar at the top of `HomeScreen`, and route ongoing notification taps back to `Home`.

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 24/24 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 passed
- `docker compose config -q && docker compose --profile prod config -q` — OK

---

## 2026-12-04 — Phase 2: Optional User Accounts + Multi-Device Cloud Sync (v1.0.6 OTA Prep)

### What Changed
- **Backend (`apps/api/`):**
  - Added `User` model (`app/models/user.py`), `user_id` & `deleted_at` tombstones on `CapturedItem` (`app/models/item.py`), `user_id` on `TaskCompletion` (`app/models/completion.py`), and Alembic migration `0009_add_users_and_cloud_sync.py`.
  - Built stdlib PBKDF2-HMAC-SHA256 password hashing + HS256 JWT auth (`app/core/auth.py`, `app/schemas/auth.py`, `app/routers/auth.py`: `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me`).
  - Built bidirectional multi-device sync (`app/schemas/sync.py`, `app/routers/sync.py`: `POST /api/v1/sync`) using `updated_at` last-write-wins, deletion tombstones, and completion history union.
  - Added `JWT_SECRET` / `JWT_EXPIRE_DAYS` to `app/core/config.py` and `.env.example`, and unit tests in `tests/test_auth_and_sync.py`.
- **Mobile (`apps/mobile/`):**
  - Added `deleted_items` tombstone table, `dbExportSyncSnapshot`, and `dbApplySyncSnapshot` in `src/services/localDb.ts`.
  - Added encrypted `CloudAuthSession` storage in `src/services/secureStorage.ts` and `src/services/syncService.ts`.
  - Added optional **Cloud Account & Multi-Device Sync** UI in `src/screens/SettingsScreen.tsx` (Sign In / Create Account / Sync Now / Sign Out; AI keys stay strictly on-device) and background pull-to-refresh sync in `src/screens/HomeScreen.tsx`.
  - Bumped `apps/mobile/app.json` `expo.extra.releaseLabel` to `v1.0.6` with user-facing `releaseNotes` (keeping `expo.version` unchanged for OTA compatibility).

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 26/26 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 21/21 passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly


---

## 2026-12-04 — Render + Neon Free Cloud Deployment & Strong Password Safeguards

### What Changed
- **Render + Neon Free Cloud Sync Deployment:**
  - Added root `render.yaml` Blueprint (`type: web`, `runtime: docker`, `plan: free`, `rootDir: apps/api`, `healthCheckPath: /api/v1/health`, auto-generated `JWT_SECRET`, `DATABASE_URL` prompt).
  - Updated `apps/api/Dockerfile` to bind Uvicorn to `${PORT:-8000}` after running `alembic upgrade head`.
  - Added `normalize_database_url()` in `apps/api/app/core/database.py` (shared with `apps/api/alembic/env.py`) to normalize `postgres://` / `postgresql://` URLs to `postgresql+psycopg://` and enabled `pool_pre_ping=True` + `pool_recycle=300` for Neon serverless auto-suspend resilience.
  - Documented the step-by-step Render + Neon setup in `runbook.md`.
- **Account Creation Password Safeguards (1:1 Backend + Mobile):**
  - Backend (`apps/api/app/schemas/auth.py`, `apps/api/app/routers/auth.py`): Added `RegisterRequest` enforcing ≥8 characters, uppercase, lowercase, number, and special character on `POST /api/v1/auth/register`.
  - Mobile (`apps/mobile/src/utils/passwordUtils.ts`, `apps/mobile/src/screens/SettingsScreen.tsx`, `apps/mobile/src/services/syncService.ts`): Added live 5-rule password strength checklist, **Confirm Password** input with instant match feedback, Show/Hide password toggle, and Pydantic 422 array error parsing.
  - Added unit tests in `apps/api/tests/test_auth_and_sync.py` and `apps/mobile/src/utils/__tests__/passwordUtils.test.ts`.

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 28/28 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 passed

---

## 2026-12-04 — Hosted Render Cloud Sync Default & OTA Prep (`v1.0.7`)

### What Changed
- Pointed `DEFAULT_API_BASE_URL` in `apps/mobile/src/services/secureStorage.ts` to the live Render + Neon backend (`https://before48-api.onrender.com`).
- Tucked the `Sync Server URL` input behind a collapsible **Advanced: Custom Sync Server** toggle in `apps/mobile/src/screens/SettingsScreen.tsx` and added a cold-start hint while connecting.
- Bumped `apps/mobile/app.json` `expo.extra.releaseLabel` to `v1.0.7` with user-facing release notes (keeping `expo.version: "1.0.0"` unchanged for JS-only OTA compatibility).

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)

---

## 2026-12-05 — Done Section Sub-Task Nesting & Soft-Delete Analytics Preservation

### What Changed
- **Nested Sub-Tasks in Done Section (`apps/mobile/src/components/TaskTimelineView.tsx`):**
  - Added `doneChildrenByTaskId` so when both a parent task and its connected sub-task(s) are marked **Done**, they preserve the exact same indented tree-branch appearance in the **Done** section as when active (and `Done (N)` / `Clear Done` include all nested done tasks).
- **Preserve Historical Analytics When Deleting Tasks (`apps/mobile/src/services/localDb.ts`, `AnalyticsView.tsx`, `types/api.ts`):**
  - Added soft-delete (`deleted_at`) on `captured_items` so deleting a task removes it from all active lists/calendar/sync while keeping its historical `task_completions` and strictly past missed days intact in the 12-week Heatmap, 7-day bar chart, and Day Breakdown modal (stopping missed tracking on the deletion date).
  - Updated the Day Breakdown modal in `AnalyticsView.tsx` to label archived rows with a `"Deleted"` tag instead of a clickable chevron.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed


---

## 2026-12-06 — Responsive Progress UI, Automatic Multi-Device Cloud Sync, and Red Missed-Intensity Heatmap

### What Changed
- **Responsive Analytics Layout (`apps/mobile/src/components/AnalyticsView.tsx`):**
  - Switched Heatmap cell sizing and 7-day Bar Chart width to dynamic `useWindowDimensions()` calculations so charts scale cleanly on compact Android screens.
  - Added `minWidth: 0`, `overflow: "hidden"`, `numberOfLines={1}`, and `adjustsFontSizeToFit` on KPI card labels/values/subtitles so `"Done Today"`, `"Streak"`, and `"Upcoming"` never clip or overflow on narrower phones or larger system font scales.
- **Full-Box Red Missed-Intensity Heatmap (`apps/mobile/src/components/AnalyticsView.tsx`):**
  - Replaced the small missed corner dot with a 4-level crimson/red intensity scale (`MISSED_COLORS`: `1`, `2`, `3–4`, `5+` missed) that fills the entire heatmap square whenever `day.missed > 0` (opposite of GitHub: more missed = brighter red), while keeping the 5-level teal scale when `day.missed === 0`.
  - Updated the Heatmap legend to show both **Missed** (red scale) and **Done** (teal scale) with responsive wrapping.
- **Automatic Multi-Device Cloud Sync (`apps/mobile/src/services/syncService.ts`, `localDb.ts`, `api/client.ts`, `screens/HomeScreen.tsx`, `apps/api/app/routers/sync.py`):**
  - Added `inFlightSync` serialization lock and `triggerBackgroundCloudSync()` in `syncService.ts` to prevent overlapping SQLite transaction races.
  - Wired automatic background cloud push after every create, batch create, edit, complete, and delete mutation in `apps/mobile/src/api/client.ts`.
  - Wired automatic background cloud pull on app launch and whenever `AppState` returns to `"active"` in `apps/mobile/src/screens/HomeScreen.tsx` so other signed-in phones refresh automatically without manual pull-to-refresh or Settings → Sync Now.
  - Explicitly set `deleted_at = NULL` for active remote items in `dbApplySyncSnapshot` (`localDb.ts`) and preserved `TaskCompletion` history on soft-deleted tombstones in `apps/api/app/routers/sync.py`.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 28/28 pytest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-06 — Test Key & Detect Models, Consistent 12-Hour AM/PM Time, and Unsaved Changes Confirmation

### What Changed
- **Test Keys & Detect Models (`apps/mobile/src/services/localVisionService.ts`, `apps/mobile/src/screens/SettingsScreen.tsx`):**
  - Added `testVisionApiKeys()` to test Gemini, OpenAI, and OpenRouter keys directly on-device, detect available vision-capable models (`gemini-2.5-flash-lite` / `gemini-2.5-flash` / `gpt-4o-mini` / etc.), and auto-select the detected best model for extraction.
  - Added a **"Test Keys & Detect Models"** button and per-provider status/model cards in `SettingsScreen.tsx`.
- **Consistent 12-Hour AM/PM Time Formatting (`dateUtils.ts`, `ItemCard.tsx`, `ItemDetailScreen.tsx`, `SettingsScreen.tsx`, `notificationService.ts`, `ExtractionErrorBanner.tsx`):**
  - Added `formatTime12h` and `formatDateTime12h` in `apps/mobile/src/utils/dateUtils.ts` with `hour12: true` and updated `formatCardDateTime` plus every card, edit screen, reminder preview, focus timer notification, quota reset label, and last-synced timestamp so AM/PM is shown consistently everywhere (no 24-hour military time).
- **Confirm Discard Changes Modals (`ItemDetailScreen.tsx`, `SettingsScreen.tsx`, `BatchReviewModal.tsx`):**
  - Fixed `isDirty` in `ItemDetailScreen.tsx` to track all date/time edits (`eventStart`, `eventEnd`, `chargeDate`, `deadlineAt`, `repeatUntil`), `taskTimingMode`, and create-mode fields using epoch-second comparison so leaving any edited Event, Task, or Kill Switch always triggers the **"Discard Unsaved Changes?"** modal.
  - Added `beforeRemove` discard confirmation in `SettingsScreen.tsx` when leaving with unsaved API key edits, and a **"Discard Extracted Items?"** modal in `BatchReviewModal.tsx` when canceling/backing out of extracted drafts.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-06 — Remove Top Checkbox Header Icon & Fix Responsive Button/Header Alignment

### What Changed
- **Header Cleanup & Responsive Title (`apps/mobile/src/screens/HomeScreen.tsx`):**
  - Removed the redundant top header checkbox icon button (users can still long-press any card to enter multi-select mode).
  - Hardened `header` (`gap: 10`), `headerTitle` (`flex: 1`, `minWidth: 0`, `numberOfLines={1}`, `adjustsFontSizeToFit`), and `headerIcons` (`flexShrink: 0`) so longer titles like `"Kill Switches"` never collide with the header icons on compact screens.
- **Settings Button Alignment (`apps/mobile/src/screens/SettingsScreen.tsx`):**
  - Stacked **Save API Keys** and **Test Keys & Detect Models** cleanly as full-width buttons (`minHeight: 46`, `justifyContent: "center"`, `paddingHorizontal: 14`, `flexShrink: 1` on text) so the flask icon and button labels stay centered and never overflow on any screen width.
  - Applied the same vertical centering and single-line font scaling to **Sync Now** / **Sign Out** and `enableBtn`.
- **Cross-Screen Modal Button Audit (`ConfirmModal.tsx`, `BatchReviewModal.tsx`):**
  - Added `justifyContent: "center"`, `minHeight`, `paddingHorizontal`, and `textAlign: "center"` (plus `adjustsFontSizeToFit` on `ConfirmModal`) so side-by-side modal buttons stay aligned across all screen sizes and font scales.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-08 — Recently Deleted & 1-Tap Restore

### What Changed
- **SQLite Restore Queries (`apps/mobile/src/services/localDb.ts`, `apps/mobile/src/api/client.ts`):**
  - Added `DeletedItemRecord`, `dbListDeletedItems()`, `dbRestoreItem()`, and `dbRestoreItemsBulk()` to list soft-deleted rows (`deleted_at IS NOT NULL`) and restore them by clearing `deleted_at`, removing pending tombstones from `deleted_items`, and bumping `updated_at` so cloud sync cleanly resurrects them on the server.
  - Exported `listDeletedItems`, `restoreItem`, and `restoreItemsBulk` in `client.ts` with automatic background cloud sync.
- **Settings UI (`apps/mobile/src/screens/SettingsScreen.tsx`):**
  - Added a collapsible **Recently Deleted** section below Cloud Account & Multi-Device Sync with **View Deleted (N)**, **Restore All** (with confirmation modal), and per-item **Restore** buttons showing item type, title, and deletion timestamp in 12-hour AM/PM format.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-09 — Event "Attended / Happened" Confirmation, Calendar History, and Progress Tracking

### What Changed
- **Confirm "Attended" Toggle (`ItemCard.tsx`, `ItemDetailScreen.tsx`, `notificationLogic.ts`):**
  - Added a **Happened / Attended** switch alongside **Export `.ics`** on Event cards (with a green `Attended` chip and muted styling when confirmed) and a **Mark Attended (Happened)** switch in `ItemDetailScreen.tsx`.
  - Updated `computeEventReminderSchedule` so attended events cancel any pending reminder notification.
- **Calendar History & Past / Attended Section (`HomeScreen.tsx`, `calendarUtils.ts`):**
  - Marked attended events as non-overdue with a green dot (`TASK_DONE_COLOR`) on their Calendar date and added `Attended` to the Calendar Events legend.
  - Split the Events tab into active upcoming events on top and a collapsible **Past / Attended (N)** history section at the bottom, with Undo toast support.
- **Progress Heatmap & Analytics (`localDb.ts`):**
  - Logged attended events to `task_completions` on the event's local date so confirmed events appear in the 12-week Progress heatmap and Day Breakdown history, and excluded attended events from the Upcoming count.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-09 — Fix Sync Overwrite Race, Day-0 Recurring Missed Bug, Heatmap Mismatch, One-Time Done Section, and Sub-Task Date Cap

### What Changed
- **Sync Overwrite Race Fix (`apps/mobile/src/services/localDb.ts`, `syncService.ts`):**
  - Updated `dbApplySyncSnapshot` to compare `local.updated_at > remote.updated_at` before replacing local rows so stale in-flight sync snapshots can never revert a fresh local swipe/edit back to undone, and only clear `deleted_items` IDs acknowledged by that sync.
  - Added queued `pendingBackgroundSync` follow-up in `triggerBackgroundCloudSync` so mutations made while a sync is in-flight automatically push right after it finishes.
- **Weekly / Monthly / Yearly Day-0 Missed Fix (`apps/mobile/src/services/localDb.ts`):**
  - Required a full cycle to pass (`delta >= 7 * interval`, `monthDiff >= interval`, `yearDiff >= interval`) with 0 completions in that cycle before marking a recurring task as Missed (never Day 0).
- **Heatmap vs. Actual Done Sync (`apps/mobile/src/services/localDb.ts`):**
  - Logged `task_completions` when creating already-completed tasks/events, cleared completion rows when un-completing one-time tasks, and ignored orphan completion rows in `countsByDate` so Heatmap counts match `day_details.done` 1:1.
- **Separate `Done · Today` vs. Collapsible `One-Time Done` (`apps/mobile/src/components/TaskTimelineView.tsx`):**
  - Kept completed recurring tasks in **`Done · Today`** (resets next cycle, no destructive Clear Done button) and added a collapsible **`One-Time Done (N)`** section below it with an optional Clear button that only clears one-time completed tasks.
- **Sub-Task Date Ceiling Under One-Time Parent Tasks (`apps/mobile/src/screens/ItemDetailScreen.tsx`):**
  - Computed `oneTimeParentCeiling` (parent's Deadline if set, else Scheduled Date), auto-clamped sub-task dates on parent selection, set `DateTimePicker` `maximumDate`, added an inline cap hint, and enforced validation on Save.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-09 — Flip Task Swipe Direction to Left-to-Right (Swipe Right = Done)

### What Changed
- Updated `SwipeableTaskCard.tsx`, `TaskTimelineView.tsx`, `TutorialOverlay.tsx`, and `README.md` so swiping **left-to-right (swipe right)** marks active tasks Done / confirms Missed tasks (revealing the green backdrop on the left), and swiping **right-to-left (swipe left)** undoes completed tasks (revealing Undo on the right).

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed


---

## 2026-12-10 — Restyle App Theme to Black / Espresso / Umber / Parchment Palette

### What Changed
- Updated `apps/mobile/src/theme/colors.ts` to the new 4-color palette: `#000000` (bg), `#1F150C` (surface), `#412D15` (primary), `#E1DCC9` (accent), plus harmonized warm derived tokens (`#120B06`, `#2E2012`, `#3A2817`, `#F5F2E8`, `#9C8F7A`).
- Replaced all hardcoded legacy dark-teal colors and modal scrims across `HomeScreen.tsx`, `ItemDetailScreen.tsx`, `SettingsScreen.tsx`, `AnalyticsView.tsx` (including a warm 5-step espresso-to-parchment Done heatmap scale), `ProofZoomModal.tsx`, `ExtractionErrorBanner.tsx`, `TutorialOverlay.tsx`, `ConfirmModal.tsx`, `FocusTimerModal.tsx`, `UpdatePromptModal.tsx`, `BatchReviewModal.tsx`, `ItemCard.tsx`, `calendarUtils.ts`, and `notificationService.ts` (verified zero leftover teal hex codes).

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-10 — Recolor App Logo Assets & README Badges to Espresso Palette

### What Changed
- Recolored `icon.png`, `android-icon-foreground.png`, `android-icon-background.png`, `splash-icon.png`, and `favicon.png` under `apps/mobile/assets/` to the Black (`#000000`) / Espresso (`#1F150C`) / Umber (`#412D15`) / Parchment (`#E1DCC9`) palette while preserving crisp edges and alpha transparency.
- Updated `apps/mobile/app.json` `adaptiveIcon.backgroundColor` to `#000000` and updated the Shields.io badge colors in `README.md` (`412D15` / `1F150C` with `E1DCC9` Android logo) to match the recolored `icon.png`.


---

## 2026-12-11 — Show Tree-Branch Lines Only for Explicitly Linked Tasks & Events

### What Changed
- Updated `apps/mobile/src/components/TaskTimelineView.tsx`:
  - Standalone tasks (across `Missed`, `Daily`, `Weekly`, `Monthly & Yearly`, `One-Time`, `Done · Today`, and `One-Time Done`) now render as clean full-width swipeable cards with no vertical connecting rail or dots.
  - Parent tasks with linked sub-tasks now sit full-width (matching Event parent cards), with tree-branch rails, nodes, and connectors appearing exclusively for explicitly linked children (`Event → Tasks` and `Parent Task → Sub-Tasks`).

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 23/23 Vitest tests passed


---

## 2026-12-13 — Next-Day 9:00 AM "Missed Yesterday" Recap Notification for Tasks & Events

### What Changed
- Added `computeMissedRecapSchedule()` in `apps/mobile/src/services/notificationLogic.ts` to detect incomplete tasks due today (one-time, daily, and cycle-boundary weekly/monthly/yearly tasks—never flagging brand-new habits on Day 0) and un-attended events happening today, scheduling a single 9:00 AM recap for tomorrow.
- Added the `missed-recap` Android notification channel (`Missed Yesterday Recap (9:00 AM)`), `syncMissedRecapReminder()`, and `syncSummaryReminders()` in `apps/mobile/src/services/notificationService.ts`.
- Wired `syncSummaryReminders` into `HomeScreen.tsx` (on feed load and every completion toggle, so completing a task or marking an event Attended before midnight removes it from tomorrow's recap) and updated the Alerts & Reminders description in `SettingsScreen.tsx`.
- Added unit tests for `computeMissedRecapSchedule` in `apps/mobile/src/__tests__/notificationLogic.test.ts`.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 25/25 Vitest tests passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-13 — Heatmap Red Only on Zero-Done Missed Days & Dark-Brown-to-White Done Scale

### What Changed
- Updated `apps/mobile/src/components/AnalyticsView.tsx`:
  - Changed the heatmap cell rule so a square only turns red when `day.missed > 0 && day.count === 0` (the user missed items and completed nothing at all that day).
  - Whenever `day.count > 0`, the square uses the gradual Done scale from dark brown (`#2F1E0E`) through warm brown (`#54391C`) and light tan (`#A38B69`) up to white (`#FFFFFF`) based on completion count.

### Verification
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 25/25 Vitest tests passed


---

## 2026-12-17 — Brevo 6-Digit Email Verification (OTP) for Cloud Sync Accounts

### What Changed
- **Backend (`apps/api/`):**
  - Added `email_verified`, `verification_code_hash`, `verification_expires_at`, and `verification_sent_at` on `User` (`app/models/user.py`) with Alembic migration `0010_add_email_verification.py` (backfilling existing accounts as `email_verified = true`).
  - Added `app/services/email_service.py` using Brevo's HTTPS API (`https://api.brevo.com/v3/smtp/email`), HMAC-SHA256 OTP hashing, 10-minute code expiry, and 60-second resend cooldown.
  - Updated `app/routers/auth.py` & `app/schemas/auth.py` with `POST /api/v1/auth/verify-email`, `POST /api/v1/auth/resend-verification`, OTP-gated `/register` and `/login` when `BREVO_API_KEY` is configured (auto-verifying local/self-hosted signups when Brevo is unset), and added `test_email_verification_with_brevo_otp` in `tests/test_auth_and_sync.py`.
  - Documented `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, and `BREVO_SENDER_NAME` in `app/core/config.py`, `.env.example`, `render.yaml`, and `runbook.md`.
- **Mobile (`apps/mobile/`):**
  - Updated `src/services/syncService.ts` (`verifyCloudEmailOtp`, `resendCloudVerificationOtp`, and `verification_required` handling in register/login).
  - Updated `src/screens/SettingsScreen.tsx` with an inline **Verify your email** 6-digit OTP step, **Verify & Sync**, **Resend Code** (with live 60s countdown), and **Back / Change Email**.

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 29/29 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 25/25 passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1544 modules)


---

## 2026-12-19 — Forgot Password OTP, Move to Today, Timestamped Tombstones, Delta Sync & Offline Backup

### What Changed
- **Forgot Password via Brevo 6-Digit OTP (`apps/api/` + `apps/mobile/`):**
  - Added `reset_code_hash`, `reset_expires_at`, and `reset_sent_at` on `User` (`app/models/user.py`) and Alembic migration `0011_add_password_reset_fields.py`.
  - Added `send_password_reset_email()` (`app/services/email_service.py`) and `POST /api/v1/auth/forgot-password` + `POST /api/v1/auth/reset-password` (`app/routers/auth.py`, `app/schemas/auth.py`).
  - Added `requestPasswordResetOtp()` / `confirmPasswordReset()` (`syncService.ts`) and an inline **Forgot Password?** reset flow with 5-rule strength checklist and 60s resend cooldown in `SettingsScreen.tsx`.
- **1-Tap "Move to Today" on Overdue One-Time Tasks (`TaskTimelineView.tsx`, `HomeScreen.tsx`):**
  - Added a **Move to Today** pill next to the missed reason on overdue One-Time tasks while keeping the swipe-right **Confirm** gesture intact; preserves time-of-day, shifts duration/past deadlines, resyncs notifications/analytics, and supports Undo toast.
- **Timestamped Deletion Tombstones & Incremental Delta Sync (`sync.py`, `localDb.ts`, `syncService.ts`):**
  - Added `deleted_items: [{ id, deleted_at }]` alongside backwards-compatible `deleted_item_ids`; stale deletions older than an item's `updated_at` can no longer overwrite newer edits on either server or client.
  - Added optional `since` parameter to `POST /api/v1/sync` and `dbExportSyncSnapshot(since)` so subsequent syncs only exchange changed rows and completions.
- **Offline Backup Export / Import (`.json`) (`backupService.ts`, `SettingsScreen.tsx`):**
  - Added OTA-friendly **Export `.json`** (using `expo-file-system` + `expo-sharing`) and **Import Backup** (paste-JSON merge modal reusing last-write-wins logic).

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 31/31 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 25/25 passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1545 modules)


---

## 2026-12-20 — Full-Project Bug & Security Audit

### Bugs Found & Fixed
1. **Critical Auth Bypass (`apps/api/app/routers/auth.py`):**
   - `POST /api/v1/auth/verify-email` previously minted and returned a valid JWT access token whenever `user.email_verified` was already `True`, allowing anyone who knew a verified email to obtain a token without a password or OTP. Fixed to return `400 Bad Request` (`"This email is already verified. Please sign in with your password."`).
2. **Sync Schema Mismatch (`apps/api/app/schemas/sync.py`):**
   - `SyncItemPayload.alert_lead_hours` was capped at `le=720` (30 days) while `ItemCreateRequest` and mobile `localDb.ts` allowed `le=2160` (90 days), which would fail Cloud Sync with HTTP 422 for any Kill Switch with a >30-day lead time. Aligned to `le=2160`.
3. **Stale Event Completion Rows (`apps/mobile/src/services/localDb.ts`):**
   - `dbUpdateItem` deleted event completion rows using `updated.event_start` instead of `current.event_start` when un-completing an event whose date was also edited, and left orphaned rows when rescheduling an already-completed event. Fixed both paths cleanly.
4. **Delta Sync Clock-Skew Gap (`apps/mobile/src/services/localDb.ts`):**
   - Added a 2-minute idempotent overlap window when querying changed local items/completions since `lastSyncedAt` so minor phone/server clock skew never skips pushing newly created items.
5. **Tombstone `updated_at` Regression (`apps/mobile/src/services/localDb.ts`):**
   - Guarded tombstone `updated_at` updates with `CASE WHEN deleted_at IS NULL OR ? > updated_at THEN ? ELSE updated_at END` so timestamps remain strictly monotonic.
- Added regression assertions for the auth bypass and `alert_lead_hours=1440` sync parity in `apps/api/tests/test_auth_and_sync.py`.

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 31/31 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 25/25 passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1545 modules)
- `docker compose config -q && docker compose --profile prod config -q` — OK
- Hygiene scan: zero `console.log`, zero `debugger`, zero `: any` / `as any` in mobile, zero `print()` in API


---

## 2026-12-21 — Performance & Infrastructure Optimization Pass

### What Changed
- **Backend (`apps/api/`):**
  - Added `GZipMiddleware(minimum_size=512)` in `app/main.py` to compress sync and API JSON responses over mobile networks.
  - Added composite PostgreSQL indexes (`0012_add_sync_indexes.py`) on `items(user_id, updated_at)`, `items(user_id, deleted_at)`, and `task_completions(user_id, completed_at)` for fast delta sync queries.
  - Replaced per-request `httpx.post(...)` in `app/services/email_service.py` with a pooled keep-alive `httpx.Client` to reuse TLS connections across Brevo OTP requests.
- **Mobile (`apps/mobile/`):**
  - Added SQLite indexes (`idx_items_updated_at`, `idx_items_deleted_at`, `idx_completions_completed_at`) after column migrations in `src/services/localDb.ts`.
  - Memoized all `TaskTimelineView` callbacks in `src/screens/HomeScreen.tsx` so `React.memo(TaskTimelineView)` actually skips re-rendering during every-second Focus Timer ticks.
  - Added `FlatList` virtualization tuning (`initialNumToRender={10}`, `maxToRenderPerBatch={8}`, `windowSize={7}`, `removeClippedSubviews`) in `src/screens/HomeScreen.tsx`.

### Verification
- `cd apps/api && uv run ruff check . && uv run pytest -v` — 0 errors, 31/31 passed
- `cd apps/mobile && npm run typecheck && npm run lint && npm test` — 0 errors, 25/25 passed
- `cd apps/mobile && npx expo export --platform android` — bundled cleanly (1545 modules)

## 2026-12-21 — Fix Task Card Green Edge Bleed, Notification Reliability & Kill Switch "Mark Paid"
- **Changes:**
  - **Green edge bleed removed (`SwipeableTaskCard.tsx`):** Faded the swipe backdrop via `Animated.View` opacity interpolated from `translateX` (`0` at rest → `1` once dragged) with `pointerEvents="none"` so zero green pixels bleed behind rounded card borders on Android.
  - **Kill Switch & Event notification reliability (`notificationService.ts`, `notificationLogic.ts`, `calendarUtils.ts`):**
    - Upgraded `event-reminders` and `daily-task-reminders` Android channels to `AndroidImportance.HIGH` with vibration pattern and set `priority: AndroidNotificationPriority.HIGH` on scheduled Kill Switch, Event, and Deadline alerts so they display heads-up banners instead of silently dropping into the shade.
    - Added `syncAllScheduledItemNotifications(items)` inside `syncSummaryReminders(items)` to silently reconcile missing OS alarms (from Cloud Sync, backups, or OS alarm drops) and cancel stale ones without prompting permissions.
    - Excluded paid (`is_completed`) Kill Switches from both `computeKillSwitchSchedule` and `isItemOverdue`.
  - **Kill Switch "Mark Paid" flow (`ItemCard.tsx`, `HomeScreen.tsx`, `ItemDetailScreen.tsx`):**
    - Added a **Mark Paid** button on one-time Kill Switches and **Paid (Next Cycle)** on recurring ones (advances `charge_date` by one recurrence interval and reschedules the next alert, with Undo toast).
    - Added a green **Paid** badge and collapsible **Paid** section on the Kill Switches tab, plus a **Mark Paid** toggle for one-time Kill Switches in `ItemDetailScreen`.
- **Files:** `apps/mobile/src/components/SwipeableTaskCard.tsx`, `apps/mobile/src/components/ItemCard.tsx`, `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/screens/ItemDetailScreen.tsx`, `apps/mobile/src/services/notificationService.ts`, `apps/mobile/src/services/notificationLogic.ts`, `apps/mobile/src/utils/calendarUtils.ts`.
- **Verification:** `cd apps/mobile && npm run typecheck && npm run lint && npm test` (0 errors, 25/25 Vitest passed).
- **Next steps:** Run `--update` when ready to push the OTA update.

## 2026-12-22 — Single Red Heatmap Color for Zero-Done Missed Days
- **Changes:** Replaced the 4-shade `MISSED_COLORS` gradient in `AnalyticsView.tsx` with a single red swatch (`#DC2626`, border `#991B1B`). Days with `missed > 0 && count === 0` show that single red; any day with at least 1 completion keeps the dark-brown-to-white Done scale.
- **Files:** `apps/mobile/src/components/AnalyticsView.tsx`.
- **Verification:** `cd apps/mobile && npm run typecheck && npm run lint && npm test` (0 errors, 25/25 Vitest passed).

## 2026-12-23 — Show Missed Status on Nested Child Tasks
- **Changes:** In `TaskTimelineView.tsx`, added `getChildMissedReason(child)` and passed it to nested sub-task and event-linked child rows instead of hardcoded `undefined`. Prevents missed child tasks from silently hiding under an active parent and suddenly jumping into `Missed · Broken Chain` when the parent is completed.
- **Files:** `apps/mobile/src/components/TaskTimelineView.tsx`.
- **Verification:** `cd apps/mobile && npm run typecheck && npm run lint && npm test` (0 errors, 25/25 Vitest passed).

## 2026-12-23 — Friendly Offline Error for App Update Checks
- **Changes:** Added `formatFriendlyUpdateError` in `updateService.ts` to replace raw native `ExpoUpdates` / `EAI_NODATA` / `android_getaddrinfo` errors with clear offline, timeout, and server-unavailable messages across both `checkForOtaUpdate` and `downloadAndApplyOtaUpdate`.
- **Files:** `apps/mobile/src/services/updateService.ts`.
- **Verification:** `cd apps/mobile && npm run typecheck && npm run lint && npm test` (0 errors, 25/25 Vitest passed).

## 2026-12-25 — 30-Day Retention for One-Time Done Tasks & Overdue One-Time Swipe Fix
- **Investigation findings:**
  - No code anywhere in `apps/mobile/` or `apps/api/` ever mutates `repeat_frequency` from `"none"` to `"daily"`.
  - Two real UX/logic bugs made overdue one-time tasks appear to behave like daily tasks:
    1. Swiping right on an overdue **one-time** task showed **`Confirm`**, which only acknowledged it for `todayYmd` (`acknowledgedMissedIds`) without marking it Done — so the next day it returned to **Missed · Broken Chain** like a repeating daily task.
    2. A completed **one-time** child task linked under a completed **recurring** (`Daily`) parent task was nested inside **`Done · Today` ("Resets next cycle")** instead of **`One-Time Done`**.
- **Changes:**
  - Added `ONE_TIME_DONE_RETENTION_DAYS = 30` and `isOneTimeDoneExpired()` in `apps/mobile/src/utils/taskRetention.ts` with unit tests in `apps/mobile/src/__tests__/taskRetention.test.ts`.
  - Added `pruneExpiredOneTimeDoneTasks()` in `apps/mobile/src/services/localDb.ts` (runs once per day in `dbListItems`): soft-deletes completed one-time tasks aged 30+ days and writes a tombstone to `deleted_items` for Cloud Sync, while keeping `captured_items` metadata and all `task_completions` rows intact so the Activity Heatmap and analytics history remain accurate.
  - Updated `apps/mobile/src/components/TaskTimelineView.tsx`:
    - Overdue **one-time** tasks now swipe right directly to **`Done`** (while recurring missed tasks keep **`Confirm`**).
    - Dynamic header hint in `Missed · Broken Chain` (`Swipe right to mark Done` / `Swipe right to confirm` / `Swipe right: Done / Confirm`).
    - Completed one-time child tasks are no longer nested inside a recurring parent's `Done · Today` section.
    - Added `Auto-deletes after 30d` hint on the collapsed `One-Time Done` header.
- **Verification:** `npm run typecheck`, `npm run lint`, `npm test` (29/29 passed), and `npx expo export --platform android`.

## 2026-12-26 — Undo for One-Time Done Clear & Overdue One-Time Tasks Stay in One-Time
- **Changes:**
  - **Undo for `One-Time Done` clear (`HomeScreen.tsx`, `TaskTimelineView.tsx`):** Added `{ allowUndo: true }` option to `executeBulkDelete` when invoked by `confirmClearDoneTasks`: keeps local proof images intact, displays an **Undo** toast backed by `restoreItemsBulk(ids)`, and notes Settings → Recently Deleted as a fallback. Added a `← Swipe left on a task to Undo` hint when `One-Time Done` is expanded.
  - **Overdue one-time tasks stay in `ONE-TIME` (`TaskTimelineView.tsx`):** Removed overdue one-time tasks (`repeat_frequency === "none"`) from `Missed · Broken Chain` (no Confirm swipe, no special auto-Done swipe). Only recurring tasks appear in `Missed · Broken Chain`. Overdue one-time tasks stay in `ONE-TIME` with an amber **Overdue** label and **Move to Today** pill — eliminating the next-day bounce-back trap that felt like a daily task.
- **Files:** `apps/mobile/src/screens/HomeScreen.tsx`, `apps/mobile/src/components/TaskTimelineView.tsx`.
- **Verification:** `cd apps/mobile && npm run typecheck && npm run lint && npm test` (0 errors, 29/29 Vitest passed).

## 2026-12-31 — Industry-Standard Full-Stack Optimization Pass (Zero Behavior Change)
- **Backend (`apps/api/`):**
  - **Connection Pooling & Graceful Shutdown (`services/vision/_http.py`, `services/email_service.py`, `main.py`):** Added a shared pooled `httpx.AsyncClient` for Vision LLM requests/failover (reusing TLS connections; keeping isolated client when unit tests supply a mock `transport`), consolidated Brevo OTP email sending into `_send_otp_email()`, and wired `close_email_client()` / `close_vision_http_client()` into a FastAPI `lifespan` handler.
  - **DB Pool & Query Efficiency (`core/database.py`, `routers/sync.py`, `repositories/item_repository.py`):** Configured Postgres pool limits (`pool_size=5, max_overflow=10, pool_timeout=15`); replaced full-ORM completion dedup loading in `/api/v1/sync` with tuple projection and SQL-side `completed_at >= since_utc` filtering; replaced Python delete/unlink loops in `ItemRepository` with bulk SQL `UPDATE`/`DELETE` statements and refreshed only modified items in `sync_recurring_task_resets()`.
  - **API Security & Production Container (`main.py`, `Dockerfile`):** Added security headers middleware (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, plus `Cache-Control: no-store` on `/api/v1/auth` and `/api/v1/sync`). Switched `Dockerfile` to non-root `appuser` with `--proxy-headers --forwarded-allow-ips='*' --timeout-keep-alive 30`.
- **Mobile (`apps/mobile/`):**
  - **Single-Syscall Proof Cache (`services/localProofStorage.ts`, `screens/HomeScreen.tsx`):** Added `listAllLocalProofUris()` backed by an in-memory cache populated by a single `dir.list()` call (replacing `3×N` synchronous stat syscalls on every focus switch) and shallow-compared `imageSources` before calling `setImageSources`.
  - **SecureStore In-Memory Caching (`services/secureStorage.ts`):** Added write-through memory caches for `apiBaseUrlOverride`, `notificationMap`, and `acknowledgedMissedTaskIds` to cut repeated Android Keystore decrypt/JSON parse IPC calls.
  - **Zero-Churn Analytics & Rendering (`services/localDb.ts`, `services/notificationService.ts`, `components/SwipeableTaskCard.tsx`):** Precomputed the 84-day heatmap descriptor array once in `dbGetAnalytics()` (cutting `84×N` `Date` allocations and date-key formatting to 84 total), evaluated notification schedule plans once per item in `syncAllScheduledItemNotifications()`, hoisted `NOOP` handler, and wrapped `SwipeableTaskCard` in `React.memo`.
- **Verification:** `ruff check .` (0 errors), `pytest -v` (31/31 passed), `tsc --noEmit` (0 errors), `eslint .` (0 errors), `vitest run` (29/29 passed), `npx expo export --platform android` (1546 modules), `docker compose config` & `--profile prod` (OK).

## 2027-01-01 — Update README.md
- **Changes:** Synced `README.md` with features and optimizations through `v1.0.30` (Event Attended archive, Kill Switch Mark Paid / Paid Next Cycle, 30-day One-Time Done auto-delete + Undo + Recently Deleted, Move to Today, overdue one-time behavior, 9 AM Missed Yesterday recap, single-red zero-done heatmap, Brevo 6-digit OTP verification/password reset, delta sync + tombstones + offline JSON backups, Test Key / Detect Model, friendly offline update errors, non-root Docker, pooled `httpx` clients).
- **Files:** `README.md`.
- **Verification:** Documentation-only update reviewed for accuracy against codebase.
- **2027-01-01 (README refinement):** Added the minimal human-directed, AI-assisted development 1-liner to `README.md` (`About` section) and removed all em-dashes (`—`) across `README.md`.
- **2027-01-01 (Expose `.agents/rules/`):** Whitelisted `.agents/rules/**` in `.gitignore` while keeping any other `.agents/*` entries ignored, and updated `core-rules.md`, `ota-update.md`, and `runbook-maintenance.md` to match the `apps/mobile` + `apps/api` monorepo layout.
