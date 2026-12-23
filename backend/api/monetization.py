from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta
import logging
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from backend.core.config import RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
from backend.core.deps import current_user, get_db, store
from src.billing.catalog import get_plan, list_plan_info
from src.billing.entitlements import resolve_entitlements
from backend.schemas.monetization import (
    PlanInfo,
    RazorpayOrderCreate,
    RazorpayOrderResponse,
    RazorpayPaymentVerify,
    SubscriptionResponse,
)
from src.database.connection import SessionLocal
from src.database.models import Payment, Plan, Subscription, Transaction, User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/monetization", tags=["monetization"])

RAZORPAY_API = "https://api.razorpay.com/v1"


def _billing_store_unavailable() -> None:
    if store.mongo:
        raise HTTPException(
            status_code=503,
            detail="Paid plans are not available on this deployment; billing requires relational storage.",
        )


def _razorpay_ready() -> None:
    _billing_store_unavailable()
    if not (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET):
        raise HTTPException(
            status_code=503,
            detail="Checkout is unavailable until Razorpay order creation and verification are configured.",
        )

@router.get("/plans", response_model=list[PlanInfo])
def get_plans(db: Session = Depends(get_db)) -> list[PlanInfo]:
    return [PlanInfo(**plan) for plan in list_plan_info(db, store.mongo)]


