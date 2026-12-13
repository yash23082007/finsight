from __future__ import annotations

from decimal import Decimal
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from src.database.models import Plan


DEFAULT_PLANS: tuple[dict[str, Any], ...] = (
    {
        "code": "free",
        "name": "FinSight Free",
        "monthly_price_paise": 0,
        "annual_price_paise": 0,
        "features": [
            "Manual transaction logging",
            "Dashboard and transaction history",
            "Monthly category budgets",
            "CSV, Excel, and text-based PDF statement imports",
        ],
        "entitlements": ["basic_dashboard", "transactions_crud", "csv_import"],
        "limits": {"paid_features": "not available"},
        "enabled": True,
        "purchasable": True,
        "sort_order": 0,
    },
    {
        "code": "pro",
        "name": "FinSight Pro",
        "monthly_price_paise": 9900,
        "annual_price_paise": 79900,
        "features": [
            "Paid tier preview; unavailable until verified billing and server-side entitlements are implemented."
        ],
        "entitlements": [],
        "limits": {"paid_features": "not available"},
        "enabled": True,
        "purchasable": False,
        "sort_order": 10,
    },
    {
        "code": "family",
        "name": "FinSight Family",
        "monthly_price_paise": 14900,
        "annual_price_paise": 129900,
        "features": [
            "Family tier preview; unavailable until family accounts and verified billing are implemented."
        ],
        "entitlements": [],
        "limits": {"paid_features": "not available"},
        "enabled": True,
        "purchasable": False,
        "sort_order": 20,
    },
)


def seed_plan_catalog(db: Session | None = None, mongo: Any = None) -> None:
    """Insert default plans once; never overwrite operator-configured catalog values."""
    if mongo:
        mongo.seed_plans(DEFAULT_PLANS)
        return
    if db is None:
        return

    try:
        existing_codes = {code for (code,) in db.query(Plan.code).all()}
        for values in DEFAULT_PLANS:
            if values["code"] not in existing_codes:
                db.add(Plan(**values))
        db.commit()
    except IntegrityError:
        # Another application worker can seed the same new rows at startup.
        db.rollback()
        seeded_codes = {code for (code,) in db.query(Plan.code).all()}
        if any(values["code"] not in seeded_codes for values in DEFAULT_PLANS):
            raise


def _plan_to_info(plan: Plan | dict[str, Any]) -> dict[str, Any]:
    def get(field: str, default: Any = None) -> Any:
        return plan.get(field, default) if isinstance(plan, dict) else getattr(plan, field, default)

    return {
        "code": get("code"),
        "name": get("name"),
        "price_inr_monthly": Decimal(int(get("monthly_price_paise", 0))) / Decimal(100),
        "price_inr_annual": Decimal(int(get("annual_price_paise", 0))) / Decimal(100),
        "features": list(get("features", []) or []),
        "limits": dict(get("limits", {}) or {}),
        "purchasable": bool(get("purchasable", False)),
    }


def list_plan_info(db: Session | None = None, mongo: Any = None) -> list[dict[str, Any]]:
    if mongo:
        plans = mongo.list_plans(enabled_only=True)
    elif db is not None:
        plans = db.query(Plan).filter(Plan.enabled.is_(True)).order_by(Plan.sort_order, Plan.code).all()
    else:
        plans = []
    return [_plan_to_info(plan) for plan in plans]


def get_plan(db: Session | None, code: str, mongo: Any = None) -> Plan | dict[str, Any] | None:
    if mongo:
        return mongo.get_plan(code)
    return db.query(Plan).filter(Plan.code == code).first() if db is not None else None
