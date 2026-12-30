from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field, field_serializer


class GoalCreate(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    target_amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    current_amount: Decimal = Field(default=Decimal("0.00"), ge=0, max_digits=12, decimal_places=2)
    target_date: Optional[date] = None
    category: str = Field(default="General", max_length=80)


class GoalUpdate(BaseModel):
    category: Optional[str] = Field(default=None, min_length=1, max_length=80)
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    target_amount: Optional[Decimal] = Field(default=None, gt=0, max_digits=12, decimal_places=2)
    current_amount: Optional[Decimal] = Field(default=None, ge=0, max_digits=12, decimal_places=2)
    target_date: Optional[date] = None
    status: Optional[str] = Field(default=None, pattern="^(active|completed|archived)$")


class GoalResponse(GoalCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_id: int
    status: str
    created_at: Optional[datetime] = None

    @field_serializer("target_amount", "current_amount")
    def serialize_amounts(self, amount: Decimal) -> float:
        return float(amount)


class AlertPreferencesUpdate(BaseModel):
    alerts_enabled: Optional[bool] = None
    budget_threshold_pct: Optional[int] = Field(default=None, ge=50, le=100)
    frequency: Optional[str] = Field(default=None, pattern="^(daily|weekly|monthly)$")


class AlertResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    user_id: int
    alert_type: str
    severity: str
    title: str
    message: str
    is_read: bool
    created_at: Optional[datetime] = None


class WhatIfSimulationRequest(BaseModel):
    monthly_income: Optional[Decimal] = Field(default=None, ge=0)
    monthly_expense_reduction: Decimal = Field(default=Decimal("0.00"), ge=0)
    monthly_savings_addition: Decimal = Field(default=Decimal("0.00"), ge=0)
    planned_purchase_amount: Decimal = Field(default=Decimal("0.00"), ge=0)
    target_goal_amount: Optional[Decimal] = Field(default=None, ge=0)
    horizon_months: int = Field(default=12, ge=1, le=120)


class ProjectedBalance(BaseModel):
    month: str
    projected_balance: float
    monthly_savings: float


class WhatIfSimulationResponse(BaseModel):
    projected_monthly_savings: float
    projected_net_savings_over_horizon: float
    months_to_reach_target: Optional[float]
    purchase_affordability_verdict: str
    projected_balance_timeline: list[ProjectedBalance]
    income_source: str = "recorded_average"