@router.get("/subscription", response_model=SubscriptionResponse)
def get_subscription(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> SubscriptionResponse:
    user_id = user["id"] if isinstance(user, dict) else user.id
    access = resolve_entitlements(db, user_id, store.mongo)
    return SubscriptionResponse(
        plan_code=access["plan_code"],
        status=access["status"],
        tier=access["plan_code"],
        current_period_end=access["current_period_end"],
        entitlements=access["entitlements"],
    )


def _plan_amount_paise(plan: Any, billing_cycle: str) -> int:
    if billing_cycle == "annual":
        return int(plan.annual_price_paise or 0)
    return int(plan.monthly_price_paise or 0)


@router.post("/orders", response_model=RazorpayOrderResponse)
def create_payment_order(
    payload: RazorpayOrderCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> RazorpayOrderResponse:
    _razorpay_ready()
    plan = get_plan(db, payload.plan_code)
    if plan is None or not plan.enabled or not plan.purchasable:
        raise HTTPException(status_code=400, detail="This plan is not available for purchase.")
    amount = _plan_amount_paise(plan, payload.billing_cycle)
    if amount <= 0:
        raise HTTPException(status_code=400, detail="This plan has no payable amount.")

    user_id = user["id"] if isinstance(user, dict) else user.id
    try:
        response = httpx.post(
            f"{RAZORPAY_API}/orders",
            auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET),
            json={
                "amount": amount,
                "currency": "INR",
                "receipt": f"finsight_{user_id}_{payload.plan_code}_{payload.billing_cycle}",
                "notes": {"plan_code": payload.plan_code, "billing_cycle": payload.billing_cycle, "user_id": str(user_id)},
            },
            timeout=15.0,
        )
        response.raise_for_status()
        order = response.json()
    except httpx.HTTPError as exc:
        logger.warning("Razorpay order creation failed: %s", exc)
        raise HTTPException(status_code=502, detail="Payment provider is unreachable. Try again later.") from None

    order_id = order.get("id", "")
    db.add(Payment(
        user_id=user_id,
        razorpay_order_id=order_id,
        amount=amount / 100,
        currency="INR",
        status="created",
    ))
    db.commit()
    return RazorpayOrderResponse(
        order_id=order_id,
        amount=amount,
        currency="INR",
        key_id=RAZORPAY_KEY_ID,
        plan_code=payload.plan_code,
    )


@router.post("/verify")
def verify_payment(
    payload: RazorpayPaymentVerify,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    _razorpay_ready()
    expected = hmac.new(
        RAZORPAY_KEY_SECRET.encode(),
        f"{payload.razorpay_order_id}|{payload.razorpay_payment_id}".encode(),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, payload.razorpay_signature):
        raise HTTPException(status_code=400, detail="Payment signature verification failed.")

    # Confirm with Razorpay that the order was actually paid before granting access.
    try:
        order_resp = httpx.get(
            f"{RAZORPAY_API}/orders/{payload.razorpay_order_id}",
            auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET),
            params={"payment_id": payload.razorpay_payment_id},
            timeout=15.0,
        )
        order_resp.raise_for_status()
        order = order_resp.json()
    except httpx.HTTPError as exc:
        logger.warning("Razorpay order lookup failed: %s", exc)
        raise HTTPException(status_code=502, detail="Could not confirm payment with the provider. Try again later.") from None
    if order.get("status") != "paid":
        raise HTTPException(status_code=402, detail="Payment has not been captured yet.")

    plan = get_plan(db, payload.plan_code)
    if plan is None or not plan.enabled or not plan.purchasable:
        raise HTTPException(status_code=400, detail="This plan is not available for purchase.")

    user_id = user["id"] if isinstance(user, dict) else user.id
    now = datetime.utcnow()
    notes_cycle = (order.get("notes") or {}).get("billing_cycle", "monthly")
    period_days = 365 if notes_cycle == "annual" else 30
    period_end = now + timedelta(days=period_days)

    subscription = (
        db.query(Subscription)
        .filter(Subscription.user_id == user_id)
        .order_by(Subscription.created_at.desc(), Subscription.id.desc())
        .first()
    )
    if subscription is None:
        subscription = Subscription(user_id=user_id)
        db.add(subscription)
    subscription.plan_code = payload.plan_code
    subscription.status = "active"
    subscription.razorpay_subscription_id = payload.razorpay_payment_id
    subscription.current_period_end = period_end
    subscription.billing_verified = True
    subscription.verified_at = now

    payment = db.query(Payment).filter(Payment.razorpay_order_id == payload.razorpay_order_id).first()
    if payment is not None:
        payment.razorpay_payment_id = payload.razorpay_payment_id
        payment.status = "captured"
    db.commit()

    return {
        "status": "verified",
        "plan_code": payload.plan_code,
        "current_period_end": period_end.isoformat(),
    }


@router.post("/webhook")
async def razorpay_webhook(request: Request) -> dict[str, Any]:
    """Provider webhook for subscription lifecycle events. Signature-verified."""
    _billing_store_unavailable()
    if not RAZORPAY_WEBHOOK_SECRET:
        raise HTTPException(status_code=503, detail="Webhook secret is not configured.")
    body = await request.body()
    signature = request.headers.get("x-razorpay-signature", "")
    expected = hmac.new(RAZORPAY_WEBHOOK_SECRET.encode(), body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise HTTPException(status_code=400, detail="Invalid webhook signature.")

    try:
        event = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid webhook payload.") from None

    event_type = event.get("event", "")
    entity = (event.get("payload") or {}).get("subscription", {}).get("entity") or {}
    subscription_id = entity.get("id")
    plan_code = (entity.get("notes") or {}).get("plan_code")
    if not subscription_id or not plan_code:
        return {"status": "ignored", "reason": "missing subscription entity fields"}

    db = SessionLocal()
    try:
        # Webhook subscriptions are keyed by Razorpay subscription id; the notes
        # carry plan_code. current_end is a unix timestamp on the entity.
        end_ts = entity.get("current_end")
        period_end = datetime.utcfromtimestamp(end_ts) if end_ts else None
        existing = db.query(Subscription).filter(
            Subscription.razorpay_subscription_id == subscription_id
        ).first()
        if existing is None:
            # Fall back to matching an unverified subscription created by /verify.
            existing = db.query(Subscription).filter(
                Subscription.plan_code == plan_code,
                Subscription.status == "active",
            ).order_by(Subscription.created_at.desc()).first()
        if existing is None:
            return {"status": "ignored", "reason": "no matching subscription"}
        if event_type in {"subscription.activated", "subscription.charged", "subscription.resumed"}:
            existing.status = "active"
            existing.plan_code = plan_code
            if period_end:
                existing.current_period_end = period_end
            existing.billing_verified = True
            if not existing.verified_at:
                existing.verified_at = datetime.utcnow()
        elif event_type in {"subscription.halted", "subscription.cancelled", "subscription.completed"}:
            existing.status = "canceled" if event_type != "subscription.halted" else "past_due"
        db.commit()
        return {"status": "processed", "event": event_type}
    finally:
        db.close()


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
    active_subscriptions = db.query(Subscription).join(
        Plan, Plan.code == Subscription.plan_code
    ).filter(
        Subscription.status == "active",
        Subscription.billing_verified.is_(True),
        Subscription.verified_at.is_not(None),
        Subscription.razorpay_subscription_id.is_not(None),
        Subscription.current_period_end.is_not(None),
        Subscription.current_period_end > now,
        Subscription.plan_code.in_(("pro", "family")),
        Plan.enabled.is_(True),
        Plan.purchasable.is_(True),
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
