"""deleted transaction stash for undo

Revision ID: 0009_deleted_transactions
Revises: 0008_auth_attempts
"""
from alembic import op
import sqlalchemy as sa

revision = "0009_deleted_transactions"
down_revision = "0008_auth_attempts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "deleted_transactions",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("deleted_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_deleted_transactions_user_id", "deleted_transactions", ["user_id"])
    op.create_index("ix_deleted_transactions_id", "deleted_transactions", ["id"])


def downgrade() -> None:
    op.drop_index("ix_deleted_transactions_id", table_name="deleted_transactions")
    op.drop_index("ix_deleted_transactions_user_id", table_name="deleted_transactions")
    op.drop_table("deleted_transactions")
