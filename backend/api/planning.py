from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db, store
from backend.schemas.planning import (
    AlertPreferencesUpdate,
    AlertResponse,
    GoalCreate,
    GoalResponse,
    GoalUpdate,
    WhatIfSimulationRequest,
    WhatIfSimulationResponse,
)
from backend.services.data_service import dataframe_for
from backend.services.summary_service import calculate_dashboard_summary
from src.database.models import Alert, Budget, SavingsGoal, Transaction, User

router = APIRouter(prefix="/api", tags=["planning"])


# --- SAVINGS GOALS ---
@router.get("/goals", response_model=list[GoalResponse])
def get_goals(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[SavingsGoal | dict[str, Any]]:
    if store.mongo:
        return store.mongo.list_goals(user["id"])
    return db.query(SavingsGoal).filter(SavingsGoal.user_id == user.id).order_by(SavingsGoal.created_at.desc()).all()


@router.post("/goals", response_model=GoalResponse, status_code=201)
def create_goal(
    payload: GoalCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> SavingsGoal | dict[str, Any]:
    if store.mongo:
        return store.mongo.create_goal(user["id"], payload.model_dump())
    goal = SavingsGoal(
        user_id=user.id,
        title=payload.title,
        target_amount=payload.target_amount,
        current_amount=payload.current_amount,
        target_date=payload.target_date,
        category=payload.category,
        status="active",
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return goal


@router.put("/goals/{goal_id}", response_model=GoalResponse)
def update_goal(
    goal_id: int,
    payload: GoalUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> SavingsGoal | dict[str, Any]:
    if store.mongo:
        goal = store.mongo.update_goal(goal_id, user["id"], payload.model_dump(exclude_unset=True))
        if not goal:
            raise HTTPException(status_code=404, detail="Savings goal not found")
        return goal
    goal = db.query(SavingsGoal).filter(SavingsGoal.id == goal_id, SavingsGoal.user_id == user.id).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")
    for field, val in payload.model_dump(exclude_unset=True).items():
        setattr(goal, field, val)
    db.commit()
    db.refresh(goal)
    return goal


@router.delete("/goals/{goal_id}", status_code=204)
def delete_goal(
    goal_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> None:
    if store.mongo:
        if not store.mongo.delete_goal(goal_id, user["id"]):
            raise HTTPException(status_code=404, detail="Savings goal not found")
        return
    goal = db.query(SavingsGoal).filter(SavingsGoal.id == goal_id, SavingsGoal.user_id == user.id).first()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")
    db.delete(goal)
    db.commit()


# --- WHAT-IF SIMULATOR ---
@router.post("/simulate/what-if", response_model=WhatIfSimulationResponse)
def simulate_what_if(
    payload: WhatIfSimulationRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> WhatIfSimulationResponse:
    summary = calculate_dashboard_summary(db, user)
    monthly_history = summary["monthly"]
    income_source = "user_provided" if payload.monthly_income is not None else "recorded_average"
    if payload.monthly_income is None and not monthly_history:
        raise HTTPException(
            status_code=422,
            detail="Record transactions or provide a monthly income before running a simulation.",
        )

    if payload.monthly_income is None:
        month_count = Decimal(len(monthly_history))
        base_income = sum(
            (Decimal(str(month["income"])) for month in monthly_history),
            Decimal("0.00"),
        ) / month_count
        base_expenses = sum(
            (Decimal(str(month["expenses"])) for month in monthly_history),
            Decimal("0.00"),
        ) / month_count
    else:
        base_income = payload.monthly_income
        base_expenses = (
            sum(
                (Decimal(str(month["expenses"])) for month in monthly_history),
                Decimal("0.00"),
            ) / Decimal(len(monthly_history))
            if monthly_history
            else Decimal("0.00")
        )

    if base_income <= 0:
        raise HTTPException(
            status_code=422,
            detail="A positive monthly income is required to run a savings simulation.",
        )

    reduced_expenses = max(
        Decimal("0.00"),
        base_expenses - payload.monthly_expense_reduction,
    )
    projected_monthly_savings = (
        base_income
        - reduced_expenses
        + payload.monthly_savings_addition
    )

    timeline = []
    cumulative_balance = Decimal("0.00")
    purchase_deducted = False

    for month_idx in range(1, payload.horizon_months + 1):
        cumulative_balance += projected_monthly_savings
        if not purchase_deducted and month_idx == 1 and payload.planned_purchase_amount > 0:
            cumulative_balance -= payload.planned_purchase_amount
            purchase_deducted = True
        timeline.append({
            "month": f"Month {month_idx}",
            "projected_balance": float(cumulative_balance.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
            "monthly_savings": float(projected_monthly_savings.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
        })

    months_to_target = None
    if payload.target_goal_amount and payload.target_goal_amount > 0 and projected_monthly_savings > 0:
        months_to_target = float(
            (payload.target_goal_amount / projected_monthly_savings).quantize(
                Decimal("0.1"),
                rounding=ROUND_HALF_UP,
            )
        )

    if projected_monthly_savings <= 0:
        verdict = "This scenario does not produce positive monthly savings, so purchase affordability cannot be estimated."
    elif payload.planned_purchase_amount > 0:
        projected_savings = projected_monthly_savings * payload.horizon_months
        if payload.planned_purchase_amount > projected_savings:
            verdict = "The purchase exceeds projected savings over this scenario's selected horizon."
        elif payload.planned_purchase_amount > projected_monthly_savings * 3:
            verdict = "The purchase exceeds three months of projected scenario savings; check your cash reserves and other obligations."
        else:
            verdict = "The purchase fits within this scenario's projected savings; this excludes current balances and unrecorded obligations."
    else:
        verdict = "This projection uses average recorded monthly activity and the assumptions selected above."

    return WhatIfSimulationResponse(
        projected_monthly_savings=float(projected_monthly_savings.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
        projected_net_savings_over_horizon=float(cumulative_balance.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)),
        months_to_reach_target=months_to_target,
        purchase_affordability_verdict=verdict,
        projected_balance_timeline=timeline,
        income_source=income_source,
    )


# --- SMART ALERTS ---
DEFAULT_ALERT_PREFS = {
    "alerts_enabled": True,
    "budget_threshold_pct": 85,
    "frequency": "monthly",
}
ALERT_FREQUENCIES = {"daily", "weekly", "monthly"}


def _alert_prefs(user: User | dict[str, Any]) -> dict[str, Any]:
    raw = user.get("alert_prefs") if isinstance(user, dict) else getattr(user, "alert_prefs", None)
    prefs = dict(DEFAULT_ALERT_PREFS)
    if isinstance(raw, dict):
        prefs.update({key: value for key, value in raw.items() if key in DEFAULT_ALERT_PREFS})
    return prefs


def _frequency_suffix(frequency: str, now: datetime) -> str:
    if frequency == "daily":
        return f"daily:{now.date().isoformat()}"
    if frequency == "weekly":
        iso = now.isocalendar()
        return f"weekly:{iso.year}-W{iso.week:02d}"
    return f"monthly:{now.strftime('%Y-%m')}"


def _period_start(frequency: str, now: datetime) -> datetime:
    if frequency == "daily":
        return now.replace(hour=0, minute=0, second=0, microsecond=0)
    if frequency == "weekly":
        start = now - timedelta(days=now.weekday())
        return start.replace(hour=0, minute=0, second=0, microsecond=0)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


@router.get("/alerts/preferences")
def get_alert_preferences(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    return _alert_prefs(user)


@router.put("/alerts/preferences")
def update_alert_preferences(
    payload: AlertPreferencesUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    prefs = _alert_prefs(user)
    prefs.update(payload.model_dump(exclude_none=True))
    if store.mongo:
        store.mongo.update_user_alert_prefs(user["id"], prefs)
    else:
        user.alert_prefs = prefs
        db.commit()
    return prefs


def _budget_spending(totals: dict[str, Decimal], category: str) -> Decimal:
    """Include descendants in budgets assigned to a parent category."""
    key = category.strip().casefold()
    return sum((amount for path, amount in totals.items()
                if path == key or path.startswith(key + " → ")), Decimal("0.00"))


@router.get("/alerts", response_model=list[AlertResponse])
def get_alerts(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[Alert | dict[str, Any]]:
    if store.mongo:
        evaluate_and_seed_alerts(db, user)
        return store.mongo.list_alerts(user["id"], 15)
    # Ensure standard alerts are evaluated
    evaluate_and_seed_alerts(db, user)
    return db.query(Alert).filter(Alert.user_id == user.id).order_by(Alert.created_at.desc()).limit(15).all()


@router.post("/alerts/{alert_id}/read", status_code=204)
def mark_alert_read(
    alert_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> None:
    if store.mongo:
        store.mongo.mark_alert_read(alert_id, user["id"])
        return
    alert = db.query(Alert).filter(Alert.id == alert_id, Alert.user_id == user.id).first()
    if alert:
        alert.is_read = True
        db.commit()


def evaluate_and_seed_alerts(db: Session | None, user: User | dict[str, Any]) -> None:
    """Evaluates user budgets and recent expenses to generate proactive smart alerts."""
    user_id = user["id"] if isinstance(user, dict) else user.id
    current_month = datetime.utcnow().strftime("%Y-%m")
    prefs = _alert_prefs(user)
    if not prefs["alerts_enabled"]:
        return
    threshold = Decimal(str(prefs["budget_threshold_pct"])) / Decimal("100")
    now = datetime.utcnow()
    freq_suffix = _frequency_suffix(prefs["frequency"], now)

    if store.mongo:
        spending_by_category = store.mongo.monthly_expenses_by_category(user_id, current_month)
        for budget in store.mongo.list_budgets(user_id, current_month):
            budget_amount = budget["amount"]
            if budget_amount <= 0:
                continue
            total_spent = _budget_spending(spending_by_category, budget["category"])
            utilization = total_spent / budget_amount
            if utilization >= threshold:
                percentage = int((utilization * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))
                severity = "critical" if utilization >= 1 else "warning"
                store.mongo.create_alert_once(
                    user_id,
                    f"budget-threshold:{current_month}:{budget['category'].casefold()}:{freq_suffix}",
                    {
                        "alert_type": "budget_threshold",
                        "severity": severity,
                        "title": f"Budget Alert: {budget['category']}",
                        "message": (
                            f"You have spent ₹{total_spent:,.2f} ({percentage}%) of your "
                            f"₹{budget_amount:,.2f} {budget['category']} budget for {current_month}."
                        ),
                        "is_read": False,
                        "created_at": datetime.utcnow(),
                    },
                )
        return

    # 1. Budget threshold check
    year, month = int(current_month[:4]), int(current_month[5:7])
    month_start = date(year, month, 1)
    next_month = date(year + (month == 12), month % 12 + 1, 1)
    period_start = _period_start(prefs["frequency"], now)
    budgets = db.query(Budget).filter(Budget.user_id == user_id, Budget.month_year == current_month).all()
    spending_by_category = {
        str(category).casefold(): Decimal(str(total or 0))
        for category, total in db.query(func.lower(Transaction.category), func.sum(Transaction.amount))
        .filter(
            Transaction.user_id == user_id,
            Transaction.type == "Expense",
            Transaction.date >= month_start,
            Transaction.date < next_month,
        )
        .group_by(func.lower(Transaction.category))
        .all()
    }
    for b in budgets:
        total_spent = _budget_spending(spending_by_category, b.category)
        if b.amount > 0:
            utilization = float(total_spent / b.amount)
            if utilization >= float(threshold):
                title = f"Budget Alert: {b.category}"
                existing = db.query(Alert).filter(
                    Alert.user_id == user_id,
                    Alert.title == title,
                    Alert.created_at >= period_start,
                ).first()
                if not existing:
                    severity = "critical" if utilization >= 1.0 else "warning"
                    msg = (
                        f"You have spent ₹{total_spent:,.2f} ({int(utilization*100)}%) of your ₹{b.amount:,.2f} "
                        f"{b.category} budget for {current_month}."
                    )
                    db.add(Alert(user_id=user_id, alert_type="budget_threshold", severity=severity, title=title, message=msg))
                    db.commit()
