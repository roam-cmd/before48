"""add recurrence fields to items

Revision ID: 0003_add_recurrence_fields
Revises: 0002_drop_server_image_columns
Create Date: 2026-12-03 12:15:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0003_add_recurrence_fields"
down_revision: str | Sequence[str] | None = "0002_drop_server_image_columns"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.add_column(
            sa.Column(
                "repeat_frequency",
                sa.String(length=16),
                nullable=False,
                server_default="none",
            )
        )
        batch_op.add_column(
            sa.Column(
                "repeat_interval",
                sa.Integer(),
                nullable=False,
                server_default="1",
            )
        )
        batch_op.add_column(
            sa.Column("repeat_until", sa.DateTime(timezone=True), nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.drop_column("repeat_until")
        batch_op.drop_column("repeat_interval")
        batch_op.drop_column("repeat_frequency")
