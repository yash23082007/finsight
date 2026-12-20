"""Add anomaly_dismissals JSON column to users for anomaly dismissal.

Revision ID: 0007_anomaly_dismissals
Revises: 0006_recurring_marks
"""

from alembic import op
import sqlalchemy as sa


revision = "0007_anomaly_dismissals"
down_revision = "0006_recurring_marks"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "anomaly_dismissals" not in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.add_column(sa.Column("anomaly_dismissals", sa.JSON(), nullable=True))


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("users"):
        existing = {column["name"] for column in inspector.get_columns("users")}
        if "anomaly_dismissals" in existing:
            with op.batch_alter_table("users") as batch_op:
                batch_op.drop_column("anomaly_dismissals")
