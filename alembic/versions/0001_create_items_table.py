"""create items table

Revision ID: 0001_create_items_table
Revises:
Create Date: 2026-12-02 18:50:00
"""
from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0001_create_items_table"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("device_id", sa.String(length=128), nullable=False),
        sa.Column("item_type", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("image_path", sa.String(length=512), nullable=False),
        sa.Column("image_mime_type", sa.String(length=64), nullable=False),
        sa.Column("timezone", sa.String(length=64), nullable=False),
        sa.Column("provider_used", sa.String(length=32), nullable=True),
        sa.Column("is_all_day", sa.Boolean(), nullable=False),
        sa.Column("event_start", sa.DateTime(timezone=True), nullable=True),
        sa.Column("event_end", sa.DateTime(timezone=True), nullable=True),
        sa.Column("venue", sa.String(length=500), nullable=True),
        sa.Column("notes", sa.String(length=2000), nullable=True),
        sa.Column("charge_date", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancel_url", sa.String(length=1000), nullable=True),
        sa.Column("is_canceled", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_items_device_id", "items", ["device_id"], unique=False)
    op.create_index("ix_items_item_type", "items", ["item_type"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_items_item_type", table_name="items")
    op.drop_index("ix_items_device_id", table_name="items")
    op.drop_table("items")
