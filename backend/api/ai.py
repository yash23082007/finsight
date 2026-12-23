from __future__ import annotations

from decimal import Decimal
import re
from typing import Any
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db
from backend.core.user_rate_limit import copilot_limiter, user_bucket
from backend.services.analytics_service import (
    detect_spending_anomalies,
    filter_dismissed_anomalies,
    user_anomaly_dismissals,
)
from backend.services.data_service import dataframe_for
from backend.services.llm_client import polish_reply
from backend.services.summary_service import calculate_dashboard_summary
from src.database.models import User

router = APIRouter(prefix="/api/ai", tags=["ai-copilot"])


class AICoPilotQuery(BaseModel):
    message: str = Field(min_length=1, max_length=500)
    history: list[dict[str, str]] = []


class AICoPilotResponse(BaseModel):
    reply: str
    tool_called: str
    evidence: dict[str, Any]
    suggested_followups: list[str]


@router.post("/copilot", response_model=AICoPilotResponse)
def copilot_chat(
    payload: AICoPilotQuery,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> AICoPilotResponse:
    copilot_limiter.check(user_bucket(user, "copilot"))
    result = _copilot_dispatch(payload, db, user)
    polished = polish_reply(payload.message, result.reply, result.evidence)
    if polished:
        result.reply = polished
    return result


def _copilot_dispatch(
    payload: AICoPilotQuery,
    db: Session,
    user: User,
) -> AICoPilotResponse:
    query = payload.message.lower().strip()
    frame = dataframe_for(db, user)
    summary = calculate_dashboard_summary(db, user)

    # Tool dispatch based on semantic query classification
    # 1. Biggest expense / Where did my money go / Category breakdown
    if any(k in query for k in ("where", "category", "biggest", "breakdown", "food", "dining", "shopping", "spend on")):
        categories = summary["categories"]
        if not categories:
            reply = "You don't have any recorded expenses yet. Once you log or import transactions, I will analyze your top spending categories."
            evidence = {"categories": []}
        else:
            top_cat = categories[0]
            total_exp = summary["expenses"]
            pct = round((top_cat["value"] / max(1.0, total_exp)) * 100, 1)
            cat_list_str = ", ".join([f"{c['name']} (₹{c['value']:,.0f})" for c in categories[:4]])
            reply = (
                f"Your biggest expense category is **{top_cat['name']}**, accounting for **₹{top_cat['value']:,.2f}** "
                f"({pct}% of your total ₹{total_exp:,.2f} expenditure). "
                f"\n\nTop categories: {cat_list_str}."
            )
            evidence = {"top_category": top_cat, "all_categories": categories[:5], "total_expenses": total_exp}
        return AICoPilotResponse(
            reply=reply,
            tool_called="get_category_breakdown",
            evidence=evidence,
            suggested_followups=[
                "Why did my spending increase in this category?",
                "How does this compare to last month?",
                "What are my largest individual transactions?",
            ],
        )

    # 2. Anomalies / Unusual spending — same detector as Smart Insights
    elif any(k in query for k in ("unusual", "anomaly", "anomalies", "spike", "weird", "flag")):
        anomalies = detect_spending_anomalies(frame)
        anomalies = filter_dismissed_anomalies(anomalies, user_anomaly_dismissals(user))
        if anomalies:
            top = anomalies[0]
            extra = f" {len(anomalies) - 1} more flagged item(s) are listed under Smart Insights." if len(anomalies) > 1 else ""
            reply = (
                f"I flagged **{len(anomalies)} unusual transaction(s)**. The largest is **₹{top['amount']:,.2f}** on "
                f"**{top['date']}** for **{top['description']}** ({top['category']}), which is {top['deviation_factor']} "
                f"of your typical spending in that category.{extra} "
                "Flags are a category-level statistical heuristic, not confirmed fraud."
            )
            evidence = {"flagged_count": len(anomalies), "top_anomaly": top, "anomalies": anomalies[:5]}
        else:
            reply = (
                "No unusual transactions were flagged by the category-level outlier check. "
                "That does not guarantee everything is typical — review large or unfamiliar charges yourself."
            )
            evidence = {"flagged_count": 0}
        return AICoPilotResponse(
            reply=reply,
            tool_called="detect_spending_anomalies",
            evidence=evidence,
            suggested_followups=[
                "What is my projected next month cash flow?",
                "Show my monthly savings rate",
                "How much should I set aside for emergency funds?",
            ],
        )

    # 3. Affordability question ("Can I afford...")
    elif "afford" in query or "buy" in query or "purchase" in query:
        numbers = re.findall(r"\b\d[\d,]*(?:\.\d{1,2})?\b", payload.message)
        if not numbers:
            reply = (
                "Please include the purchase price so I can compare it with your recorded cash flow. "
                "I cannot determine affordability from transaction history alone because it does not show your current balance, debts, or upcoming obligations."
            )
            evidence = {}
            tool_called = "request_purchase_amount"
        elif not summary["monthly"]:
            reply = (
                "There are no dated monthly transactions to compare with this purchase. Transaction history also cannot establish your available bank balance, debts, or upcoming obligations."
            )
            evidence = {"purchase_amount": float(Decimal(numbers[0].replace(",", ""))), "historical_months": 0}
            tool_called = "summarize_affordability_inputs"
        else:
            purchase_amt = Decimal(numbers[0].replace(",", ""))
            latest_month = summary["monthly"][-1]
            monthly_savings = Decimal(str(latest_month["savings"]))
            after_purchase = monthly_savings - purchase_amt
            reply = (
                f"In your latest recorded month ({latest_month['month']}), net transaction cash flow was "
                f"₹{monthly_savings:,.2f}. If the **₹{purchase_amt:,.2f}** purchase were paid entirely from that month's "
                f"net inflow, the arithmetic remainder would be **₹{after_purchase:,.2f}**. This is not an affordability "
                "assessment and excludes current balances, debts, and unrecorded obligations."
            )
            evidence = {
                "purchase_amount": float(purchase_amt),
                "latest_recorded_month": latest_month["month"],
                "latest_month_net_cash_flow": float(monthly_savings),
                "arithmetic_remainder": float(after_purchase),
            }
            tool_called = "summarize_affordability_inputs"
        return AICoPilotResponse(
            reply=reply,
            tool_called=tool_called,
            evidence=evidence,
            suggested_followups=[
                "How will this affect my 6-month savings goal?",
                "What happens if I cut dining expenses by ₹2,000?",
                "Give me a complete cash flow summary",
            ],
        )

    # 4. Forecast / Future projection
    elif any(k in query for k in ("forecast", "future", "next month", "estimate", "project")):
        monthly_history = summary["monthly"]
        if len(monthly_history) < 1:
            reply = (
                "I need at least one recorded month of transactions before I can provide a cash-flow estimate. "
                "No forecast or confidence range is available yet."
            )
            evidence = {"historical_months": 0, "forecast_available": False}
        elif not any(month["income"] > 0 for month in monthly_history) or not any(
            month["expenses"] > 0 for month in monthly_history
        ):
            reply = "Record both income and expense transactions before requesting a cash-flow estimate. No amounts have been inferred."
            evidence = {"historical_months": len(monthly_history), "forecast_available": False}
        else:
            window = monthly_history if len(monthly_history) < 3 else monthly_history[-3:]
            month_count = Decimal(len(window))
            inc = sum((Decimal(str(month["income"])) for month in window), Decimal("0.00")) / month_count
            exp = sum((Decimal(str(month["expenses"])) for month in window), Decimal("0.00")) / month_count
            proj_sav = inc - exp
            if len(window) < 3:
                reply = (
                    f"Across your {len(window)} recorded month(s), average monthly income was **₹{inc:,.2f}** and average "
                    f"monthly expenses were **₹{exp:,.2f}**, for an average net cash flow of **₹{proj_sav:,.2f}**. "
                    "This is a preliminary flat average — with under three months of history there is no trend to estimate yet."
                )
            else:
                reply = (
                    f"Across your last three recorded months, average monthly income was **₹{inc:,.2f}** and average "
                    f"monthly expenses were **₹{exp:,.2f}**, for an average net cash flow of **₹{proj_sav:,.2f}**. "
                    "This is a simple historical average, not a predictive model or guarantee."
                )
            evidence = {
                "historical_months_used": [month["month"] for month in window],
                "average_monthly_income": float(inc),
                "average_monthly_expense": float(exp),
                "average_monthly_net_cash_flow": float(proj_sav),
                "forecast_available": True,
                "preliminary": len(window) < 3,
            }
        return AICoPilotResponse(
            reply=reply,
            tool_called="get_cashflow_forecast",
            evidence=evidence,
            suggested_followups=[
                "Can I afford a ₹25,000 planned purchase?",
                "Where can I cut spending by 10%?",
                "Show my budget utilization",
            ],
        )

    # 5. Default Financial Summary
    else:
        inc = summary["income"]
        exp = summary["expenses"]
        sav = summary["savings"]
        rate = summary["savings_rate"]
        reply = (
            f"Here is your verified financial overview: \n\n"
            f"- **Recorded Income:** ₹{inc:,.2f}\n"
            f"- **Recorded Expenses:** ₹{exp:,.2f}\n"
            f"- **Net Savings:** ₹{sav:,.2f}\n"
            f"- **Savings Rate:** {rate:.1f}%\n\n"
            f"You have **{len(summary['recent_transactions'])} recent transactions** recorded. "
            "How can I assist you with your budgets, goals, or expense analysis today?"
        )
        return AICoPilotResponse(
            reply=reply,
            tool_called="get_financial_summary",
            evidence=summary,
            suggested_followups=[
                "Where did my money go this month?",
                "Detect unusual spending transactions",
                "Can I afford a planned purchase?",
                "Estimate my next month's cash flow",
            ],
        )
