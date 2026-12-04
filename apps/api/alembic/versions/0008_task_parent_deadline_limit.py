"""add linked_task_id, deadline_at, and time_limit_minutes columns to items

Revision ID: 0008_task_parent_deadline_limit
Revises: 0007_add_alert_lead_hours
Create Date: 2026-12-04 13:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0008_task_parent_deadline_limit"
down_revision: str | Sequence[str] | None = "0007_add_alert_lead_hours"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("items", sa.Column("linked_task_id", sa.Uuid(), nullable=True))
    op.create_index("ix_items_linked_task_id", "items", ["linked_task_id"], unique=False)
    op.add_column(
        "items",
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column("items", sa.Column("time_limit_minutes", sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column("items", "time_limit_minutes")
    op.drop_column("items", "deadline_at")
    op.drop_index("ix_items_linked_task_id", table_name="items")
    op.drop_column("items", "linked_task_id")
