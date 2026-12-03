from datetime import datetime
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from app.models.item import ItemType, RepeatFrequency

_URL_PLACEHOLDERS = {"unknown", "n/a", "na", "none", "null", "-", ""}


class VisionExtractionPayload(BaseModel):
    """Strict structured output expected from every Vision LLM provider."""

    model_config = ConfigDict(extra="forbid")

    item_type: ItemType
    title: str = Field(min_length=1, max_length=255)
    is_all_day: bool = False
    event_start: datetime | None = None
    event_end: datetime | None = None
    venue: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)
    charge_date: datetime | None = None
    cancel_url: str | None = Field(default=None, max_length=1000)
    repeat_frequency: RepeatFrequency = RepeatFrequency.NONE
    repeat_interval: int = Field(default=1, ge=1, le=365)
    repeat_until: datetime | None = None


class VisionBatchExtractionPayload(BaseModel):
    """Multi-item wrapper returned when a screenshot contains 1 or more items."""

    model_config = ConfigDict(extra="forbid")

    items: list[VisionExtractionPayload] = Field(min_length=1, max_length=30)


def _clean_optional_str(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped or None


def normalize_cancel_url(value: str | None) -> str | None:
    """Normalize and validate an HTTP/HTTPS cancellation URL."""
    cleaned = _clean_optional_str(value)
    if cleaned is None or cleaned.lower() in _URL_PLACEHOLDERS:
        return None

    candidate = cleaned if "://" in cleaned else f"https://{cleaned}"
    parsed = urlparse(candidate)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Invalid cancel_url: must be an http or https URL.")
    if "." not in parsed.netloc and not parsed.netloc.startswith("localhost"):
        raise ValueError("Invalid cancel_url: missing domain.")
    return candidate


def ensure_aware_datetime(dt: datetime | None, tz: ZoneInfo) -> datetime | None:
    """Attach client timezone to naive datetimes without shifting clock time."""
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=tz)
    return dt


def normalize_extraction(
    payload: VisionExtractionPayload, client_tz: ZoneInfo
) -> VisionExtractionPayload:
    """Trim strings, localize naive timestamps, and enforce flow-specific invariants."""
    title = payload.title.strip()
    if not title:
        raise ValueError("title must not be blank.")

    venue = _clean_optional_str(payload.venue)
    notes = _clean_optional_str(payload.notes)
    cancel_url = normalize_cancel_url(payload.cancel_url)

    event_start = ensure_aware_datetime(payload.event_start, client_tz)
    event_end = ensure_aware_datetime(payload.event_end, client_tz)
    charge_date = ensure_aware_datetime(payload.charge_date, client_tz)

    repeat_frequency = payload.repeat_frequency
    repeat_interval = 1 if repeat_frequency == RepeatFrequency.NONE else payload.repeat_interval
    repeat_until = (
        None
        if repeat_frequency == RepeatFrequency.NONE
        else ensure_aware_datetime(payload.repeat_until, client_tz)
    )

    if payload.item_type == ItemType.EVENT:
        if event_start is None:
            raise ValueError("event_start is required when item_type is 'event'.")
        if event_end is not None and event_end < event_start:
            raise ValueError("event_end must not precede event_start.")
    elif payload.item_type == ItemType.TASK:
        if event_start is None:
            raise ValueError("event_start (due date) is required when item_type is 'task'.")
    elif payload.item_type == ItemType.KILL_SWITCH:
        if charge_date is None:
            raise ValueError("charge_date is required when item_type is 'kill_switch'.")
        if payload.is_all_day:
            local_charge = charge_date.astimezone(client_tz)
            if local_charge.hour == 0 and local_charge.minute == 0 and local_charge.second == 0:
                charge_date = local_charge.replace(hour=9, minute=0, second=0, microsecond=0)

    return VisionExtractionPayload(
        item_type=payload.item_type,
        title=title,
        is_all_day=payload.is_all_day,
        event_start=event_start,
        event_end=event_end,
        venue=venue,
        notes=notes,
        charge_date=charge_date,
        cancel_url=cancel_url,
        repeat_frequency=repeat_frequency,
        repeat_interval=repeat_interval,
        repeat_until=repeat_until,
    )


def normalize_batch_extraction(
    items: list[VisionExtractionPayload], client_tz: ZoneInfo
) -> list[VisionExtractionPayload]:
    """Normalize every extracted item in a multi-item screenshot response."""
    if not items:
        raise ValueError("Extraction returned zero items.")
    return [normalize_extraction(item, client_tz) for item in items]
