"""add composite indexes for fast delta sync queries

Revision ID: 0012_add_sync_indexes
Revises: 0011_add_password_reset_fields
Create Date: 2026-12-21 08:33:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0012_add_sync_indexes"
down_revision: str | Sequence[str] | None = "0011_add_password_reset_fields"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_items_user_updated_at", "items", ["user_id", "updated_at"], unique=False)
    op.create_index("ix_items_user_deleted_at", "items", ["user_id", "deleted_at"], unique=False)
    op.create_index(
        "ix_task_completions_user_completed_at",
        "task_completions",
        ["user_id", "completed_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_task_completions_user_completed_at", table_name="task_completions")
    op.drop_index("ix_items_user_deleted_at", table_name="items")
    op.drop_index("ix_items_user_updated_at", table_name="items")
