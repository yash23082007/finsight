"""Adopt the existing FinSight relational schema without dropping user data.

Revision ID: 0001_legacy_schema
Revises:
"""

from alembic import op
import sqlalchemy as sa


revision = "0001_legacy_schema"
down_revision = None
branch_labels = None
depends_on = None


def _columns(table_name: str) -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table_name)}


def _indexes(table_name: str) -> set[str]:
    return {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(table_name)}


def _create_index_if_missing(table: str, name: str, columns: list[str], *, unique: bool = False) -> None:
    if name not in _indexes(table):
        op.create_index(name, table, columns, unique=unique)


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    if not inspector.has_table("users"):
        op.create_table(
            "users",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("email", sa.String(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("password_hash", sa.String(), nullable=False),
        )
    if not inspector.has_table("transactions"):
        op.create_table(
            "transactions",
            sa.Column("id", sa.String(), primary_key=True),
            sa.Column("date", sa.Date(), nullable=True),
            sa.Column("description", sa.String(), nullable=True),
            sa.Column("amount", sa.Numeric(12, 2), nullable=True),
            sa.Column("type", sa.String(), nullable=True),
            sa.Column("category", sa.String(), nullable=True),
            sa.Column("payment_method", sa.String(), nullable=True),
            sa.Column("merchant", sa.String(), nullable=True),
            sa.Column("notes", sa.Text(), nullable=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        )
    elif "user_id" not in _columns("transactions"):
        with op.batch_alter_table("transactions") as batch_op:
            batch_op.add_column(sa.Column("user_id", sa.Integer(), nullable=True))
            batch_op.create_foreign_key("fk_transactions_user_id_users", "users", ["user_id"], ["id"])

    if not inspector.has_table("budgets"):
        op.create_table(
            "budgets",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("category", sa.String(), nullable=True),
            sa.Column("amount", sa.Numeric(12, 2), nullable=True),
            sa.Column("month_year", sa.String(), nullable=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        )
    elif "user_id" not in _columns("budgets"):
        with op.batch_alter_table("budgets") as batch_op:
            batch_op.add_column(sa.Column("user_id", sa.Integer(), nullable=True))
            batch_op.create_foreign_key("fk_budgets_user_id_users", "users", ["user_id"], ["id"])

    _create_index_if_missing("users", "ix_users_email", ["email"], unique=True)
    _create_index_if_missing("users", "ix_users_id", ["id"])
    for column in ("date", "description", "type", "category", "user_id", "id"):
        _create_index_if_missing("transactions", f"ix_transactions_{column}", [column])
    for column in ("category", "month_year", "user_id", "id"):
        _create_index_if_missing("budgets", f"ix_budgets_{column}", [column])


def downgrade() -> None:
    # This revision adopts pre-existing tables and must never remove application data.
    pass
