"""Add configurable billing catalog and verified subscription state.

Revision ID: 0003_billing_catalog
Revises: 0002_finsight_3_0_schema
"""

from alembic import op
import sqlalchemy as sa


revision = "0003_billing_catalog"
down_revision = "0002_finsight_3_0_schema"
branch_labels = None
depends_on = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if inspector.has_table("subscriptions"):
        existing = {column["name"] for column in inspector.get_columns("subscriptions")}
        with op.batch_alter_table("subscriptions") as batch_op:
            if "billing_verified" not in existing:
                batch_op.add_column(
                    sa.Column("billing_verified", sa.Boolean(), nullable=False, server_default=sa.false())
                )
            if "verified_at" not in existing:
                batch_op.add_column(sa.Column("verified_at", sa.DateTime(), nullable=True))

    if not inspector.has_table("plans"):
        op.create_table(
            "plans",
            sa.Column("code", sa.String(), primary_key=True),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("monthly_price_paise", sa.Integer(), nullable=False),
            sa.Column("annual_price_paise", sa.Integer(), nullable=False),
            sa.Column("features", sa.JSON(), nullable=False),
            sa.Column("entitlements", sa.JSON(), nullable=False),
            sa.Column("limits", sa.JSON(), nullable=False),
            sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("purchasable", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
            sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.func.current_timestamp()),
            sa.CheckConstraint("monthly_price_paise >= 0", name="ck_plans_monthly_price_nonnegative"),
            sa.CheckConstraint("annual_price_paise >= 0", name="ck_plans_annual_price_nonnegative"),
        )
        op.create_index("ix_plans_enabled_sort_order", "plans", ["enabled", "sort_order"])


def downgrade() -> None:
    # Keep the catalog and verification audit data; rolling back code must not erase billing state.
    pass
