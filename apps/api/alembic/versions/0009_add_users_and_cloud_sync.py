"""add users table and cloud sync columns (user_id, deleted_at)

Revision ID: 0009_add_users_and_cloud_sync
Revises: 0008_task_parent_deadline_limit
Create Date: 2026-12-04 15:23:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0009_add_users_and_cloud_sync"
down_revision: str | Sequence[str] | None = "0008_task_parent_deadline_limit"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True, nullable=False),
        sa.Column("email", sa.String(length=255), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.add_column("items", sa.Column("user_id", sa.Uuid(), nullable=True))
    op.create_index("ix_items_user_id", "items", ["user_id"], unique=False)
    op.add_column("items", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))

    op.add_column("task_completions", sa.Column("user_id", sa.Uuid(), nullable=True))
    op.create_index(
        "ix_task_completions_user_id", "task_completions", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index("ix_task_completions_user_id", table_name="task_completions")
    op.drop_column("task_completions", "user_id")

    op.drop_column("items", "deleted_at")
    op.drop_index("ix_items_user_id", table_name="items")
    op.drop_column("items", "user_id")

    op.drop_index("ix_users_email", table_name="users")
    op.drop_table("users")
