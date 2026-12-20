from __future__ import annotations

from typing import Any
import pandas as pd
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db
from backend.services.data_service import dataframe_for
from backend.services.summary_service import calculate_dashboard_summary
from backend.services.analytics_service import (
    annotate_recurring_items,
    build_insights_summary,
    filter_dismissed_anomalies,
    user_anomaly_dismissals,
    user_recurring_marks,
)
from src.analytics.health_score import HealthScoreCalculator
from src.analytics.insights import InsightEngine
from src.database.models import User

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/dashboard")
def dashboard(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    return calculate_dashboard_summary(db, user)


@router.get("/analytics/expenses")
def expense_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "category" not in frame.columns:
        return {"total": 0.0, "by_category": []}
    expenses = frame[frame["type"] == "Expense"]
    if expenses.empty:
        return {"total": 0.0, "by_category": []}
    return {
        "total": float(expenses["amount"].sum()),
        "by_category": [
            {"category": str(category), "amount": float(amount)}
            for category, amount in expenses.groupby("category")["amount"].sum().sort_values(ascending=False).items()
        ],
    }


@router.get("/api/analytics/income", include_in_schema=False)
@router.get("/analytics/income")
def income_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "category" not in frame.columns:
        return {"total": 0.0, "by_category": []}
    income = frame[frame["type"] == "Income"]
    if income.empty:
        return {"total": 0.0, "by_category": []}
    return {
        "total": float(income["amount"].sum()),
        "by_category": [
            {"category": str(category), "amount": float(amount)}
            for category, amount in income.groupby("category")["amount"].sum().items()
        ],
    }


@router.get("/analytics/savings")
def savings_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    summary = calculate_dashboard_summary(db, user)
    return {"savings": summary["savings"], "savings_rate": summary["savings_rate"], "monthly": summary["monthly"]}


@router.get("/analytics/monthly")
def monthly_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[dict[str, Any]]:
    return calculate_dashboard_summary(db, user)["monthly"]


@router.get("/analytics/statistics")
def statistics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "amount" not in frame.columns:
        return {"average_expense": 0.0, "median_expense": 0.0, "largest_expense": 0.0, "transaction_count": 0}
    expenses = frame.loc[frame["type"] == "Expense", "amount"]
    avg_exp = float(expenses.mean()) if not expenses.empty and pd.notna(expenses.mean()) else 0.0
    med_exp = float(expenses.median()) if not expenses.empty and pd.notna(expenses.median()) else 0.0
    max_exp = float(expenses.max()) if not expenses.empty and pd.notna(expenses.max()) else 0.0
    return {
        "average_expense": avg_exp,
        "median_expense": med_exp,
        "largest_expense": max_exp,
        "transaction_count": int(len(frame)),
    }


@router.get("/analytics/health-score")
def health_score(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    return HealthScoreCalculator.calculate_score(frame)


@router.get("/insights")
def insights(db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[dict[str, Any]]:
    return InsightEngine.generate_insights(dataframe_for(db, user))


@router.get("/insights/summary")
def insights_summary(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    summary = build_insights_summary(dataframe_for(db, user))
    marks = user_recurring_marks(user)
    summary["recurring_payments"]["items"] = annotate_recurring_items(
        summary["recurring_payments"]["items"], marks
    )
    summary["anomalies"] = filter_dismissed_anomalies(summary["anomalies"], user_anomaly_dismissals(user))
    return summary
