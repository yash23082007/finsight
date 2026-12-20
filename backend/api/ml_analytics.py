from __future__ import annotations

from typing import Any
import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db, store
from backend.services.analytics_service import (
    annotate_recurring_items,
    detect_spending_anomalies,
    user_recurring_marks,
)
from backend.services.data_service import dataframe_for
from src.analytics.recurring import RecurringPaymentDetector
from src.database.models import User

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


class RecurringMarkRequest(BaseModel):
    key: str = Field(min_length=1, max_length=300)
    status: str = Field(pattern="^(confirmed|dismissed|cleared)$")


@router.get("/recurring")
def detect_recurring_payments(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    candidates = RecurringPaymentDetector.detect(dataframe_for(db, user))
    items = annotate_recurring_items(candidates, user_recurring_marks(user))
    return {
        "available": bool(items),
        "items": items,
        "message": (
            "Candidates are based on at least three expenses with regular intervals and stable amounts. "
            "They are estimates, not confirmed subscriptions or bills."
        ),
    }


@router.post("/recurring/marks")
def mark_recurring_payment(
    payload: RecurringMarkRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    marks = dict(user_recurring_marks(user))
    if payload.status == "cleared":
        marks.pop(payload.key, None)
    else:
        marks[payload.key] = payload.status
    if store.mongo:
        store.mongo.update_user_recurring_marks(user["id"], marks)
    else:
        user.recurring_marks = dict(marks)
        db.commit()
    return {"key": payload.key, "status": payload.status}


@router.get("/anomalies")
def detect_anomalies(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[dict[str, Any]]:
    return detect_spending_anomalies(dataframe_for(db, user))


@router.get("/forecast")
def get_cashflow_forecast(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "date" not in frame.columns:
        return {
            "available": False,
            "message": "Add dated income and expense transactions to generate a forecast.",
            "historical_months": 0,
            "projections": [],
        }

    frame = frame.copy()
    frame["date"] = pd.to_datetime(frame["date"], errors="coerce")
    frame = frame.dropna(subset=["date"])
    if frame.empty:
        return {
            "available": False,
            "message": "No valid transaction dates are available for forecasting.",
            "historical_months": 0,
            "projections": [],
        }

    monthly_summary = (
        frame.assign(month=frame["date"].dt.to_period("M").astype(str))
        .groupby(["month", "type"])["amount"]
        .sum()
        .unstack(fill_value=0)
    )

    if len(monthly_summary) < 3:
        return {
            "available": False,
            "message": "At least three months of recorded transactions are required for a historical trend estimate.",
            "historical_months": len(monthly_summary),
            "projections": [],
        }
    if not {"Income", "Expense"}.issubset(monthly_summary.columns):
        return {
            "available": False,
            "message": "Record both income and expense transactions before generating a cash-flow estimate.",
            "historical_months": len(monthly_summary),
            "projections": [],
        }

    avg_expense = float(monthly_summary["Expense"].mean())
    avg_income = float(monthly_summary["Income"].mean())
    std_expense = float(monthly_summary["Expense"].std())
    if np.isnan(std_expense):
        std_expense = 0.0

    projections = []
    for i in range(1, 4):
        exp_proj = round(avg_expense * (1.0 + (i * 0.015)), 2)
        inc_proj = round(avg_income, 2)
        lower_bound = round(max(0.0, exp_proj - (1.28 * std_expense)), 2)
        upper_bound = round(exp_proj + (1.28 * std_expense), 2)
        projections.append({
            "month": f"Next Month +{i}",
            "projected_income": inc_proj,
            "projected_expense": exp_proj,
            "net_cashflow": round(inc_proj - exp_proj, 2),
            "lower_bound": lower_bound,
            "upper_bound": upper_bound,
        })

    savings = avg_income - avg_expense
    savings_rate = round((savings / avg_income * 100), 1) if avg_income > 0 else 0.0

    return {
        "available": True,
        "historical_months": len(monthly_summary),
        "projected_monthly_expense": round(avg_expense, 2),
        "projected_monthly_income": round(avg_income, 2),
        "projected_savings_rate": savings_rate,
        "projections": projections,
        "confidence_level": "Approximate 80% range based on historical expense variability; not a guarantee.",
    }
