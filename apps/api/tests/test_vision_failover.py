import json
from datetime import datetime
from zoneinfo import ZoneInfo

import httpx
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.security import VisionKeys
from app.models.item import ItemType
from app.schemas.vision import VisionExtractionPayload, normalize_extraction
from app.services.vision import (
    AllVisionProvidersFailedError,
    FallbackVisionService,
    GeminiAdapter,
    NonRetryableVisionError,
    RetryableVisionError,
    VisionConfigurationError,
    VisionContext,
)
from tests.conftest import PNG_BYTES


class _StubProvider:
    def __init__(
        self,
        name: str,
        outcome: VisionExtractionPayload | Exception,
        call_log: list[str],
    ) -> None:
        self.name = name
        self.outcome = outcome
        self.call_log = call_log

    async def extract(self, ctx: VisionContext, api_key: str) -> VisionExtractionPayload:
        self.call_log.append(self.name)
        if isinstance(self.outcome, Exception):
            raise self.outcome
        return self.outcome


def _sample_event_payload() -> VisionExtractionPayload:
    return VisionExtractionPayload(
        item_type=ItemType.EVENT,
        title="React Native Meetup",
        is_all_day=False,
        event_start=datetime.fromisoformat("2026-12-10T18:30:00+08:00"),
        venue="71 Ayer Rajah Crescent",
    )


def _sample_context() -> VisionContext:
    return VisionContext(
        image_bytes=PNG_BYTES,
        mime_type="image/png",
        local_datetime_iso="2026-12-02T18:30:00+08:00",
        timezone=ZoneInfo("Asia/Singapore"),
    )


async def test_priority_order_stops_after_first_success() -> None:
    calls: list[str] = []
    payload = _sample_event_payload()
    service = FallbackVisionService(
        providers=[
            _StubProvider("gemini", payload, calls),
            _StubProvider("openai", payload, calls),
            _StubProvider("openrouter", payload, calls),
        ],
        settings=Settings(allow_server_key_fallback=False),
    )
    keys = VisionKeys(
        gemini_key=SecretStr("g-key"),
        openai_key=SecretStr("o-key"),
        openrouter_key=SecretStr("r-key"),
    )

    result, provider_used = await service.extract(_sample_context(), keys)

    assert provider_used == "gemini"
    assert result.title == "React Native Meetup"
    assert calls == ["gemini"]


async def test_failover_on_429_and_503_to_openrouter() -> None:
    calls: list[str] = []
    payload = _sample_event_payload()
    service = FallbackVisionService(
        providers=[
            _StubProvider("gemini", RetryableVisionError("gemini", 429, "Quota exceeded"), calls),
            _StubProvider("openai", RetryableVisionError("openai", 503, "Upstream down"), calls),
            _StubProvider("openrouter", payload, calls),
        ],
        settings=Settings(allow_server_key_fallback=False),
    )
    keys = VisionKeys(
        gemini_key=SecretStr("g-key"),
        openai_key=SecretStr("o-key"),
        openrouter_key=SecretStr("r-key"),
    )

    result, provider_used = await service.extract(_sample_context(), keys)

    assert provider_used == "openrouter"
    assert result.title == "React Native Meetup"
    assert calls == ["gemini", "openai", "openrouter"]


async def test_no_failover_on_400_bad_request() -> None:
    calls: list[str] = []
    payload = _sample_event_payload()
    service = FallbackVisionService(
        providers=[
            _StubProvider(
                "gemini",
                NonRetryableVisionError("gemini", 400, "Bad image payload"),
                calls,
            ),
            _StubProvider("openai", payload, calls),
        ],
        settings=Settings(allow_server_key_fallback=False),
    )
    keys = VisionKeys(
        gemini_key=SecretStr("g-key"),
        openai_key=SecretStr("o-key"),
    )

    with pytest.raises(NonRetryableVisionError) as exc_info:
        await service.extract(_sample_context(), keys)

    assert exc_info.value.status_code == 400
    assert calls == ["gemini"]


