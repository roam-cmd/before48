from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol
from zoneinfo import ZoneInfo

from app.schemas.item import ProviderFailureDetail
from app.schemas.vision import VisionExtractionPayload


@dataclass(frozen=True)
class VisionContext:
    """Input image bytes and device clock context passed to Vision adapters."""

    image_bytes: bytes
    mime_type: str
    local_datetime_iso: str
    timezone: ZoneInfo
    capture_mode: Literal["event_or_kill_switch", "task"] = "event_or_kill_switch"


class VisionConfigurationError(Exception):
    """Raised when no Vision API key is available for any configured provider."""


class RetryableVisionError(Exception):
    """Raised only on HTTP 429, 5xx, or network timeouts/transport errors."""

    def __init__(
        self,
        provider: str,
        status_code: int | None,
        reason: str,
        retry_at: datetime | None = None,
    ) -> None:
        self.provider = provider
        self.status_code = status_code
        self.reason = reason
        self.retry_at = retry_at
        super().__init__(f"{provider} failed ({status_code}): {reason}")


class NonRetryableVisionError(Exception):
    """Raised on 4xx client errors (except 429) or invalid structured output."""

    def __init__(self, provider: str, status_code: int, reason: str) -> None:
        self.provider = provider
        self.status_code = status_code
        self.reason = reason
        super().__init__(f"{provider} rejected request ({status_code}): {reason}")


class AllVisionProvidersFailedError(Exception):
    """Raised when all configured Vision providers fail with retryable errors."""

    def __init__(
        self,
        failures: list[ProviderFailureDetail],
        retry_at: datetime | None = None,
    ) -> None:
        self.failures = failures
        self.retry_at = retry_at
        super().__init__("All configured Vision providers failed.")


class VisionProvider(Protocol):
    """Contract implemented by vendor-specific Vision LLM adapters."""

    name: str

    async def extract(self, ctx: VisionContext, api_key: str) -> VisionExtractionPayload:
        """Analyze screenshot bytes and return a validated VisionExtractionPayload."""
        ...
