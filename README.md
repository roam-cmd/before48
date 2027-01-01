<p align="center">
  <img src="apps/mobile/assets/icon.png" width="110" alt="Before48: Scheduler Logo" />
</p>

<h1 align="center">Before48: Scheduler</h1>

<p align="center">
  <strong>Turn messy screenshots, flyers, checklists, and free-trial emails into clean calendar events, tasks, and 48-hour cancel alerts, right on your Android phone.</strong>
</p>

<p align="center">
  <a href="https://github.com/roam-cmd/before48/releases/latest">
    <img src="https://img.shields.io/badge/Download-Android%20APK-412D15?style=for-the-badge&logo=android&logoColor=E1DCC9" alt="Download Latest Android APK" /></a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-1F150C?style=for-the-badge" alt="MIT License" /></a>
</p>

> [!WARNING]
> **Early-Stage Disclaimer:** Before48 is under active personal development and has **not been thoroughly tested** across all Android devices, OS versions, or edge cases yet. Expect occasional bugs or breaking changes, so avoid relying on it as your sole backup for mission-critical deadlines or billing alerts.

---

## About

*Built via human-directed, AI-assisted development, combining explicit architecture rules, strict 1:1 runtime schema validation, automated test suites, and real-device Android testing.*

**Before48: Scheduler** came into existence to replace my own messy, task-and-event-driven notes in Google Keep and forgotten screenshots sitting in my phone gallery: concert flyers, class schedules, daily habit checklists, and "your 7-day free trial ends next Tuesday" emails.

Before48 is a fast, **local-first Android utility** (with optional multi-device cloud sync) designed to catch everything *before* the 48-hour cutoff:

- **Events → One-Tap `.ics` Export & Attendance:** Snap a photo or upload a screenshot of a schedule or flyer (or add it manually) and export it straight into Google Calendar, Samsung Calendar, or Outlook. Mark past events as **Attended / Happened** to archive them into a collapsible *Past / Attended* section with green calendar markers.
- **Free Trial / Renewal → Kill Switch:** Track upcoming subscription charges with an editable cancellation link and a customizable high-priority local push alert (48 hours by default) before you get billed. Settle bills with **Mark Paid** (one-time, archived into a collapsible *Paid* section) or **Paid (Next Cycle)** (recurring bills, automatically advancing the charge date and next alert), both with Undo.
- **Sectioned, Swipeable Tasks, Sub-Tasks & Focus Timer:** Group tasks into *Missed · Broken Chain* (recurring only), *Linked to Events*, *Daily*, *Weekly*, *Monthly & Yearly*, and *One-Time* (overdue one-time tasks stay labeled *Overdue* with a 1-tap **Move to Today** pill). Tree-branch lines appear only for explicitly linked sub-tasks/events, and nested child tasks surface missed/overdue warnings immediately. Swipe right to mark Done, swipe left to undo, or launch a **persistent Focus Timer** pinned in your Android notification drawer. Completed one-time tasks sit in *One-Time Done* (with **Undo** on Clear and **Recently Deleted** restore) and auto-clean after 30 days while preserving heatmap history.
- **Multi-Item AI Extraction (BYOK):** Upload a full checklist or multi-event schedule and review all detected items in one batch sheet before saving. Bring your own **Gemini**, **OpenAI**, or **OpenRouter** API key (stored strictly in Android Keystore) with built-in **Test Key** and **Detect Model** tools, or skip AI keys completely and use **Manual Mode** 100% offline.
- **Progress Dashboard & Smart Notifications:** Track daily completions, streaks, weekly completion rate, a 12-week Mon–Sun activity heatmap (dark-brown-to-white **Done** gradient; solid **red** only on zero-done missed days), and a 7-day **Done vs. Missed** bar chart. Includes a **9:00 AM "Missed Yesterday" recap**, **6:00 PM daily reset reminder**, and automatic reconciliation of missing Kill Switch, Event, and Deadline heads-up alerts after syncs or restarts.
- **Optional Cloud Sync & Offline Backups:** Works 100% offline out of the box with local SQLite and **Offline JSON Backup Export / Import**, or create an account with **Brevo 6-digit email verification (OTP)** and **Forgot Password OTP** to sync across devices using incremental delta sync, timestamped deletion tombstones, and gzip-compressed responses via the hosted **Render + Neon** backend, or point to your own self-hosted `apps/api` instance under *Advanced*. BYOK AI keys and proof screenshots always stay strictly on-device.

### What's Currently Lacking

