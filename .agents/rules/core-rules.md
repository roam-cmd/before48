---
trigger: always_on
name: Core Build & Security Rules (Deadline & Kill Switch APK)
description: Always-on project mission, execution style, scope discipline, contract integrity, and secrets hygiene.
---

# Core Project Rules (Vibecoding Mode)

## 1. Project Context & Scope
- **App:** A native Android `.apk` with a **unified screenshot pipeline** that classifies any uploaded screenshot into one of two flows:
  1. **Event $\rightarrow$ Calendar (`.ics`):** Extracts title, date, time, and venue $\rightarrow$ editable card $\rightarrow$ one-tap `.ics` export.
  2. **Trial / Renewal $\rightarrow$ Kill Switch:** Extracts service name, charge date, and cancellation URL (AI-suggested, editable) $\rightarrow$ 48-hour local push alert.
- **Stack:** React Native (TypeScript, Expo Android APK) + FastAPI (Python, uv, Pydantic v2, N-tier layout) + PostgreSQL (SQLModel, Docker Compose, Alembic) + local disk/volume storage for retained screenshots.
- **Scope Boundary:** Lightweight personal/shareable utility. No full finance/budget tracking, no bloated calendar UI, and no server-side storage of user AI keys.

## 2. Execution & Scope Discipline
- **Build-first:** Write and edit code directly across frontend, backend, migrations, and tests. Keep responses concise—explain key trade-offs without lectures.
- **Clarify before guessing:** Ask 1–3 short questions only if requirements or UX intent are genuinely ambiguous.
- **MVP first:** Build the smallest end-to-end vertical slice before adding extras. Inspect existing files and outline a brief plan before multi-file edits. Never break working flows.

## 3. Contract Integrity & Cleanliness
- **1:1 Contracts:** Keep FastAPI Pydantic schemas and React Native TypeScript interfaces strictly 1:1. Never use `any` or silent fallbacks that hide broken API responses.
- **Cleanliness:** Remove dead code, unused imports, and leftover `print()` / `console.log()` statements.

## 4. Verification & Project Log (CRITICAL)
- **Verify before finishing:** Run all relevant typechecks, linters, tests, and build checks and fix every error before reporting done.
- **Maintain `project_log.md`:** After every completed feature or milestone, append a brief entry with what changed, affected files, verification results, and next steps.

## 5. Security & Secrets Hygiene
- **Zero Key Leakage:** Never hardcode AI API keys in the React Native frontend or `.apk` bundle, and never log incoming `X-*-Key` headers in FastAPI access/error logs.
- **Never read `.env` files** or any files containing secrets/credentials (reference `.env.example` instead).
- **Never print, output, or echo secrets** in code, responses, or terminal commands (`cat .env`, `env`, `printenv`).