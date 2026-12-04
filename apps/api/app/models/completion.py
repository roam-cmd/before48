import uuid
from datetime import UTC, datetime

from sqlalchemy import Column, DateTime
from sqlmodel import Field, SQLModel


class TaskCompletion(SQLModel, table=True):
    """Per-day completion log enabling streaks and Bklit-style activity heatmaps."""

    __tablename__ = "task_completions"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID | None = Field(default=None, index=True)
    device_id: str = Field(index=True, max_length=128)
    item_id: uuid.UUID = Field(index=True)
    completed_date: str = Field(index=True, max_length=10)  # YYYY-MM-DD in item/client tz
    completed_at: datetime = Field(
        default_factory=lambda: datetime.now(UTC),
        sa_column=Column(DateTime(timezone=True), nullable=False),
    )
