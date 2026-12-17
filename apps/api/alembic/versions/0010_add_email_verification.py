"""add email verification fields to users

Revision ID: 0010_add_email_verification
Revises: 0009_add_users_and_cloud_sync
Create Date: 2026-12-17 11:25:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0010_add_email_verification"
down_revision: str | Sequence[str] | None = "0009_add_users_and_cloud_sync"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "email_verified",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "users",
        sa.Column("verification_code_hash", sa.String(length=128), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("verification_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("verification_sent_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "verification_sent_at")
    op.drop_column("users", "verification_expires_at")
    op.drop_column("users", "verification_code_hash")
    op.drop_column("users", "email_verified")
