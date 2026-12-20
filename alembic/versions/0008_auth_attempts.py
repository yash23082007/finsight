"""auth attempt windows

Revision ID: 0008
Revises: 0007
Create Date: 2026-10-25
"""
from alembic import op
import sqlalchemy as sa

revision = "0008_auth_attempts"
down_revision = "0007_anomaly_dismissals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "auth_attempts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("bucket_key", sa.String(length=64), nullable=False),
        sa.Column("attempted_at", sa.Float(), nullable=False),
    )
    op.create_index("ix_auth_attempts_bucket_key", "auth_attempts", ["bucket_key"])
    op.create_index("ix_auth_attempts_id", "auth_attempts", ["id"])


def downgrade() -> None:
    op.drop_index("ix_auth_attempts_id", table_name="auth_attempts")
    op.drop_index("ix_auth_attempts_bucket_key", table_name="auth_attempts")
    op.drop_table("auth_attempts")
