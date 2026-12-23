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
    filter_dismissed_anomalies,
    user_anomaly_dismissals,
    user_recurring_marks,
)
from backend.services.data_service import dataframe_for
from src.analytics.recurring import RecurringPaymentDetector
from src.database.models import User

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


class RecurringMarkRequest(BaseModel):
    key: str = Field(min_length=1, max_length=300)
    status: str = Field(pattern="^(confirmed|dismissed|cleared)$")


class AnomalyDismissalRequest(BaseModel):
    transaction_id: str = Field(min_length=1, max_length=100)
    dismissed: bool = True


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


@router.post("/anomalies/dismissal")
def dismiss_anomaly(
    payload: AnomalyDismissalRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    raw = user.get("anomaly_dismissals") if isinstance(user, dict) else getattr(user, "anomaly_dismissals", None)
    dismissals = dict(raw) if isinstance(raw, dict) else {}
    if payload.dismissed:
        dismissals[payload.transaction_id] = True
    else:
        dismissals.pop(payload.transaction_id, None)
    if store.mongo:
        store.mongo.update_user_anomaly_dismissals(user["id"], dismissals)
    else:
        user.anomaly_dismissals = dismissals
        db.commit()
    return {"transaction_id": payload.transaction_id, "dismissed": payload.dismissed}


@router.get("/anomalies")
def detect_anomalies(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[dict[str, Any]]:
    anomalies = detect_spending_anomalies(dataframe_for(db, user))
    return filter_dismissed_anomalies(anomalies, user_anomaly_dismissals(user))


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
    # Mongo-backed frames carry Decimal amounts (object dtype); coerce so
    # groupby aggregations like mean()/std() work on both backends.
    frame["amount"] = pd.to_numeric(frame["amount"], errors="coerce")
    frame = frame.dropna(subset=["amount"])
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

    months_available = len(monthly_summary)
    if months_available < 1:
        return {
            "available": False,
            "message": "Add dated income and expense transactions to generate a forecast.",
            "historical_months": 0,
            "projections": [],
        }
    if not {"Income", "Expense"}.issubset(monthly_summary.columns):
        return {
            "available": False,
            "message": "Record both income and expense transactions before generating a cash-flow estimate.",
            "historical_months": months_available,
            "projections": [],
        }

    # With fewer than three months there is no trend to estimate — fall back to a
    # flat historical average and label it preliminary instead of refusing outright.
    preliminary = months_available < 3
    avg_expense = float(monthly_summary["Expense"].mean())
    avg_income = float(monthly_summary["Income"].mean())
    std_expense = float(monthly_summary["Expense"].std())
    if np.isnan(std_expense) or months_available == 1:
        # A single month has no variability signal; use a wide fixed band.
        std_expense = avg_expense * 0.35 if months_available == 1 else 0.0

    band_z = 1.28 if not preliminary else 2.05  # wider band when history is thin
    projections = []
    for i in range(1, 4):
        drift = 0.0 if preliminary else i * 0.015
        exp_proj = round(avg_expense * (1.0 + drift), 2)
        inc_proj = round(avg_income, 2)
        lower_bound = round(max(0.0, exp_proj - (band_z * std_expense)), 2)
        upper_bound = round(exp_proj + (band_z * std_expense), 2)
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
        "preliminary": preliminary,
        "historical_months": months_available,
        "projected_monthly_expense": round(avg_expense, 2),
        "projected_monthly_income": round(avg_income, 2),
        "projected_savings_rate": savings_rate,
        "projections": projections,
        "confidence_level": (
            f"Preliminary estimate from only {months_available} recorded month(s) — a flat average "
            "with a wide range, not a trend. Add more history for a tighter estimate."
            if preliminary else
            "Approximate 80% range based on historical expense variability; not a guarantee."
        ),
    }
