"""drop server image columns for device-only proof storage

Revision ID: 0002_drop_server_image_columns
Revises: 0001_create_items_table
Create Date: 2026-12-03 11:55:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002_drop_server_image_columns"
down_revision: str | Sequence[str] | None = "0001_create_items_table"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.drop_column("image_path")
        batch_op.drop_column("image_mime_type")


def downgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.add_column(
            sa.Column(
                "image_mime_type",
                sa.String(length=64),
                nullable=False,
                server_default="image/jpeg",
            )
        )
        batch_op.add_column(
            sa.Column(
                "image_path",
                sa.String(length=512),
                nullable=False,
                server_default="",
            )
        )
