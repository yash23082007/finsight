from __future__ import annotations

from typing import Any
import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db
from backend.services.data_service import dataframe_for
from src.analytics.recurring import RecurringPaymentDetector
from src.database.models import User

router = APIRouter(prefix="/api/analytics", tags=["analytics"])


@router.get("/recurring")
def detect_recurring_payments(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    candidates = RecurringPaymentDetector.detect(dataframe_for(db, user))
    return {
        "available": bool(candidates),
        "items": candidates,
        "message": (
            "Candidates are based on at least three expenses with regular intervals and stable amounts. "
            "They are estimates, not confirmed subscriptions or bills."
        ),
    }


@router.get("/anomalies")
def detect_anomalies(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[dict[str, Any]]:
    frame = dataframe_for(db, user)
    if frame.empty or len(frame) < 3 or "amount" not in frame.columns:
        return []

    expenses = frame[frame["type"] == "Expense"].copy()
    if expenses.empty:
        return []

    anomalies = []
    # 1. Category-specific IQR & Z-Score anomaly detection
    for category, group in expenses.groupby("category"):
        amounts = group["amount"].astype(float).values
        if len(amounts) >= 3:
            q25, q75 = np.percentile(amounts, [25, 75])
            iqr = q75 - q25
            upper_bound = q75 + (1.75 * iqr)
            mean_val = np.mean(amounts)

            for _, row in group.iterrows():
                amt = float(row["amount"])
                if amt > upper_bound and amt > 1000:
                    deviation_factor = round(amt / max(1.0, mean_val), 1)
                    anomalies.append({
                        "id": str(row["id"]),
                        "date": str(row["date"]),
                        "description": str(row["description"]),
                        "merchant": str(row.get("merchant", "")),
                        "category": str(category),
                        "amount": amt,
                        "expected_average": round(float(mean_val), 2),
                        "deviation_factor": f"{deviation_factor}x category average",
                        "severity": "high" if deviation_factor >= 3.0 else "medium",
                        "reason": f"Amount is significantly higher than your typical {category} spending (avg ₹{mean_val:,.0f}).",
                    })

    # Sort by amount descending
    anomalies.sort(key=lambda x: x["amount"], reverse=True)
    return anomalies[:10]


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
