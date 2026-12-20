from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from src.analytics.health_score import HealthScoreCalculator
from src.analytics.insights import InsightEngine
from src.analytics.recurring import RecurringPaymentDetector


def detect_spending_anomalies(frame: pd.DataFrame) -> list[dict[str, Any]]:
    if frame.empty or len(frame) < 3 or "amount" not in frame.columns or "type" not in frame.columns:
        return []

    expenses = frame[frame["type"] == "Expense"].copy()
    if expenses.empty:
        return []

    anomalies = []
    for category, group in expenses.groupby("category"):
        amounts = group["amount"].astype(float).values
        if len(amounts) < 3:
            continue
        q25, q75 = np.percentile(amounts, [25, 75])
        iqr = q75 - q25
        upper_bound = q75 + (1.75 * iqr)
        mean_val = np.mean(amounts)

        for _, row in group.iterrows():
            amount = float(row["amount"])
            if amount > upper_bound and amount > 1000:
                deviation_factor = round(amount / max(1.0, mean_val), 1)
                anomalies.append({
                    "id": str(row["id"]),
                    "date": str(row["date"]),
                    "description": str(row["description"]),
                    "merchant": str(row.get("merchant", "")),
                    "category": str(category),
                    "amount": amount,
                    "expected_average": round(float(mean_val), 2),
                    "deviation_factor": f"{deviation_factor}x category average",
                    "severity": "high" if deviation_factor >= 3.0 else "medium",
                    "reason": (
                        f"Amount is significantly higher than your typical {category} "
                        f"spending (avg ₹{mean_val:,.0f})."
                    ),
                })

    anomalies.sort(key=lambda item: item["amount"], reverse=True)
    return anomalies[:10]


def recurring_candidate_key(item: dict[str, Any]) -> str:
    merchant = str(item.get("merchant", "")).strip().casefold()
    frequency = str(item.get("frequency", "")).strip().casefold()
    amount = str(item.get("average_amount", "")).strip()
    return f"{merchant}|{frequency}|{amount}"


def user_recurring_marks(user: Any) -> dict[str, Any]:
    raw = user.get("recurring_marks") if isinstance(user, dict) else getattr(user, "recurring_marks", None)
    return raw if isinstance(raw, dict) else {}


def annotate_recurring_items(items: list[dict[str, Any]], marks: dict[str, Any]) -> list[dict[str, Any]]:
    annotated = []
    for item in items:
        key = recurring_candidate_key(item)
        annotated.append({**item, "key": key, "status": marks.get(key)})
    return annotated


def user_anomaly_dismissals(user: Any) -> set[str]:
    raw = user.get("anomaly_dismissals") if isinstance(user, dict) else getattr(user, "anomaly_dismissals", None)
    if not isinstance(raw, dict):
        return set()
    return {str(key) for key, value in raw.items() if value}


def filter_dismissed_anomalies(items: list[dict[str, Any]], dismissals: set[str]) -> list[dict[str, Any]]:
    if not dismissals:
        return items
    return [item for item in items if str(item.get("id")) not in dismissals]


def build_insights_summary(frame: pd.DataFrame) -> dict[str, Any]:
    recurring = RecurringPaymentDetector.detect(frame)
    return {
        "health_score": HealthScoreCalculator.calculate_score(frame),
        "anomalies": detect_spending_anomalies(frame),
        "recurring_payments": {
            "available": bool(recurring),
            "items": recurring,
            "message": (
                "Candidates are based on at least three expenses with regular intervals and stable amounts. "
                "They are estimates, not confirmed subscriptions or bills."
            ),
        },
        "insights": InsightEngine.generate_insights(frame),
    }
