from __future__ import annotations

from datetime import datetime
from sqlalchemy import (
    Boolean,
    Column,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    Index,
    JSON,
    Numeric,
    String,
    Text,
    CheckConstraint,
)
from .connection import Base


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    name = Column(String, nullable=False)
    password_hash = Column(String, nullable=False)
    tier = Column(String, default="free", nullable=True)
    role = Column(String, default="user", nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)
    sessions_valid_after = Column(Integer, nullable=True)
    alert_prefs = Column(JSON, nullable=True)
    recurring_marks = Column(JSON, nullable=True)
    anomaly_dismissals = Column(JSON, nullable=True)


class Transaction(Base):
    __tablename__ = "transactions"

    id = Column(String, primary_key=True, index=True)
    date = Column(Date, index=True)
    description = Column(String, index=True)
    amount = Column(Numeric(12, 2))
    type = Column(String, index=True)
    category = Column(String, index=True)
    payment_method = Column(String)
    merchant = Column(String)
    notes = Column(Text, nullable=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    normalized_description = Column(String, nullable=True)
    subcategory = Column(String, nullable=True)
    vpa = Column(String, nullable=True)
    source_document = Column(String, nullable=True)
    import_batch_id = Column(String, nullable=True, index=True)
    categorization_confidence = Column(Numeric(4, 2), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class Budget(Base):
    __tablename__ = "budgets"

    id = Column(Integer, primary_key=True, index=True)
    category = Column(String, index=True)
    amount = Column(Numeric(12, 2))
    month_year = Column(String, index=True)  # Format: YYYY-MM
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class SavingsGoal(Base):
    __tablename__ = "savings_goals"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    title = Column(String, nullable=False)
    target_amount = Column(Numeric(12, 2), nullable=False)
    current_amount = Column(Numeric(12, 2), default=0.00, nullable=False)
    target_date = Column(Date, nullable=True)
    category = Column(String, default="General", nullable=False)
    status = Column(String, default="active", nullable=False)  # active, completed, archived
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    alert_type = Column(String, nullable=False)  # budget_threshold, anomaly, bill_spike, goal_behind
    severity = Column(String, default="info", nullable=False)  # info, warning, critical
    title = Column(String, nullable=False)
    message = Column(Text, nullable=False)
    is_read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class Subscription(Base):
    __tablename__ = "subscriptions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    plan_code = Column(String, default="free", nullable=False)  # free, pro, family
    status = Column(String, default="active", nullable=False)  # active, past_due, canceled
    razorpay_subscription_id = Column(String, nullable=True)
    current_period_end = Column(DateTime, nullable=True)
    billing_verified = Column(Boolean, default=False, nullable=False)
    verified_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class Plan(Base):
    __tablename__ = "plans"
    __table_args__ = (
        CheckConstraint("monthly_price_paise >= 0", name="ck_plans_monthly_price_nonnegative"),
        CheckConstraint("annual_price_paise >= 0", name="ck_plans_annual_price_nonnegative"),
        Index("ix_plans_enabled_sort_order", "enabled", "sort_order"),
    )

    code = Column(String, primary_key=True)
    name = Column(String, nullable=False)
    monthly_price_paise = Column(Integer, nullable=False, default=0)
    annual_price_paise = Column(Integer, nullable=False, default=0)
    features = Column(JSON, nullable=False, default=list)
    entitlements = Column(JSON, nullable=False, default=list)
    limits = Column(JSON, nullable=False, default=dict)
    enabled = Column(Boolean, nullable=False, default=True)
    purchasable = Column(Boolean, nullable=False, default=False)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)


class Payment(Base):
    __tablename__ = "payments"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    razorpay_payment_id = Column(String, nullable=True)
    razorpay_order_id = Column(String, nullable=True)
    amount = Column(Numeric(12, 2), nullable=False)
    currency = Column(String, default="INR", nullable=False)
    status = Column(String, default="created", nullable=False)  # created, captured, failed, refunded
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class ImportBatch(Base):
    __tablename__ = "import_batches"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    filename = Column(String, nullable=False)
    file_type = Column(String, nullable=False)  # csv, excel, pdf
    total_records = Column(Integer, default=0, nullable=False)
    inserted_records = Column(Integer, default=0, nullable=False)
    duplicate_records = Column(Integer, default=0, nullable=False)
    status = Column(String, default="completed", nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=True)


class AuthAttempt(Base):
    __tablename__ = "auth_attempts"

    id = Column(Integer, primary_key=True, index=True)
    bucket_key = Column(String(64), nullable=False, index=True)
    attempted_at = Column(Float, nullable=False)


class DeletedTransaction(Base):
    __tablename__ = "deleted_transactions"

    id = Column(String, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    payload = Column(JSON, nullable=False)
    deleted_at = Column(DateTime, default=datetime.utcnow, nullable=False)
