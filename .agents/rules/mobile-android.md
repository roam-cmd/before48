---
trigger: model_decision
name: React Native & Android APK Standards
description: Apply when creating or editing React Native / Expo screens, components, API client hooks, expo-notifications, expo-secure-store, .ics file sharing, or Android build configs (app.json, eas.json, Gradle).
---

# Mobile UI / UX & Android Standards

## 1. Android Networking, Auth & Notifications
- **BYOK Storage:** Provide a Settings screen for users to enter/manage Vision LLM API keys. Persist keys exclusively on-device in hardware-backed encrypted storage (`expo-secure-store` / Android Keystore) and send them per-request via HTTPS headers (`X-Gemini-Key`, `X-OpenAI-Key`).
- **Environment-Driven Endpoints:** Configure the API base URL via environment variables—never `localhost`. Target `http://10.0.2.2:8000` for the Android Emulator and the host's LAN IP (`http://192.168.x.x:8000`) for physical device testing.
- **Reliable Local Notifications:** Schedule the 48-hour Kill Switch alert via `expo-notifications`. Persist the scheduled notification ID so editing the renewal date or marking an item canceled cleanly cancels or reschedules the pending alert.

## 2. UI / UX Standards
- **Generate-Then-Edit Flow:** Immediately generate and display the extracted Event or Kill Switch card after screenshot upload, with clean inline editing for every field (title, date/time, venue, cancel URL, and switching between Event and Kill Switch if misclassified).
- **One-Tap Actions:**
  - **Events:** One-tap **"Export `.ics`"** button (`expo-file-system` + `expo-sharing`) that opens the native Android calendar/share sheet.
  - **Kill Switches:** One-tap **"Open Cancel Page"** button (opens the stored URL in the browser) and a **"Mark Canceled"** toggle that dismisses the pending 48-hour alert.
- **Proof Attachment:** Display a thumbnail of the retained screenshot on every item with tap-to-zoom so the user can verify extracted details at a glance.
- **States & Android Ergonomics:** Show clear loading feedback during extraction, surface actionable errors if all configured providers fail or hit quota limits (with a quick link to API Keys settings), and respect Android safe areas and hardware back navigation.

## 3. Frontend & APK Verification
- Run `tsc --noEmit`, linter, and Expo/React Native bundle checks.
- Confirm Android build config (`app.json` / `eas.json` / Gradle) remains valid whenever native permissions (notifications, gallery/media) or dependencies are added.