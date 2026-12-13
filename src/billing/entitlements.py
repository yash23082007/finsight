from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from src.billing.catalog import get_plan
from src.database.models import Plan, Subscription


def _value(record: Any, key: str, default: Any = None) -> Any:
    return record.get(key, default) if isinstance(record, dict) else getattr(record, key, default)


def resolve_entitlements(
    db: Session | None,
    user_id: int,
    mongo: Any = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Resolve access from verified, current billing state; account tier is never evidence."""
    free_plan = get_plan(db, "free", mongo)
    free_entitlements = list(_value(free_plan, "entitlements", []) or [])
    if mongo or db is None:
        return {
            "plan_code": "free",
            "status": "active",
            "current_period_end": None,
            "entitlements": free_entitlements,
        }

    subscription = (
        db.query(Subscription)
        .filter(Subscription.user_id == user_id)
        .order_by(Subscription.created_at.desc(), Subscription.id.desc())
        .first()
    )
    if subscription is None or subscription.plan_code == "free":
        return {
            "plan_code": "free",
            "status": "active",
            "current_period_end": None,
            "entitlements": free_entitlements,
        }

    current_time = now or datetime.utcnow()
    plan = get_plan(db, subscription.plan_code)
    verified = bool(
        subscription.billing_verified
        and subscription.verified_at
        and subscription.razorpay_subscription_id
    )
    in_period = bool(
        subscription.current_period_end
        and subscription.current_period_end > current_time
    )
    available = bool(plan and _value(plan, "enabled", False) and _value(plan, "purchasable", False))
    if subscription.status == "active" and verified and in_period and available:
        return {
            "plan_code": subscription.plan_code,
            "status": "active",
            "current_period_end": subscription.current_period_end,
            "entitlements": list(_value(plan, "entitlements", []) or []),
        }

    status = subscription.status
    if status == "active" and not in_period:
        status = "expired"
    elif status == "active" and not verified:
        status = "pending"
    return {
        "plan_code": "free",
        "status": status,
        "current_period_end": None,
        "entitlements": free_entitlements,
    }


def has_entitlement(
    db: Session | None,
    user_id: int,
    entitlement: str,
    mongo: Any = None,
) -> bool:
    access = resolve_entitlements(db, user_id, mongo=mongo)
    return entitlement in access["entitlements"]
