import json
import re
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from pydantic import ValidationError

from app.schemas.vision import (
    VisionBatchExtractionPayload,
    VisionExtractionPayload,
    normalize_batch_extraction,
    normalize_extraction,
)
from app.services.vision.base import NonRetryableVisionError, RetryableVisionError
from app.services.vision.prompts import strip_markdown_json_fences

_DURATION_TOKEN_RE = re.compile(r"(\d+(?:\.\d+)?)(ms|s|m|h|d)")
_PACIFIC_TZ = ZoneInfo("America/Los_Angeles")
_SHARED_VISION_CLIENT: httpx.AsyncClient | None = None


def _get_shared_vision_client() -> httpx.AsyncClient:
    global _SHARED_VISION_CLIENT
    if _SHARED_VISION_CLIENT is None or _SHARED_VISION_CLIENT.is_closed:
        _SHARED_VISION_CLIENT = httpx.AsyncClient(
            limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
        )
    return _SHARED_VISION_CLIENT


async def close_vision_http_client() -> None:
    """Close pooled Vision HTTP connections on graceful application shutdown."""
    global _SHARED_VISION_CLIENT
    if _SHARED_VISION_CLIENT is not None and not _SHARED_VISION_CLIENT.is_closed:
        await _SHARED_VISION_CLIENT.aclose()
    _SHARED_VISION_CLIENT = None


def _parse_duration_seconds(raw: str) -> float | None:
    """Parse duration strings like '34s', '2m30s', '1h2m', '500ms' into seconds."""
    cleaned = raw.strip().lower()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        pass

    matches = _DURATION_TOKEN_RE.findall(cleaned)
    if not matches:
        return None

    total = 0.0
    for amount_str, unit in matches:
        amount = float(amount_str)
        if unit == "ms":
            total += amount / 1000.0
        elif unit == "s":
            total += amount
        elif unit == "m":
            total += amount * 60.0
        elif unit == "h":
            total += amount * 3600.0
        elif unit == "d":
            total += amount * 86400.0
    return total if total > 0 else None


def _next_pacific_midnight(now_utc: datetime) -> datetime:
    """Return the next 00:00:00 America/Los_Angeles timestamp converted to UTC."""
    now_pt = now_utc.astimezone(_PACIFIC_TZ)
    next_day = (now_pt + timedelta(days=1)).date()
    midnight_pt = datetime(next_day.year, next_day.month, next_day.day, 0, 0, 0, tzinfo=_PACIFIC_TZ)
    return midnight_pt.astimezone(UTC)


def extract_retry_at(
    provider: str,
    response: httpx.Response,
    now_utc: datetime | None = None,
) -> datetime | None:
    """Determine when a rate-limited provider quota/backoff is expected to reset (UTC)."""
    now = now_utc or datetime.now(UTC)

    # 1. Standard Retry-After header (seconds or HTTP-date)
    retry_after = response.headers.get("retry-after")
    if retry_after:
        seconds = _parse_duration_seconds(retry_after)
        if seconds is not None and seconds > 0:
            return now + timedelta(seconds=seconds)
        try:
            parsed_date = parsedate_to_datetime(retry_after)
            if parsed_date.tzinfo is None:
                parsed_date = parsed_date.replace(tzinfo=UTC)
            return parsed_date.astimezone(UTC)
        except (TypeError, ValueError):
            pass

    # 2. OpenRouter epoch ms/s header (X-RateLimit-Reset)
    reset_epoch = response.headers.get("x-ratelimit-reset")
    if reset_epoch:
        try:
            raw_num = float(reset_epoch.strip())
            if raw_num > 1e12:  # epoch milliseconds
                raw_num /= 1000.0
            if raw_num > 1e9:
                return datetime.fromtimestamp(raw_num, tz=UTC)
        except ValueError:
            pass

    # 3. OpenAI relative duration reset headers
    for header_name in ("x-ratelimit-reset-requests", "x-ratelimit-reset-tokens"):
        header_val = response.headers.get(header_name)
        if header_val:
            seconds = _parse_duration_seconds(header_val)
            if seconds is not None and seconds > 0:
                return now + timedelta(seconds=seconds)

    # 4. Gemini JSON error.details[].retryDelay (e.g. "34s")
    try:
        body = response.json()
    except ValueError:
        body = None

    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict):
            details = err.get("details")
            if isinstance(details, list):
                for entry in details:
                    if isinstance(entry, dict) and isinstance(entry.get("retryDelay"), str):
                        seconds = _parse_duration_seconds(entry["retryDelay"])
                        if seconds is not None and seconds > 0:
                            return now + timedelta(seconds=seconds)

    # 5. Fallback for Gemini daily quota 429: midnight Pacific Time
    if provider == "gemini" and response.status_code == 429:
        return _next_pacific_midnight(now)

    return None


