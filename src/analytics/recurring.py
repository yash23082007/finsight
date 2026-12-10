from __future__ import annotations

from datetime import timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from statistics import median
from typing import Any

import pandas as pd


class RecurringPaymentDetector:
    """Conservative heuristic for stable, regularly spaced expenses."""

    MIN_OCCURRENCES = 3
    MAX_AMOUNT_VARIATION = Decimal("0.15")
    CADENCES = (
        ("Weekly", 6, 8),
        ("Monthly", 25, 35),
        ("Quarterly", 80, 100),
        ("Annual", 350, 380),
    )

    @classmethod
    def detect(cls, frame: pd.DataFrame) -> list[dict[str, Any]]:
        required = {"date", "amount", "type", "merchant"}
        if frame.empty or not required.issubset(frame.columns):
            return []

        expenses = frame.loc[
            frame["type"].astype("string").str.strip().str.casefold() == "expense"
        ].copy()
        if expenses.empty:
            return []

        expenses["date"] = pd.to_datetime(expenses["date"], errors="coerce")
        expenses["amount_decimal"] = expenses["amount"].map(cls._parse_amount)
        expenses["merchant_key"] = expenses["merchant"].map(cls._merchant_key)
        expenses = expenses.dropna(subset=["date", "amount_decimal"])
        expenses = expenses.loc[expenses["merchant_key"] != ""]

        candidates = []
        for _, group in expenses.groupby("merchant_key", sort=False):
            group = group.sort_values("date")
            if len(group) < cls.MIN_OCCURRENCES:
                continue

            dates = [value.date() for value in group["date"]]
            intervals = [(current - previous).days for previous, current in zip(dates, dates[1:])]
            median_interval = median(intervals)
            cadence = next(
                (
                    (name, lower, upper)
                    for name, lower, upper in cls.CADENCES
                    if lower <= median_interval <= upper
                ),
                None,
            )
            if cadence is None or any(
                not cadence[1] <= interval <= cadence[2] for interval in intervals
            ):
                continue

            amounts = [value for value in group["amount_decimal"] if value > 0]
            if len(amounts) != len(group):
                continue
            median_amount = median(amounts)
            if median_amount <= 0 or (max(amounts) - min(amounts)) / median_amount > cls.MAX_AMOUNT_VARIATION:
                continue

            latest = group.iloc[-1]
            average_amount = (
                sum(amounts, Decimal("0"))
                / Decimal(len(amounts))
            ).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            next_date = dates[-1] + timedelta(days=round(median_interval))
            candidates.append({
                "merchant": str(latest["merchant"]).strip(),
                "category": cls._display_value(latest.get("category")),
                "payment_method": cls._display_value(latest.get("payment_method")),
                "frequency": cadence[0],
                "observed_transactions": len(group),
                "average_amount": format(average_amount, "f"),
                "last_payment_date": dates[-1].isoformat(),
                "next_expected_date": next_date.isoformat(),
            })

        candidates.sort(key=lambda item: (item["next_expected_date"], item["merchant"].casefold()))
        return candidates[:20]

    @staticmethod
    def _parse_amount(value: Any) -> Decimal | None:
        if pd.isna(value):
            return None
        try:
            amount = Decimal(str(value))
        except (InvalidOperation, ValueError):
            return None
        return amount.copy_abs() if amount.is_finite() else None

    @staticmethod
    def _merchant_key(value: Any) -> str:
        if pd.isna(value):
            return ""
        merchant = str(value).strip()
        if merchant.casefold() in {"", "unknown", "other", "nan", "none"}:
            return ""
        return merchant.casefold()

    @staticmethod
    def _display_value(value: Any) -> str | None:
        if value is None or pd.isna(value):
            return None
        display = str(value).strip()
        return display if display.casefold() not in {"", "unknown", "other", "nan", "none"} else None
