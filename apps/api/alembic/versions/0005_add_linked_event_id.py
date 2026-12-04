"""add linked_event_id column for task-to-event linking

Revision ID: 0005_add_linked_event_id
Revises: 0004_add_task_completed
Create Date: 2026-12-03 14:25:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0005_add_linked_event_id"
down_revision: str | Sequence[str] | None = "0004_add_task_completed"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("items") as batch_op:
        batch_op.add_column(sa.Column("linked_event_id", sa.Uuid(), nullable=True))
    op.create_index("ix_items_linked_event_id", "items", ["linked_event_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_items_linked_event_id", table_name="items")
    with op.batch_alter_table("items") as batch_op:
        batch_op.drop_column("linked_event_id")
