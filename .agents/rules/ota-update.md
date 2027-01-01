---
trigger: always_on
name: OTA Update Prep Rule (--update)
description: Whenever the user includes --update in a message, automatically prepare apps/mobile/app.json releaseLabel and releaseNotes for an EAS OTA update and provide the copy-pasteable eas-cli update command.
---

# OTA Update Prep (`--update`)

Whenever the user includes `--update` in their message:

1. **Inspect recent changes** (current turn edits, `git status` / `git diff`, or `project_log.md`) to summarize what changed for end users.
2. **Edit `apps/mobile/app.json`:**
   - Bump `expo.extra.releaseLabel` (e.g., `v1.0.1` → `v1.0.2`), unless it was already bumped for the current unreleased set of changes.
   - Replace `expo.extra.releaseNotes` with 2–5 short, user-facing bullet points describing the new features or fixes (plain language, no internal file names or code jargon).
   - **Keep `expo.version` unchanged** for JS/UI-only OTA updates so `runtimeVersion` (`policy: "appVersion"`) continues matching installed `.apk` builds. Only advise bumping `expo.version` + rebuilding an `.apk` if native plugins, permissions, or `app.json` native config changed.
3. **Return the copy-pasteable publish command** at the end of your reply:
   ```bash
   cd apps/mobile && npx eas-cli update --branch preview --message "<releaseLabel>: <short summary>"
   ```
