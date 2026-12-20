"""Add recurring_marks JSON column to users for recurring-payment confirm/dismiss.

Revision ID: 0006_recurring_marks
Revises: 0005_user_alert_prefs
"""

from alembic import op
import sqlalchemy as sa


revision = "0006_recurring_marks"
down_revision = "0005_user_alert_prefs"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "recurring_marks" not in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.add_column(sa.Column("recurring_marks", sa.JSON(), nullable=True))


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "recurring_marks" in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.drop_column("recurring_marks")
