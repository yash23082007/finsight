"""Add alert_prefs JSON column to users for user-controlled alert settings.

Revision ID: 0005_user_alert_prefs
Revises: 0004_sessions_valid_after
"""

from alembic import op
import sqlalchemy as sa


revision = "0005_user_alert_prefs"
down_revision = "0004_sessions_valid_after"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "alert_prefs" not in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.add_column(sa.Column("alert_prefs", sa.JSON(), nullable=True))


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "alert_prefs" in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.drop_column("alert_prefs")
