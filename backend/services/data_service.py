from __future__ import annotations

from decimal import Decimal
from typing import Any
import pandas as pd
from sqlalchemy.orm import Session

from backend.core.deps import store
from src.database.models import Transaction, User


def dataframe_for(db: Session | None, user: User | dict[str, Any]) -> pd.DataFrame:
    standard_cols = ["id", "date", "description", "amount", "type", "category", "payment_method", "merchant", "notes"]
    user_id = user["id"] if isinstance(user, dict) else user.id

    if store.mongo:
        df = store.mongo.dataframe(user_id)
        if not df.empty and "amount" in df.columns:
            df["amount"] = df["amount"].map(lambda value: Decimal(str(value)) if pd.notna(value) else Decimal("0.00"))
    else:
        rows = db.query(Transaction).filter(Transaction.user_id == user_id).all()
        df = pd.DataFrame([
            {
                "id": row.id,
                "date": row.date,
                "description": row.description,
                "amount": row.amount,
                "type": row.type,
                "category": row.category,
                "payment_method": row.payment_method,
                "merchant": row.merchant,
                "notes": row.notes,
                "user_id": row.user_id,
            }
            for row in rows
        ])
    if df.empty:
        return pd.DataFrame(columns=standard_cols)
    return df


def decimal_sum(values: Any) -> Decimal:
    total = Decimal("0.00")
    for value in values:
        if pd.notna(value):
            total += value if isinstance(value, Decimal) else Decimal(str(value))
    return total