def _extract_safe_error_message(response: httpx.Response) -> str | None:
    try:
        body = response.json()
    except ValueError:
        return None
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict) and isinstance(err.get("message"), str):
            return err["message"].strip()[:200]
        if isinstance(err, str):
            return err.strip()[:200]
        if isinstance(body.get("message"), str):
            return body["message"].strip()[:200]
    return None


async def post_vision_json(
    *,
    provider: str,
    url: str,
    headers: dict[str, str],
    payload: dict[str, Any],
    timeout: float,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict[str, Any]:
    """Send a Vision API request and classify network/HTTP errors consistently."""
    try:
        if transport is None:
            client = _get_shared_vision_client()
            response = await client.post(url, headers=headers, json=payload, timeout=timeout)
        else:
            async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
                response = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise RetryableVisionError(provider, None, "Upstream request timed out.") from exc
    except httpx.TransportError as exc:
        raise RetryableVisionError(provider, None, f"Network error: {type(exc).__name__}") from exc

    status_code = response.status_code
    if status_code == 429 or status_code >= 500:
        detail = _extract_safe_error_message(response)
        reason = (
            f"Upstream HTTP {status_code}: {detail}"
            if detail
            else f"Upstream HTTP {status_code}."
        )
        retry_at = extract_retry_at(provider, response) if status_code == 429 else None
        raise RetryableVisionError(provider, status_code, reason, retry_at=retry_at)
    if status_code >= 400:
        detail = _extract_safe_error_message(response)
        reason = (
            f"Upstream HTTP {status_code}: {detail}"
            if detail
            else f"Upstream rejected request with HTTP {status_code}."
        )
        raise NonRetryableVisionError(provider, status_code, reason)

    try:
        data = response.json()
    except ValueError as exc:
        raise NonRetryableVisionError(
            provider, status_code, "Upstream returned non-JSON response."
        ) from exc

    if not isinstance(data, dict):
        raise NonRetryableVisionError(provider, status_code, "Upstream JSON root is not an object.")
    return data


def validate_vision_batch_text(
    provider: str, raw_text: str, client_tz: ZoneInfo
) -> list[VisionExtractionPayload]:
    """Parse either {'items': [...]} or a single-item JSON object from a Vision model."""
    cleaned = strip_markdown_json_fences(raw_text)
    try:
        decoded = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise NonRetryableVisionError(
            provider, 422, f"Invalid JSON output from {provider}: {exc}"
        ) from exc

    try:
        if isinstance(decoded, dict) and "items" in decoded:
            parsed_batch = VisionBatchExtractionPayload.model_validate(decoded)
            return normalize_batch_extraction(parsed_batch.items, client_tz)
        parsed_single = VisionExtractionPayload.model_validate(decoded)
        return [normalize_extraction(parsed_single, client_tz)]
    except (ValidationError, ValueError) as exc:
        raise NonRetryableVisionError(
            provider, 422, f"Invalid structured output from {provider}: {exc}"
        ) from exc


def validate_vision_text(
    provider: str, raw_text: str, client_tz: ZoneInfo
) -> VisionExtractionPayload:
    """Parse and normalize structured JSON text returned by a Vision model."""
    return validate_vision_batch_text(provider, raw_text, client_tz)[0]
