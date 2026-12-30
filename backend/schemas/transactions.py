from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_serializer, field_validator


class TransactionBase(BaseModel):
    date: date
    description: str = Field(min_length=1, max_length=200)
    amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    type: str = Field(pattern="^(Income|Expense)$")
    category: str = Field(default="Other", max_length=80)
    payment_method: str = Field(default="Other", max_length=80)
    merchant: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=500)


def _posted_date(value: date | None) -> date | None:
    today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
    if value is not None and value > today:
        raise ValueError("Transaction date cannot be in the future")
    return value


class TransactionCreate(TransactionBase):
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    _validate_date = field_validator("date")(_posted_date)


class TransactionUpdate(BaseModel):
    _validate_date = field_validator("date")(_posted_date)
    model_config = ConfigDict(extra="forbid")
    date: Optional[date] = None
    description: Optional[str] = Field(default=None, min_length=1, max_length=200)
    amount: Optional[Decimal] = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    type: Optional[str] = Field(default=None, pattern="^(Income|Expense)$")
    category: Optional[str] = Field(default=None, max_length=80)
    payment_method: Optional[str] = Field(default=None, max_length=80)
    merchant: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=500)


class TransactionResponse(TransactionBase):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: Optional[int] = None
    normalized_description: Optional[str] = None
    subcategory: Optional[str] = None
    vpa: Optional[str] = None
    categorization_confidence: Optional[float] = None

    @field_serializer("amount")
    def serialize_amount(self, amount: Decimal) -> float:
        return float(amount)


class TransactionSplitPart(BaseModel):
    category: str = Field(min_length=1, max_length=100)
    amount: Decimal = Field(gt=0)
    notes: Optional[str] = Field(default=None, max_length=500)


class TransactionSplitRequest(BaseModel):
    parts: list[TransactionSplitPart] = Field(min_length=2, max_length=10)
