"""add password reset otp fields to users

Revision ID: 0011_add_password_reset_fields
Revises: 0010_add_email_verification
Create Date: 2026-12-19 17:45:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0011_add_password_reset_fields"
down_revision: str | Sequence[str] | None = "0010_add_email_verification"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("reset_code_hash", sa.String(length=128), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("reset_expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("reset_sent_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "reset_sent_at")
    op.drop_column("users", "reset_expires_at")
    op.drop_column("users", "reset_code_hash")
