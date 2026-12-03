<p align="center">
  <img src="frontend/assets/icon.png" width="110" alt="Before48: Scheduler Logo" />
</p>

<h1 align="center">Before48: Scheduler</h1>

<p align="center">
  <strong>Turn messy screenshots, flyers, checklists, and free-trial emails into clean calendar events, tasks, and 48-hour cancel alerts—right on your Android phone.</strong>
</p>

<p align="center">
  <a href="https://github.com/roam-cmd/log-lens/releases/latest">
    <img src="https://img.shields.io/badge/Download-Android%20APK-5C8374?style=for-the-badge&logo=android&logoColor=white" alt="Download Latest Android APK" />
  </a>
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/License-MIT-183D3D?style=for-the-badge" alt="MIT License" />
  </a>
</p>

<p align="center">
  <img src="docs/demo.gif" width="280" alt="Before48: Scheduler 10-second app walkthrough" />
</p>

---

## Why I Built This

I built **Before48: Scheduler** to replace my own messy, task-and-event-driven notes in Google Keep and forgotten screenshots sitting in my phone gallery—concert flyers, class schedules, daily habit checklists, and "your 7-day free trial ends next Tuesday" emails.

Instead of another bloated productivity suite requiring accounts and subscriptions, Before48 is a fast, **100% standalone Android utility** designed to catch everything *before* the 48-hour cutoff:

- **Events → One-Tap `.ics` Export:** Snap a photo or upload a screenshot of a schedule or flyer (or add it manually) and export it straight into Google Calendar, Samsung Calendar, or Outlook.
- **Free Trial / Renewal → Kill Switch:** Track upcoming subscription charges with an editable cancellation link and an automatic **48-hour local push alert** before you get billed.
- **Sectioned, Swipeable Tasks & Habits:** Group tasks into *Linked to Events*, *Daily*, *Weekly*, *Monthly & Yearly*, and *One-Time*. Swipe left to mark Done, swipe right to undo. Recurring tasks automatically reappear on their next cycle while keeping your completion history.
- **Multi-Item AI Extraction (BYOK):** Upload a full checklist or multi-event schedule and review all detected items in one batch sheet before saving. Bring your own **Gemini**, **OpenAI**, or **OpenRouter** API key (stored strictly in Android Keystore)—or skip AI keys completely and use **Manual Mode** 100% offline.
- **Progress Dashboard:** Feel your momentum with daily counts, streaks, a 12-week Mon–Sun activity heatmap, and a 7-day bar chart.

---

## Architecture & Engineering Highlights

- **100% On-Device Persistence (`expo-sqlite`):** All events, tasks, completion logs, and recurring cycle resets run locally on-device with zero server hosting required; screenshot proofs stay in private device storage.
- **Zero-Key-Leakage BYOK Failover:** Vision API keys are stored exclusively in Android Keystore (`expo-secure-store`) and fail over automatically across **Gemini → OpenAI → OpenRouter** with strict structured JSON validation.
- **Standards-Compliant `.ics` Generation:** Pure TypeScript RFC 5545 generator supporting timed events, all-day `VALUE=DATE` ranges, `RRULE` recurrences, escaping, and 75-octet line folding.
- **Consent-Based OTA Updates (`expo-updates`):** Checks for updates on app launch and notifies the user with an **Update Now / Later** prompt—never silently restarting mid-session.
- **Interactive SVG Spotlight Onboarding:** Measures live control coordinates (`measureInWindow`) to cut out glowing spotlights over navigation, capture, search, calendar, and API key controls.

---

## What's Currently Lacking

Before48 is intentionally lean, and there are a few things it does **not** have yet:

- **No Cloud Sync or Multi-Device Backup:** Everything is stored locally on your phone's SQLite database and file storage. If you uninstall the app or switch phones, your data does not automatically sync to a cloud account.
- **Android Only (No iOS Build Yet):** Although built with React Native / Expo, Before48 is currently configured, tested, and packaged specifically for Android (`.apk`). iOS support (Apple Developer provisioning, iOS notification/share testing) has not been set up yet.
- **No Direct Two-Way Google/Apple Calendar API Sync:** Events export cleanly as standard `.ics` files rather than OAuth-linking directly to a cloud calendar.
- **AI Extraction Requires Internet + Your Own API Key:** Manual entry, calendar, tasks, `.ics` export, and 48h local alerts work offline, while AI screenshot extraction requires an internet connection and your own BYOK provider key.

---

## Setting Up or Building Your Own Copy

Want to run Before48 locally, tweak the code, or build your own `.apk`? Check **[runbook.md](runbook.md)** for the complete copy-pasteable commands (dev startup, tests, linting, and EAS `.apk` / OTA build commands).

### Can Someone With the Source Code Overwrite Existing Installed Apps?
**No.** Having the public source code does **not** grant permission to push updates to or overwrite existing installations of Before48:

- **OTA Updates (`expo-updates`)** are locked to the original owner's Expo account and `projectId`—nobody else can publish updates to installed copies.
- **APK Updates** are cryptographically verified by Android—only builds signed with the original private Android Keystore can update an existing `com.before48.scheduler` install in place.

**What you *can* do:** Fork or clone this repository, update `owner`, `extra.eas.projectId`, and `android.package` in [`frontend/app.json`](frontend/app.json), and build/distribute your own independent `.apk` under your own Expo account and signing key using [runbook.md](runbook.md).

---

## Tech Stack

- **Mobile App (Standalone):** React Native, TypeScript, Expo SDK 58, `expo-sqlite`, `expo-secure-store`, `expo-notifications`, `expo-sharing`, `expo-updates`, `react-native-svg`, `react-native-calendars`
- **Optional Self-Hosted Backend (Included in Repo):** FastAPI (Python, `uv`, Pydantic v2), SQLModel, PostgreSQL, Alembic, Docker Compose + Nginx

---

## License

Licensed under the [MIT License](LICENSE).
