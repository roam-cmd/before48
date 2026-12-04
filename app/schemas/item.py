import uuid
from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.item import CapturedItem, ItemType, RepeatFrequency
from app.schemas.vision import VisionExtractionPayload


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
    timezone: str
    provider_used: str | None
    is_all_day: bool
    event_start: datetime | None
    event_end: datetime | None
    venue: str | None
    notes: str | None
    charge_date: datetime | None
    cancel_url: str | None
    alert_lead_hours: int
    is_canceled: bool
    is_completed: bool
    linked_event_id: uuid.UUID | None
    linked_task_id: uuid.UUID | None
    deadline_at: datetime | None
    time_limit_minutes: int | None
    repeat_frequency: RepeatFrequency
    repeat_interval: int
    repeat_until: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_model(cls, item: CapturedItem) -> "ItemResponse":
        return cls(
            id=item.id,
            item_type=item.item_type,
            title=item.title,
            timezone=item.timezone,
            provider_used=item.provider_used,
            is_all_day=item.is_all_day,
            event_start=_ensure_utc_if_naive(item.event_start),
            event_end=_ensure_utc_if_naive(item.event_end),
            venue=item.venue,
            notes=item.notes,
            charge_date=_ensure_utc_if_naive(item.charge_date),
            cancel_url=item.cancel_url,
            alert_lead_hours=item.alert_lead_hours,
            is_canceled=item.is_canceled,
            is_completed=item.is_completed,
            linked_event_id=item.linked_event_id,
            linked_task_id=item.linked_task_id,
            deadline_at=_ensure_utc_if_naive(item.deadline_at),
            time_limit_minutes=item.time_limit_minutes,
            repeat_frequency=item.repeat_frequency,
            repeat_interval=item.repeat_interval,
            repeat_until=_ensure_utc_if_naive(item.repeat_until),
            created_at=_ensure_utc_if_naive(item.created_at) or datetime.now(UTC),
            updated_at=_ensure_utc_if_naive(item.updated_at) or datetime.now(UTC),
        )


class ItemListResponse(BaseModel):
    """Collection wrapper for device-scoped items."""

    items: list[ItemResponse]
    total: int


class ItemCreateRequest(BaseModel):
    """Manual creation payload for an Event or Kill Switch without a screenshot."""

    model_config = ConfigDict(extra="forbid")

    item_type: ItemType
    title: str = Field(min_length=1, max_length=255)
    timezone: str = Field(default="UTC", min_length=1, max_length=64)
    is_all_day: bool = False
    event_start: datetime | None = None
    event_end: datetime | None = None
    venue: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)
    charge_date: datetime | None = None
    cancel_url: str | None = Field(default=None, max_length=1000)
    alert_lead_hours: int = Field(default=48, ge=1, le=2160)
    is_canceled: bool = False
    is_completed: bool = False
    linked_event_id: uuid.UUID | None = None
    linked_task_id: uuid.UUID | None = None
    deadline_at: datetime | None = None
    time_limit_minutes: int | None = Field(default=None, ge=1, le=1440)
    repeat_frequency: RepeatFrequency = RepeatFrequency.NONE
    repeat_interval: int = Field(default=1, ge=1, le=365)
    repeat_until: datetime | None = None


class ItemBatchCreateRequest(BaseModel):
    """Batch creation payload for saving multiple reviewed items at once."""

    model_config = ConfigDict(extra="forbid")

    items: list[ItemCreateRequest] = Field(min_length=1, max_length=30)


class ExtractPreviewResponse(BaseModel):
    """Preview of 1 or more items extracted from a screenshot before saving."""

    items: list[VisionExtractionPayload]
    provider_used: str
    timezone: str


class ItemBulkDeleteRequest(BaseModel):
    """Bulk delete payload for removing multiple device-scoped items at once."""

    model_config = ConfigDict(extra="forbid")

    item_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


class ItemBulkDeleteResponse(BaseModel):
    """Summary of how many items were deleted in a bulk delete."""

    deleted_count: int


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
    alert_lead_hours: int | None = Field(default=None, ge=1, le=2160)
    is_canceled: bool | None = None
    is_completed: bool | None = None
    linked_event_id: uuid.UUID | None = None
    linked_task_id: uuid.UUID | None = None
    deadline_at: datetime | None = None
    time_limit_minutes: int | None = Field(default=None, ge=1, le=1440)
    repeat_frequency: RepeatFrequency | None = None
    repeat_interval: int | None = Field(default=None, ge=1, le=365)
    repeat_until: datetime | None = None


class ProviderFailureDetail(BaseModel):
    """Sanitized upstream failure detail for client diagnostics."""

    provider: str
    status_code: int | None = None
    reason: str
    retry_at: datetime | None = None


class ApiErrorResponse(BaseModel):
    """Structured error response matching mobile client expectations."""

    detail: str
    code: str
    provider_errors: list[ProviderFailureDetail] | None = None
    retry_at: datetime | None = None
