from __future__ import annotations

from decimal import Decimal
from typing import Any
import pandas as pd
from sqlalchemy.orm import Session

from backend.services.data_service import dataframe_for, decimal_sum
from src.database.models import User


def calculate_dashboard_summary(db: Session | None, user: User | dict[str, Any]) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "amount" not in frame.columns:
        return {
            "income": 0.0,
            "expenses": 0.0,
            "savings": 0.0,
            "savings_rate": 0.0,
            "monthly": [],
            "categories": [],
            "recent_transactions": [],
        }
    frame = frame.copy()
    frame["date"] = pd.to_datetime(frame["date"], errors="coerce")
    frame = frame.dropna(subset=["date"])
    if frame.empty:
        return {
            "income": 0.0,
            "expenses": 0.0,
            "savings": 0.0,
            "savings_rate": 0.0,
            "monthly": [],
            "categories": [],
            "recent_transactions": [],
        }

    income = decimal_sum(frame.loc[frame["type"] == "Income", "amount"])
    expenses = decimal_sum(frame.loc[frame["type"] == "Expense", "amount"])

    monthly_grouped = (
        frame.assign(month=frame["date"].dt.to_period("M").astype(str))
        .groupby(["month", "type"])["amount"]
        .sum()
        .unstack(fill_value=0)
        .reset_index()
    )
    monthly_rows = [
        {
            "month": str(row["month"]),
            "income": float(row.get("Income", Decimal("0.00"))),
            "expenses": float(row.get("Expense", Decimal("0.00"))),
            "savings": float(row.get("Income", Decimal("0.00")) - row.get("Expense", Decimal("0.00"))),
        }
        for _, row in monthly_grouped.iterrows()
    ]

    expenses_df = frame[frame["type"] == "Expense"]
    if not expenses_df.empty and "category" in expenses_df.columns:
        categories = expenses_df.groupby("category")["amount"].sum().sort_values(ascending=False).reset_index()
        cat_rows = [{"name": str(row["category"]), "value": float(row["amount"])} for _, row in categories.iterrows()]
    else:
        cat_rows = []

    recent = frame.sort_values("date", ascending=False).head(8).to_dict("records")
    for row in recent:
        if pd.notna(row.get("date")):
            row["date"] = pd.Timestamp(row["date"]).date().isoformat()
        if "amount" in row and row["amount"] is not None:
            row["amount"] = float(row["amount"])

    savings = income - expenses
    savings_rate = (savings / income * Decimal("100")) if income > 0 else Decimal("0.00")
    return {
        "income": float(income),
        "expenses": float(expenses),
        "savings": float(savings),
        "savings_rate": float(savings_rate),
        "monthly": monthly_rows,
        "categories": cat_rows,
        "recent_transactions": recent,
    }
