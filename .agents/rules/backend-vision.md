---
trigger: model_decision
name: Backend, Vision Failover & Infra Rules
description: Apply when creating or editing FastAPI routes/services, PostgreSQL/SQLModel schemas, Alembic migrations, Vision LLM adapters, .ics generation, Docker/Nginx config, or pytest suites.
---

# Backend & Vision Extraction Standards

## 1. FastAPI & Storage Architecture
- **N-Tier Modularity:** Follow the existing N-tier backend layout (routers -> services -> repositories/models, using uv, Pydantic v2, SQLModel, Alembic). Keep routers thin; isolate Vision LLM adapters, failover orchestration, `.ics` generation, and image storage in dedicated service modules.
- **Image Retention Hygiene:** Retain uploaded screenshots as proof attached to each item. Save image files to disk/volume (or object storage) and store only the file path/URL in PostgreSQL—never store raw base64 blobs in DB columns.

## 2. Multi-Provider Vision Failover (CRITICAL)
- **Adapter Chain:** Implement a `VisionProvider` interface with vendor-specific adapters (e.g., `GeminiAdapter`, `OpenAIAdapter`, OpenRouter/Claude) wrapped in a `FallbackVisionService`.
- **Failover Policy:** Execute providers in configured priority order. Trigger failover **only** on quota/rate-limit errors (`HTTP 429`), upstream outages (`5xx`), or network timeouts—never mask `400 Bad Request` or invalid payload errors.
- **Strict Structured Output:** Validate every provider's response against the exact same Pydantic schema (`type: "event" | "kill_switch"`, ISO-8601 timestamps, extracted fields). Always accept and pass the device's current local date, time, and IANA timezone to the model so relative dates ("this Friday", "7-day trial") resolve accurately.

## 3. BYOK Pass-Through & Networking
- **Stateless BYOK Headers:** Read user-supplied Vision keys from HTTPS request headers (e.g., `X-Gemini-Key`, `X-OpenAI-Key`) strictly in-memory for the active request. Never persist them to PostgreSQL or write them to logs. Optionally fall back to server `.env` keys when running in private personal mode.
- **API-Only Reverse Proxy:** Treat the backend strictly as a headless API service. Because the React Native UI ships inside the `.apk` and native HTTP clients do not enforce browser CORS, configure Nginx solely for TLS termination and reverse-proxying API traffic to FastAPI—omit static asset hosting and unnecessary browser CORS configurations.
- **Host Binding:** Bind local dev to all interfaces (`uvicorn app.main:app --host 0.0.0.0 --reload`) so emulators and physical Android devices can reach it.

## 4. Backend Verification
- Run `pytest` (including `.ics` formatting, Pydantic schema validation, and mocked provider failover tests), run linter/typecheck, and confirm FastAPI starts cleanly before finishing.