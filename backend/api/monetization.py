from __future__ import annotations

from datetime import datetime
from typing import Any
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db, store
from backend.schemas.monetization import (
    PlanInfo,
    RazorpayOrderCreate,
    RazorpayOrderResponse,
    RazorpayPaymentVerify,
    SubscriptionResponse,
)
from src.database.models import Subscription, Transaction, User

router = APIRouter(prefix="/api/monetization", tags=["monetization"])

PLANS: dict[str, dict[str, Any]] = {
    "free": {
        "code": "free",
        "name": "FinSight Free",
        "price_inr_monthly": 0,
        "price_inr_annual": 0,
        "features": [
            "Manual transaction logging",
            "Core dashboard & charts",
            "Category budget tracking",
            "Standard CSV import",
            "30-day history view",
        ],
        "limits": {"ai_requests": 5, "statement_imports": 3},
    },
    "pro": {
        "code": "pro",
        "name": "FinSight Pro",
        "price_inr_monthly": 99,
        "price_inr_annual": 799,
        "features": [
            "AI Financial Co-Pilot with Tool Calling",
            "Statistical & ML Spending Anomaly Detection",
            "Cash-Flow Forecasting with Confidence Bounds",
            "PDF, Excel & Bank Statement OCR Ingestion",
            "UPI & Merchant Normalization Pipeline",
            "What-If Financial Goal Simulations",
            "One-click Batch Import Rollback",
            "Unlimited Reports & Exports",
        ],
        "limits": {"ai_requests": 500, "statement_imports": 100},
    },
    "family": {
        "code": "family",
        "name": "FinSight Family",
        "price_inr_monthly": 149,
        "price_inr_annual": 1299,
        "features": [
            "All Pro features included",
            "Up to 5 Family Household Members",
            "Shared Household Budgets & Emergency Funds",
            "Individual Private Transaction Control",
            "Combined Household Net Worth Analytics",
            "Priority Support & Data Backups",
        ],
        "limits": {"ai_requests": 1500, "statement_imports": 500},
    },
}


@router.get("/plans", response_model=list[PlanInfo])
def get_plans() -> list[PlanInfo]:
    return [PlanInfo(**plan) for plan in PLANS.values()]


@router.get("/subscription", response_model=SubscriptionResponse)
def get_subscription(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> SubscriptionResponse:
    user_id = user["id"] if isinstance(user, dict) else user.id
    if store.mongo:
        return SubscriptionResponse(plan_code="free", status="active", tier="free", entitlements=["basic_dashboard"])

    sub = db.query(Subscription).filter(Subscription.user_id == user_id).first()
    is_active = bool(
        sub
        and sub.status == "active"
        and (sub.current_period_end is None or sub.current_period_end > datetime.utcnow())
    )
    plan_code = sub.plan_code if is_active else "free"

    entitlements = [
        "basic_dashboard",
        "transactions_crud",
        "csv_import",
    ]
    if plan_code in ("pro", "family"):
        entitlements.extend([
            "ai_copilot",
            "anomaly_detection",
            "cashflow_forecasting",
            "excel_pdf_import",
            "what_if_simulator",
            "premium_reports",
            "batch_rollback",
        ])
    if plan_code == "family":
        entitlements.append("family_household")

    status = "active" if is_active or not sub else (
        "expired" if sub.status == "active" else sub.status
    )
    return SubscriptionResponse(
        plan_code=plan_code,
        status=status,
        tier=plan_code,
        current_period_end=sub.current_period_end if sub and is_active else None,
        entitlements=entitlements,
    )


@router.post("/orders", response_model=RazorpayOrderResponse)
def create_payment_order(
    payload: RazorpayOrderCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> RazorpayOrderResponse:
    raise HTTPException(
        status_code=503,
        detail="Checkout is unavailable until Razorpay order creation and verification are configured.",
    )


@router.post("/verify")
def verify_payment(
    payload: RazorpayPaymentVerify,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    raise HTTPException(
        status_code=503,
        detail="Payment verification is unavailable until provider-verified billing is configured.",
    )


# --- ADMIN REVENUE METRICS ---
@router.get("/admin/metrics")
def get_admin_metrics(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    role = user.get("role") if isinstance(user, dict) else user.role
    if role != "admin":
        raise HTTPException(status_code=403, detail="Administrator access required")
    if store.mongo:
        raise HTTPException(status_code=501, detail="Administration metrics require relational storage")

    total_users = db.query(User).count()
    now = datetime.utcnow()
    active_subscriptions = db.query(Subscription).filter(
        Subscription.status == "active",
        (Subscription.current_period_end.is_(None)) | (Subscription.current_period_end > now),
        Subscription.plan_code.in_(("pro", "family")),
    ).all()
    pro_users = sum(sub.plan_code == "pro" for sub in active_subscriptions)
    family_users = sum(sub.plan_code == "family" for sub in active_subscriptions)
    paid_user_count = len({sub.user_id for sub in active_subscriptions})
    total_transactions = db.query(Transaction).count()

    return {
        "total_users": total_users,
        "free_users": total_users - paid_user_count,
        "pro_users": pro_users,
        "family_users": family_users,
        "paid_subscribers": paid_user_count,
        "total_transactions_managed": total_transactions,
        "revenue_metrics_available": False,
        "revenue_metrics_message": "Revenue metrics are unavailable until provider-verified billing is implemented.",
        "currency": "INR",
    }
