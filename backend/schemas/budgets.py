from __future__ import annotations

from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, field_serializer


class BudgetCreate(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    month_year: str = Field(pattern=r"^\d{4}-\d{2}$")


class BudgetResponse(BudgetCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int

    @field_serializer("amount")
    def serialize_amount(self, amount: Decimal) -> float:
        return float(amount)