async def test_skips_missing_keys_and_respects_server_fallback_flag() -> None:
    calls: list[str] = []
    payload = _sample_event_payload()

    # Only OpenAI header provided -> skips Gemini
    service_no_fallback = FallbackVisionService(
        providers=[
            _StubProvider("gemini", payload, calls),
            _StubProvider("openai", payload, calls),
        ],
        settings=Settings(
            allow_server_key_fallback=False,
            gemini_api_key=SecretStr("server-gemini-key"),
        ),
    )
    _, provider = await service_no_fallback.extract(
        _sample_context(), VisionKeys(openai_key=SecretStr("client-openai-key"))
    )
    assert provider == "openai"
    assert calls == ["openai"]

    # Zero keys + allow_server_key_fallback=False -> VisionConfigurationError
    with pytest.raises(VisionConfigurationError):
        await service_no_fallback.extract(_sample_context(), VisionKeys())

    # Zero keys + allow_server_key_fallback=True -> uses server Gemini key
    calls.clear()
    service_with_fallback = FallbackVisionService(
        providers=[
            _StubProvider("gemini", payload, calls),
            _StubProvider("openai", payload, calls),
        ],
        settings=Settings(
            allow_server_key_fallback=True,
            gemini_api_key=SecretStr("server-gemini-key"),
        ),
    )
    _, provider = await service_with_fallback.extract(_sample_context(), VisionKeys())
    assert provider == "gemini"
    assert calls == ["gemini"]


async def test_all_providers_exhausted_raises_with_details() -> None:
    calls: list[str] = []
    service = FallbackVisionService(
        providers=[
            _StubProvider("gemini", RetryableVisionError("gemini", 429, "Rate limit"), calls),
            _StubProvider("openai", RetryableVisionError("openai", None, "Timed out"), calls),
        ],
        settings=Settings(allow_server_key_fallback=False),
    )
    keys = VisionKeys(gemini_key=SecretStr("g"), openai_key=SecretStr("o"))

    with pytest.raises(AllVisionProvidersFailedError) as exc_info:
        await service.extract(_sample_context(), keys)

    assert len(exc_info.value.failures) == 2
    assert exc_info.value.failures[0].provider == "gemini"
    assert exc_info.value.failures[1].provider == "openai"


async def test_gemini_adapter_sends_key_in_header_and_injects_clock_context() -> None:
    captured_headers: dict[str, str] = {}
    captured_url: str = ""
    captured_body: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal captured_headers, captured_url, captured_body
        captured_headers = dict(request.headers)
        captured_url = str(request.url)
        captured_body = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "item_type": "kill_switch",
                                            "title": "Spotify Premium",
                                            "is_all_day": True,
                                            "event_start": None,
                                            "event_end": None,
                                            "venue": None,
                                            "notes": "7-day trial",
                                            "charge_date": "2026-12-09T00:00:00+08:00",
                                            "cancel_url": "spotify.com/account",
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            },
        )

    adapter = GeminiAdapter(transport=httpx.MockTransport(handler))
    secret_value = "AIzaSySecretKeyNeverInUrl"
    result = await adapter.extract(_sample_context(), secret_value)

    assert secret_value not in captured_url
    assert captured_headers.get("x-goog-api-key") == secret_value
    body_str = json.dumps(captured_body)
    assert "2026-12-02T18:30:00+08:00" in body_str
    assert "Asia/Singapore" in body_str

    assert result.item_type == ItemType.KILL_SWITCH
    assert result.cancel_url == "https://spotify.com/account"
    assert result.charge_date is not None
    assert result.charge_date.astimezone(ZoneInfo("Asia/Singapore")).hour == 9


def test_normalize_extraction_rejects_missing_dates_and_bad_end() -> None:
    tz = ZoneInfo("UTC")

    with pytest.raises(ValueError, match="event_start"):
        normalize_extraction(
            VisionExtractionPayload(item_type=ItemType.EVENT, title="No Date"),
            tz,
        )

    with pytest.raises(ValueError, match="charge_date"):
        normalize_extraction(
            VisionExtractionPayload(item_type=ItemType.KILL_SWITCH, title="No Charge Date"),
            tz,
        )

    with pytest.raises(ValueError, match="event_end"):
        normalize_extraction(
            VisionExtractionPayload(
                item_type=ItemType.EVENT,
                title="Backwards",
                event_start=datetime.fromisoformat("2026-12-10T12:00:00+00:00"),
                event_end=datetime.fromisoformat("2026-12-10T10:00:00+00:00"),
            ),
            tz,
        )


