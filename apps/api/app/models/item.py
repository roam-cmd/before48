import uuid
from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import Column, DateTime, Integer, String
from sqlmodel import Field, SQLModel


class ItemType(StrEnum):
    """Supported screenshot classification flows."""

    EVENT = "event"
    KILL_SWITCH = "kill_switch"
    TASK = "task"


class RepeatFrequency(StrEnum):
    """Supported recurrence frequencies for events and subscriptions."""

    NONE = "none"
    DAILY = "daily"
    WEEKLY = "weekly"
    MONTHLY = "monthly"
    YEARLY = "yearly"


class CapturedItem(SQLModel, table=True):
    """Unified persisted item representing either an Event or a Kill Switch."""

    __tablename__ = "items"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID | None = Field(default=None, index=True)
    device_id: str = Field(index=True, max_length=128)
    item_type: ItemType = Field(sa_column=Column(String(32), nullable=False, index=True))
    title: str = Field(max_length=255)
    timezone: str = Field(default="UTC", max_length=64)
    provider_used: str | None = Field(default=None, max_length=32)

    is_all_day: bool = Field(default=False)
    event_start: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    event_end: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    venue: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)

    charge_date: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    cancel_url: str | None = Field(default=None, max_length=1000)
    alert_lead_hours: int = Field(
        default=48,
        sa_column=Column(Integer, nullable=False, server_default="48"),
    )
    is_canceled: bool = Field(default=False)
    is_completed: bool = Field(default=False)
    linked_event_id: uuid.UUID | None = Field(default=None, index=True)
    linked_task_id: uuid.UUID | None = Field(default=None, index=True)
    deadline_at: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    time_limit_minutes: int | None = Field(
        default=None, sa_column=Column(Integer, nullable=True)
    )

    repeat_frequency: RepeatFrequency = Field(
        default=RepeatFrequency.NONE,
        sa_column=Column(String(16), nullable=False, server_default="none"),
    )
    repeat_interval: int = Field(
        default=1,
        sa_column=Column(Integer, nullable=False, server_default="1"),
    )
    repeat_until: datetime | None = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(UTC),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(UTC),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
    deleted_at: datetime | None = Field(
        default=None,
        sa_column=Column(DateTime(timezone=True), nullable=True),
    )
