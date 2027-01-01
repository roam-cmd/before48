---
trigger: always_on
name: Runbook Maintenance Rule
description: Automatically keep runbook.md updated whenever new startup, dev, migration, test, Docker, or build commands are introduced or changed.
---

# Runbook Maintenance (`runbook.md`)

- **Always update `runbook.md`** whenever you add, rename, or change any command that developers run to work with this project—especially:
  - Startup and dev server commands (e.g., `uvicorn`, `npm run dev`, `expo start`, `docker compose`).
  - Database/migration commands (`alembic`, seed scripts).
  - Build, packaging, or deployment commands (`eas build`, `docker build`, Nginx profiles).
  - Test, lint, typecheck, or verification commands (`pytest`, `ruff`, `tsc`, `eslint`, `vitest`).
  - New `package.json` scripts, `pyproject.toml` entrypoints, or helper shell scripts.
- **Keep entries copy-pasteable and accurate:** Include the exact working directory (e.g., `cd apps/mobile` or `cd apps/api`), required flags (such as `--host 0.0.0.0` for Android LAN access), and remove or update obsolete commands when they change.
- **Zero secrets:** Never put real API keys, passwords, or `.env` values into `runbook.md`—use placeholders only.
