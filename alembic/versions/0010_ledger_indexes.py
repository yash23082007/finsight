"""Support scoped keyset pagination, with and without a type or category."""

from alembic import op
import sqlalchemy as sa

revision = "0010_ledger_indexes"
down_revision = "0009_deleted_transactions"
branch_labels = None
depends_on = None

INDEXES = {
    "ix_transactions_user_date_id": ["user_id", "date", "id"],
    "ix_transactions_user_type_date_id": ["user_id", "type", "date", "id"],
    "ix_transactions_user_category_date_id": ["user_id", "category", "date", "id"],
}


def upgrade() -> None:
    # Local databases may already have indexes from SQLAlchemy create_all.
    existing = {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("transactions")}
    for name, columns in INDEXES.items():
        if name not in existing:
            op.create_index(name, "transactions", columns)


def downgrade() -> None:
    for name in reversed(INDEXES):
        op.drop_index(name, table_name="transactions")
