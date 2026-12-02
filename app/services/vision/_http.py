from typing import Any
from zoneinfo import ZoneInfo

import httpx
from pydantic import ValidationError

from app.schemas.vision import VisionExtractionPayload, normalize_extraction
from app.services.vision.base import NonRetryableVisionError, RetryableVisionError
from app.services.vision.prompts import strip_markdown_json_fences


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
        async with httpx.AsyncClient(timeout=timeout, transport=transport) as client:
            response = await client.post(url, headers=headers, json=payload)
    except httpx.TimeoutException as exc:
        raise RetryableVisionError(provider, None, "Upstream request timed out.") from exc
    except httpx.TransportError as exc:
        raise RetryableVisionError(provider, None, f"Network error: {type(exc).__name__}") from exc

    status_code = response.status_code
    if status_code == 429 or status_code >= 500:
        raise RetryableVisionError(provider, status_code, f"Upstream HTTP {status_code}.")
    if status_code >= 400:
        raise NonRetryableVisionError(
            provider, status_code, f"Upstream rejected request with HTTP {status_code}."
        )

    try:
        data = response.json()
    except ValueError as exc:
        raise NonRetryableVisionError(
            provider, status_code, "Upstream returned non-JSON response."
        ) from exc

    if not isinstance(data, dict):
        raise NonRetryableVisionError(provider, status_code, "Upstream JSON root is not an object.")
    return data


def validate_vision_text(
    provider: str, raw_text: str, client_tz: ZoneInfo
) -> VisionExtractionPayload:
    """Parse and normalize structured JSON text returned by a Vision model."""
    cleaned = strip_markdown_json_fences(raw_text)
    try:
        parsed = VisionExtractionPayload.model_validate_json(cleaned)
        return normalize_extraction(parsed, client_tz)
    except (ValidationError, ValueError) as exc:
        raise NonRetryableVisionError(
            provider, 422, f"Invalid structured output from {provider}: {exc}"
        ) from exc
