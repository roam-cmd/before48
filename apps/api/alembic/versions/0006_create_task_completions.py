"""create task_completions table for analytics heatmap and streaks

Revision ID: 0006_create_task_completions
Revises: 0005_add_linked_event_id
Create Date: 2026-12-03 15:05:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0006_create_task_completions"
down_revision: str | Sequence[str] | None = "0005_add_linked_event_id"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "task_completions",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("device_id", sa.String(length=128), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("completed_date", sa.String(length=10), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_task_completions_device_id", "task_completions", ["device_id"], unique=False
    )
    op.create_index(
        "ix_task_completions_item_id", "task_completions", ["item_id"], unique=False
    )
    op.create_index(
        "ix_task_completions_completed_date",
        "task_completions",
        ["completed_date"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_task_completions_completed_date", table_name="task_completions")
    op.drop_index("ix_task_completions_item_id", table_name="task_completions")
    op.drop_index("ix_task_completions_device_id", table_name="task_completions")
    op.drop_table("task_completions")
