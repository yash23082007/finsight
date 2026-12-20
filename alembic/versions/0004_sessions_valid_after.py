"""Add sessions_valid_after to users for token revocation on logout.

Revision ID: 0004_sessions_valid_after
Revises: 0003_billing_catalog
"""

from alembic import op
import sqlalchemy as sa


revision = "0004_sessions_valid_after"
down_revision = "0003_billing_catalog"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "sessions_valid_after" not in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.add_column(sa.Column("sessions_valid_after", sa.Integer(), nullable=True))


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "sessions_valid_after" in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.drop_column("sessions_valid_after")
