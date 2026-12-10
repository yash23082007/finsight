from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class PlanInfo(BaseModel):
    code: str
    name: str
    price_inr_monthly: int
    price_inr_annual: int
    features: list[str]
    limits: dict[str, int | str]
    purchasable: bool


class RazorpayOrderCreate(BaseModel):
    plan_code: str = Field(pattern="^(pro|family|report_monthly|report_annual)$")
    billing_cycle: str = Field(default="monthly", pattern="^(monthly|annual|one_time)$")


class RazorpayOrderResponse(BaseModel):
    order_id: str
    amount: int  # in paise
    currency: str
    key_id: str
    plan_code: str


class RazorpayPaymentVerify(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
    plan_code: str


class SubscriptionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    plan_code: str
    status: str
    tier: str
    current_period_end: Optional[datetime] = None
    entitlements: list[str]
