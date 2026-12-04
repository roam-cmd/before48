"""add alert_lead_hours column to items for customizable Kill Switch timing

Revision ID: 0007_add_alert_lead_hours
Revises: 0006_create_task_completions
Create Date: 2026-12-03 23:05:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0007_add_alert_lead_hours"
down_revision: str | Sequence[str] | None = "0006_create_task_completions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "items",
        sa.Column("alert_lead_hours", sa.Integer(), nullable=False, server_default="48"),
    )


def downgrade() -> None:
    op.drop_column("items", "alert_lead_hours")
