"""Add FinSight 3.0 tables and canonical columns safely without dropping data.

Revision ID: 0002_finsight_3_0_schema
Revises: 0001_legacy_schema
"""

from alembic import op
import sqlalchemy as sa


revision = "0002_finsight_3_0_schema"
down_revision = "0001_legacy_schema"
branch_labels = None
depends_on = None


def _columns(table_name: str) -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns(table_name)}


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    # 1. Update users table
    if inspector.has_table("users"):
        existing_cols = _columns("users")
        with op.batch_alter_table("users") as batch_op:
            if "tier" not in existing_cols:
                batch_op.add_column(sa.Column("tier", sa.String(), nullable=True, server_default="free"))
            if "role" not in existing_cols:
                batch_op.add_column(sa.Column("role", sa.String(), nullable=True, server_default="user"))
            if "created_at" not in existing_cols:
                batch_op.add_column(sa.Column("created_at", sa.DateTime(), nullable=True))

    # 2. Update transactions table
    if inspector.has_table("transactions"):
        existing_tx_cols = _columns("transactions")
        with op.batch_alter_table("transactions") as batch_op:
            if "normalized_description" not in existing_tx_cols:
                batch_op.add_column(sa.Column("normalized_description", sa.String(), nullable=True))
            if "subcategory" not in existing_tx_cols:
                batch_op.add_column(sa.Column("subcategory", sa.String(), nullable=True))
            if "vpa" not in existing_tx_cols:
                batch_op.add_column(sa.Column("vpa", sa.String(), nullable=True))
            if "source_document" not in existing_tx_cols:
                batch_op.add_column(sa.Column("source_document", sa.String(), nullable=True))
            if "import_batch_id" not in existing_tx_cols:
                batch_op.add_column(sa.Column("import_batch_id", sa.String(), nullable=True))
            if "categorization_confidence" not in existing_tx_cols:
                batch_op.add_column(sa.Column("categorization_confidence", sa.Numeric(4, 2), nullable=True))
            if "created_at" not in existing_tx_cols:
                batch_op.add_column(sa.Column("created_at", sa.DateTime(), nullable=True))

    # 3. Update budgets table
    if inspector.has_table("budgets"):
        existing_b_cols = _columns("budgets")
        with op.batch_alter_table("budgets") as batch_op:
            if "created_at" not in existing_b_cols:
                batch_op.add_column(sa.Column("created_at", sa.DateTime(), nullable=True))

    # 4. Create savings_goals table
    if not inspector.has_table("savings_goals"):
        op.create_table(
            "savings_goals",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("title", sa.String(), nullable=False),
            sa.Column("target_amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("current_amount", sa.Numeric(12, 2), nullable=False, server_default="0.00"),
            sa.Column("target_date", sa.Date(), nullable=True),
            sa.Column("category", sa.String(), nullable=False, server_default="General"),
            sa.Column("status", sa.String(), nullable=False, server_default="active"),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_savings_goals_id", "savings_goals", ["id"])
        op.create_index("ix_savings_goals_user_id", "savings_goals", ["user_id"])

    # 5. Create alerts table
    if not inspector.has_table("alerts"):
        op.create_table(
            "alerts",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("alert_type", sa.String(), nullable=False),
            sa.Column("severity", sa.String(), nullable=False, server_default="info"),
            sa.Column("title", sa.String(), nullable=False),
            sa.Column("message", sa.Text(), nullable=False),
            sa.Column("is_read", sa.Boolean(), nullable=False, server_default=sa.text("0")),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_alerts_id", "alerts", ["id"])
        op.create_index("ix_alerts_user_id", "alerts", ["user_id"])

    # 6. Create subscriptions table
    if not inspector.has_table("subscriptions"):
        op.create_table(
            "subscriptions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("plan_code", sa.String(), nullable=False, server_default="free"),
            sa.Column("status", sa.String(), nullable=False, server_default="active"),
            sa.Column("razorpay_subscription_id", sa.String(), nullable=True),
            sa.Column("current_period_end", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_subscriptions_id", "subscriptions", ["id"])
        op.create_index("ix_subscriptions_user_id", "subscriptions", ["user_id"])

    # 7. Create payments table
    if not inspector.has_table("payments"):
        op.create_table(
            "payments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("razorpay_payment_id", sa.String(), nullable=True),
            sa.Column("razorpay_order_id", sa.String(), nullable=True),
            sa.Column("amount", sa.Numeric(12, 2), nullable=False),
            sa.Column("currency", sa.String(), nullable=False, server_default="INR"),
            sa.Column("status", sa.String(), nullable=False, server_default="created"),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_payments_id", "payments", ["id"])
        op.create_index("ix_payments_user_id", "payments", ["user_id"])

    # 8. Create import_batches table
    if not inspector.has_table("import_batches"):
        op.create_table(
            "import_batches",
            sa.Column("id", sa.String(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("filename", sa.String(), nullable=False),
            sa.Column("file_type", sa.String(), nullable=False),
            sa.Column("total_records", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("inserted_records", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("duplicate_records", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("status", sa.String(), nullable=False, server_default="completed"),
            sa.Column("created_at", sa.DateTime(), nullable=True),
        )
        op.create_index("ix_import_batches_id", "import_batches", ["id"])
        op.create_index("ix_import_batches_user_id", "import_batches", ["user_id"])


def downgrade() -> None:
    pass