- **Android Only (No iOS Build Yet):** Configured, tested, and packaged specifically for Android (`.apk`). iOS provisioning and testing have not been set up yet.
- **Free-Tier Cloud Sync Cold Starts:** The default hosted sync server runs on Render's free tier + Neon PostgreSQL, so the first sync after 15 minutes of inactivity can take ~30–50 seconds to wake up (offline local usage is always instant).
- **No Direct Two-Way Google/Apple Calendar API Sync:** Events export as standard `.ics` files rather than OAuth-linking directly to a cloud calendar.
- **AI Extraction Requires Internet + Your Own API Key:** Manual entry, calendar, tasks, `.ics` export, focus timer, and local alerts work offline; AI screenshot extraction requires internet + a BYOK provider key.

---

## Tech Stack

- **Mobile App (`apps/mobile/`):** React Native, TypeScript, Expo SDK 58, SQLite (`expo-sqlite`), Android Keystore (`expo-secure-store`), EAS Build & OTA Updates (`expo-updates`)
- **Cloud Sync & Accounts API (`apps/api/`):** FastAPI (Python 3.12+, `uv`), Pydantic v2, SQLModel, PostgreSQL (Neon), Alembic, optional Brevo HTTP API (6-digit email OTP verification & password reset)
- **Infrastructure & Testing:** Render (`render.yaml` non-root Docker Blueprint with proxy headers & connection pooling), Neon Serverless Postgres, Docker Compose, Nginx TLS reverse proxy, Vitest, ESLint, Pytest, Ruff

---

## Libraries Used

### Mobile (`apps/mobile/`)
| Library | Purpose |
| :--- | :--- |
| `expo` / `react-native` / `react` | Core Android app runtime and UI framework |
| `@react-navigation/native` & `native-stack` | Native stack screen navigation |
| `expo-sqlite` | Local-first on-device relational database (`captured_items`, `task_completions`, sync tombstones) |
| `expo-secure-store` | Hardware-backed Android Keystore encryption for BYOK AI keys, JWT sessions, and active timer state |
| `expo-notifications` | High-priority Kill Switch alerts, 3-day Event reminders, 9 AM Missed Yesterday recap, daily reset summaries, and sticky Focus Timer drawer notifications |
| `expo-updates` | Consent-based Over-The-Air (OTA) JS/UI updates with in-app "What's New" prompt and friendly offline error messages |
| `expo-image-picker` & `expo-file-system` | Camera capture, screenshot uploads, and private on-device proof image storage |
| `expo-sharing` | One-tap sharing of generated `.ics` calendar files |
| `expo-crypto` | UUID generation for offline-first records |
| `react-native-svg` | Custom 12-week activity heatmap, Done vs. Missed bar chart, circular focus timer, and spotlight tutorial mask |
| `react-native-calendars` | Dual-mode Events (multi-dot) and Tasks (4-color count badge) calendar views |
| `@react-native-community/datetimepicker` | Native Android date and time pickers |
| `@expo/vector-icons` | Ionicons icon set across navigation, cards, and modals |
| `vitest` / `typescript` / `eslint` | Unit testing, strict typechecking, and linting |

### Backend (`apps/api/`)
| Library | Purpose |
| :--- | :--- |
| `fastapi` & `uvicorn` | Async HTTP API framework and ASGI server |
| `sqlmodel` & `psycopg` | PostgreSQL ORM models and database driver |
| `alembic` | Versioned database schema migrations |
| `pydantic` & `pydantic-settings` | Strict 1:1 request/response contracts and environment config |
| `httpx` | Pooled HTTP clients for Vision LLM failover adapters and optional Brevo OTP email delivery |
| `slowapi` | Per-endpoint request rate limiting |
| `pytest` / `pytest-asyncio` / `ruff` | Backend test suite and linting |

---

## Startup & Setup

For complete copy-pasteable commands (dev servers, Alembic migrations, Docker Compose, tests, EAS `.apk` builds, and OTA updates), see **[runbook.md](runbook.md)**.

Quick start:
```bash
# Run the standalone mobile app (Expo)
cd apps/mobile && npm install && npm run dev

# Optional: Run the Cloud Sync & Accounts API (FastAPI)
cd apps/api && uv sync && uv run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Can Someone With the Source Code Overwrite Existing Installed Apps?
**No.** Having the public source code does **not** grant permission to push updates to or overwrite existing installations of Before48:
- **OTA Updates (`expo-updates`)** are locked to the original owner's Expo account and `projectId`.
- **APK Updates** are cryptographically verified by Android; only builds signed with the original private Android Keystore can update an existing `com.before48.scheduler` install in place.

**What you *can* do:** Fork or clone this repository, update `owner`, `extra.eas.projectId`, and `android.package` in [`apps/mobile/app.json`](apps/mobile/app.json), and build your own independent `.apk` following [runbook.md](runbook.md).

---

## License

Licensed under the **[MIT License](LICENSE)**.
