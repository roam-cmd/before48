import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.item import ItemType, RepeatFrequency
from app.schemas.item import ItemResponse


class SyncItemPayload(BaseModel):
    """Full client item snapshot pushed during bidirectional cloud sync."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID
    item_type: ItemType
    title: str = Field(min_length=1, max_length=255)
    timezone: str = Field(default="UTC", max_length=64)
    provider_used: str | None = None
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
    created_at: datetime
    updated_at: datetime


class SyncCompletionPayload(BaseModel):
    """Per-day task completion entry synced across devices."""

    model_config = ConfigDict(extra="ignore")

    item_id: uuid.UUID
    completed_date: str = Field(min_length=10, max_length=10)
    completed_at: datetime


class SyncTombstonePayload(BaseModel):
    """Timestamped soft-delete tombstone for conflict-safe multi-device sync."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID
    deleted_at: datetime


class SyncRequest(BaseModel):
    """Bidirectional sync push payload from a device."""

    model_config = ConfigDict(extra="forbid")

    since: datetime | None = None
    items: list[SyncItemPayload] = Field(default_factory=list)
    deleted_item_ids: list[uuid.UUID] = Field(default_factory=list)
    deleted_items: list[SyncTombstonePayload] = Field(default_factory=list)
    completions: list[SyncCompletionPayload] = Field(default_factory=list)


class SyncResponse(BaseModel):
    """Canonical merged cloud state (or delta since `since`) returned to the syncing device."""

    server_time: datetime
    items: list[ItemResponse]
    deleted_item_ids: list[uuid.UUID]
    deleted_items: list[SyncTombstonePayload] = Field(default_factory=list)
    completions: list[SyncCompletionPayload]