def test_vision_keys_repr_redacts_secrets() -> None:
    keys = VisionKeys(gemini_key=SecretStr("super-secret-value"))
    assert "super-secret-value" not in repr(keys)
    assert "super-secret-value" not in str(keys)
    assert repr(keys) == "VisionKeys(gemini=True, openai=False, openrouter=False)"


async def test_gemini_adapter_falls_back_across_models_on_503() -> None:
    requested_urls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requested_urls.append(str(request.url))
        if "gemini-3.8-flash" in str(request.url):
            return httpx.Response(
                503,
                json={"error": {"message": "This model is currently experiencing high demand."}},
            )
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": json.dumps(
                                        {
                                            "item_type": "event",
                                            "title": "Design Review",
                                            "is_all_day": False,
                                            "event_start": "2026-12-12T10:00:00+08:00",
                                            "event_end": None,
                                            "venue": "Zoom",
                                            "notes": None,
                                            "charge_date": None,
                                            "cancel_url": None,
                                        }
                                    )
                                }
                            ]
                        }
                    }
                ]
            },
        )

    adapter = GeminiAdapter(
        model="gemini-3.8-flash,gemini-3.5-flash-lite",
        transport=httpx.MockTransport(handler),
    )
    result = await adapter.extract(_sample_context(), "test-key")

    assert result.title == "Design Review"
    assert len(requested_urls) == 2
    assert "gemini-3.8-flash" in requested_urls[0]
    assert "gemini-3.5-flash-lite" in requested_urls[1]


def test_extract_retry_at_headers_body_and_pacific_midnight() -> None:
    from datetime import UTC

    from app.services.vision._http import extract_retry_at

    now = datetime(2026, 12, 3, 4, 0, 0, tzinfo=UTC)  # 20:00 PT on Dec 2

    # 1. Retry-After seconds
    r1 = httpx.Response(429, headers={"Retry-After": "90"})
    assert extract_retry_at("openai", r1, now_utc=now) == datetime(
        2026, 12, 3, 4, 1, 30, tzinfo=UTC
    )

    # 2. OpenAI relative duration header
    r2 = httpx.Response(429, headers={"x-ratelimit-reset-requests": "2m30s"})
    assert extract_retry_at("openai", r2, now_utc=now) == datetime(
        2026, 12, 3, 4, 2, 30, tzinfo=UTC
    )

    # 3. Gemini error.details[].retryDelay
    r3 = httpx.Response(
        429,
        json={"error": {"message": "Quota exceeded", "details": [{"retryDelay": "45s"}]}},
    )
    assert extract_retry_at("gemini", r3, now_utc=now) == datetime(
        2026, 12, 3, 4, 0, 45, tzinfo=UTC
    )

    # 4. Gemini daily quota fallback -> next midnight America/Los_Angeles (08:00 UTC in Dec PST)
    r4 = httpx.Response(429, json={"error": {"message": "Daily quota exceeded"}})
    assert extract_retry_at("gemini", r4, now_utc=now) == datetime(2026, 12, 3, 8, 0, 0, tzinfo=UTC)


async def test_fallback_service_picks_soonest_retry_at() -> None:
    from datetime import UTC, timedelta

    now = datetime.now(UTC)
    later = now + timedelta(hours=3)
    sooner = now + timedelta(minutes=5)
    calls: list[str] = []
    service = FallbackVisionService(
        providers=[
            _StubProvider(
                "gemini", RetryableVisionError("gemini", 429, "Daily limit", later), calls
            ),
            _StubProvider(
                "openai", RetryableVisionError("openai", 429, "RPM limit", sooner), calls
            ),
        ],
        settings=Settings(allow_server_key_fallback=False),
    )
    keys = VisionKeys(gemini_key=SecretStr("g"), openai_key=SecretStr("o"))

    with pytest.raises(AllVisionProvidersFailedError) as exc_info:
        await service.extract(_sample_context(), keys)

    assert exc_info.value.retry_at == sooner
