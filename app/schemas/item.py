import uuid
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.item import CapturedItem, ItemType


def _ensure_utc_if_naive(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt


class ItemResponse(BaseModel):
    """1:1 API contract for captured Event and Kill Switch items."""

    id: uuid.UUID
    item_type: ItemType
    title: str
    image_url: str
    timezone: str
    provider_used: str | None
    is_all_day: bool
    event_start: datetime | None
    event_end: datetime | None
    venue: str | None
    notes: str | None
    charge_date: datetime | None
    cancel_url: str | None
    is_canceled: bool
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_model(cls, item: CapturedItem) -> "ItemResponse":
        return cls(
            id=item.id,
            item_type=item.item_type,
            title=item.title,
            image_url=f"/api/v1/items/{item.id}/image",
            timezone=item.timezone,
            provider_used=item.provider_used,
            is_all_day=item.is_all_day,
            event_start=_ensure_utc_if_naive(item.event_start),
            event_end=_ensure_utc_if_naive(item.event_end),
            venue=item.venue,
            notes=item.notes,
            charge_date=_ensure_utc_if_naive(item.charge_date),
            cancel_url=item.cancel_url,
            is_canceled=item.is_canceled,
            created_at=_ensure_utc_if_naive(item.created_at) or datetime.now(UTC),
            updated_at=_ensure_utc_if_naive(item.updated_at) or datetime.now(UTC),
        )


class ItemListResponse(BaseModel):
    """Collection wrapper for device-scoped items."""

    items: list[ItemResponse]
    total: int


class ItemUpdateRequest(BaseModel):
    """Partial update payload supporting inline edits and Event <-> Kill Switch switching."""

    model_config = ConfigDict(extra="forbid")

    item_type: ItemType | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)
    is_all_day: bool | None = None
    event_start: datetime | None = None
    event_end: datetime | None = None
    venue: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)
    charge_date: datetime | None = None
    cancel_url: str | None = Field(default=None, max_length=1000)
    is_canceled: bool | None = None


class ProviderFailureDetail(BaseModel):
    """Sanitized upstream failure detail for client diagnostics."""

    provider: str
    status_code: int | None = None
    reason: str


class ApiErrorResponse(BaseModel):
    """Structured error response matching mobile client expectations."""

    detail: str
    code: str
    provider_errors: list[ProviderFailureDetail] | None = None
