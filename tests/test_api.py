import io
import os
import uuid
from datetime import date, datetime, timedelta
import pytest
import pandas as pd
from fastapi import HTTPException
from fastapi.testclient import TestClient
from backend.core.auth_rate_limit import AuthAttemptLimiter, auth_attempt_limiter
import backend.api.analytics as analytics_api
from src.database.connection import SessionLocal
from src.database.models import Plan, Subscription, User
from src.billing.catalog import seed_plan_catalog

# Ensure SQLite is used during test runs
os.environ["MONGODB_URI"] = ""
os.environ["AUTH_SECRET"] = "FZFV7XEdrrofy46GIibdRZUGCN7pAj2RycxZM9pn5vBvggTSZtYPWxRG9LynR1xV"
os.environ["GROQ_API_KEY"] = ""

from backend.main import app, load_dataframe, store

@pytest.fixture
def client():
    return TestClient(app)

def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "finsight-api"}

def test_auth_workflow(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    password = "StrongPassword123!"
    
    # 1. Signup
    res = client.post("/api/auth/signup", json={"email": email, "password": password, "name": "Test User"})
    assert res.status_code == 201
    user_data = res.json()["user"]
    assert user_data["email"] == email
    assert user_data["name"] == "Test User"
    # Session credentials must only be sent in the HTTP-only cookie.
    assert "token" not in res.json()
    assert "httponly" in res.headers["set-cookie"].lower()
    
    # 2. Duplicate signup should fail
    dup = client.post("/api/auth/signup", json={"email": email, "password": password, "name": "Test User"})
    assert dup.status_code == 409
    assert "already exists" not in dup.json()["detail"].lower()

    # 3. Me (via cookie set during signup)
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == email

    # 4. Logout
    client.post("/api/auth/logout")

    # 5. Login
    login_res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert login_res.status_code == 200
    assert "token" not in login_res.json()

    # 6. Invalid login
    bad_login = client.post("/api/auth/login", json={"email": email, "password": "WrongPassword!"})
    assert bad_login.status_code == 401


def test_auth_attempt_limiter_has_a_window_and_is_scoped_by_client_and_action():
    limiter = AuthAttemptLimiter(max_attempts=2, window_seconds=60)
    limiter.record_failure("192.0.2.10", "login", now=100)
    limiter.check("192.0.2.10", "login", now=101)
    limiter.record_failure("192.0.2.10", "login", now=102)

    with pytest.raises(HTTPException) as error:
        limiter.check("192.0.2.10", "login", now=103)
    assert getattr(error.value, "status_code", None) == 429
    assert int(error.value.headers["Retry-After"]) > 0

    limiter.check("192.0.2.11", "login", now=103)
    limiter.check("192.0.2.10", "signup", now=103)
    limiter.check("192.0.2.10", "login", now=162)


def test_login_limits_repeated_failed_attempts(client):
    auth_attempt_limiter.reset()
    payload = {"email": "unknown-rate-limit@example.com", "password": "IncorrectPassword123!"}
    try:
        for _ in range(auth_attempt_limiter.max_attempts):
            response = client.post("/api/auth/login", json=payload)
            assert response.status_code == 401

        limited = client.post("/api/auth/login", json=payload)
        assert limited.status_code == 429
        assert int(limited.headers["retry-after"]) > 0
        assert "email or password" not in limited.json()["detail"].lower()
    finally:
        auth_attempt_limiter.reset()

def test_transactions_and_analytics(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Tx User"})

    # Empty states
    dash = client.get("/api/dashboard")
    assert dash.status_code == 200
    assert dash.json()["income"] == 0

    for ep in ["expenses", "income", "savings", "monthly", "statistics"]:
        res = client.get(f"/api/analytics/{ep}")
        assert res.status_code == 200

    insights = client.get("/api/insights")
    assert insights.status_code == 200

    # Add Income
    tx1 = client.post("/api/transactions", json={
        "date": "2026-11-01",
        "description": "Salary",
        "amount": 50000.0,
        "type": "Income",
        "category": "Salary",
        "payment_method": "Bank Transfer",
        "merchant": "Tech Corp",
        "notes": "Nov salary"
    })
    assert tx1.status_code == 201
    tx1_id = tx1.json()["id"]

    # Add Expense
    tx2 = client.post("/api/transactions", json={
        "date": "2026-11-02",
        "description": "Groceries",
        "amount": 4000.0,
        "type": "Expense",
        "category": "Food",
        "payment_method": "UPI",
        "merchant": "Mart",
        "notes": ""
    })
    assert tx2.status_code == 201
    tx2_id = tx2.json()["id"]

    # List transactions
    tx_list = client.get("/api/transactions")
    assert tx_list.status_code == 200
    assert len(tx_list.json()) == 2

    # Filter transactions
    inc_only = client.get("/api/transactions?type=Income")
    assert len(inc_only.json()) == 1
    assert inc_only.json()[0]["description"] == "Salary"

    # Search transactions
    search_res = client.get("/api/transactions?search=Mart")
    assert len(search_res.json()) == 1

    # Update transaction
    updated = client.put(f"/api/transactions/{tx2_id}", json={
        "amount": 4500.0,
        "description": "Organic Groceries"
    })
    assert updated.status_code == 200
    assert updated.json()["amount"] == 4500.0
    assert updated.json()["description"] == "Organic Groceries"

    # Dashboard with data
    dash = client.get("/api/dashboard")
    assert dash.status_code == 200
    assert dash.json()["income"] == 50000.0
    assert dash.json()["expenses"] == 4500.0
    assert dash.json()["savings"] == 45500.0

    # Analytics with data
    exp_an = client.get("/api/analytics/expenses")
    assert exp_an.status_code == 200
    assert exp_an.json()["total"] == 4500.0

    inc_an = client.get("/api/analytics/income")
    assert inc_an.status_code == 200
    assert inc_an.json()["total"] == 50000.0

    stats = client.get("/api/analytics/statistics")
    assert stats.status_code == 200
    assert stats.json()["largest_expense"] == 4500.0

    # Delete transaction
    del_res = client.delete(f"/api/transactions/{tx1_id}")
    assert del_res.status_code == 204
    assert len(client.get("/api/transactions").json()) == 1


def test_recurring_payments_endpoint_is_scoped_to_the_signed_in_user(client):
    email = f"recurring_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Recurring User"})
    payment_dates = ["2026-01-01", "2026-01-31", "2026-03-02"]
    for payment_date in payment_dates:
        response = client.post("/api/transactions", json={
            "date": payment_date,
            "description": "Streaming subscription",
            "amount": "499.00",
            "type": "Expense",
            "category": "Entertainment",
            "payment_method": "Card",
            "merchant": "Netflix",
        })
        assert response.status_code == 201

    other_user = TestClient(app)
    other_email = f"other_{uuid.uuid4().hex[:8]}@example.com"
    other_user.post(
        "/api/auth/signup",
        json={"email": other_email, "password": "StrongPassword123!", "name": "Other User"},
    )
    for payment_date in payment_dates:
        response = other_user.post("/api/transactions", json={
            "date": payment_date,
            "description": "Music subscription",
            "amount": "199.00",
            "type": "Expense",
            "category": "Entertainment",
            "payment_method": "Card",
            "merchant": "Spotify",
        })
        assert response.status_code == 201

    response = client.get("/api/analytics/recurring")

    assert response.status_code == 200
    data = response.json()
    assert data["available"] is True
    assert data["items"][0]["merchant"] == "Netflix"
    assert data["items"][0]["average_amount"] == "499.00"
    assert all(item["merchant"] != "Spotify" for item in data["items"])


def test_budgets(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Budget User"})

    # Create budget
    b_res = client.post("/api/budgets", json={
        "category": "Food",
        "amount": 8000.0,
        "month_year": "2026-11"
    })
    assert b_res.status_code == 201
    b_id = b_res.json()["id"]

    # List budgets
    b_list = client.get("/api/budgets")
    assert b_list.status_code == 200
    assert len(b_list.json()) == 1

    # Update budget
    b_up = client.put(f"/api/budgets/{b_id}", json={
        "category": "Food",
        "amount": 9000.0,
        "month_year": "2026-11"
    })
    assert b_up.status_code == 200
    assert b_up.json()["amount"] == 9000.0

def test_unverified_checkout_cannot_activate_a_paid_plan(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Billing User"})

    order = client.post("/api/monetization/orders", json={"plan_code": "pro", "billing_cycle": "monthly"})
    assert order.status_code == 503

    verification = client.post("/api/monetization/verify", json={
        "razorpay_order_id": "order_forged",
        "razorpay_payment_id": "pay_forged",
        "razorpay_signature": "sandbox_verified_signature",
        "plan_code": "pro",
    })
    assert verification.status_code == 503
    assert client.get("/api/monetization/subscription").json()["plan_code"] == "free"


def test_plan_catalog_marks_unavailable_tiers_as_not_purchasable(client):
    db = SessionLocal()
    free, pro, family = (
        db.query(Plan).filter(Plan.code == code).one()
        for code in ("free", "pro", "family")
    )
    original = (free.purchasable, pro.purchasable, family.purchasable)
    try:
        free.purchasable, pro.purchasable, family.purchasable = True, False, False
        db.commit()
        response = client.get("/api/monetization/plans")

        assert response.status_code == 200
        plans = {plan["code"]: plan for plan in response.json()}
        assert plans["free"]["purchasable"] is True
        assert plans["pro"]["purchasable"] is False
        assert plans["family"]["purchasable"] is False
        assert "OCR" not in " ".join(plans["pro"]["features"])
    finally:
        free.purchasable, pro.purchasable, family.purchasable = original
        db.commit()
        db.close()


def test_plan_catalog_reads_database_prices_and_seeding_preserves_operator_changes(client):
    db = SessionLocal()
    plan = db.query(Plan).filter(Plan.code == "pro").one()
    original_price = plan.monthly_price_paise
    try:
        plan.monthly_price_paise = 12345
        db.commit()
        seed_plan_catalog(db)
        response = client.get("/api/monetization/plans")
        pro = next(item for item in response.json() if item["code"] == "pro")
        assert pro["price_inr_monthly"] == 123.45
    finally:
        plan.monthly_price_paise = original_price
        db.commit()
        db.close()


def test_paid_entitlements_require_verified_current_and_available_subscription(client):
    email = f"billing_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Billing User"})
    db = SessionLocal()
    plan = db.query(Plan).filter(Plan.code == "pro").one()
    original_purchasable = plan.purchasable
    original_entitlements = plan.entitlements
    user = db.query(User).filter(User.email == email).one()
    subscription = Subscription(
        user_id=user.id,
        plan_code="pro",
        status="active",
        razorpay_subscription_id="sub_test_only",
        current_period_end=datetime.utcnow() + timedelta(days=30),
    )
    try:
        plan.purchasable = False
        plan.entitlements = ["verified_paid_feature"]
        db.add(subscription)
        db.commit()

        unverified = client.get("/api/monetization/subscription").json()
        assert unverified["plan_code"] == "free"
        assert unverified["status"] == "pending"
        assert "verified_paid_feature" not in unverified["entitlements"]

        subscription.billing_verified = True
        subscription.verified_at = datetime.utcnow()
        db.commit()
        unavailable = client.get("/api/monetization/subscription").json()
        assert unavailable["plan_code"] == "free"

        plan.purchasable = True
        db.commit()
        verified = client.get("/api/monetization/subscription").json()
        assert verified["plan_code"] == "pro"
        assert "verified_paid_feature" in verified["entitlements"]

        subscription.current_period_end = None
        db.commit()
        expired = client.get("/api/monetization/subscription").json()
        assert expired["plan_code"] == "free"
        assert expired["status"] == "expired"
    finally:
        db.delete(subscription)
        plan.purchasable = original_purchasable
        plan.entitlements = original_entitlements
        db.commit()
        db.close()


def test_admin_metrics_are_not_available_to_regular_users(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Regular User"})

    response = client.get("/api/monetization/admin/metrics")

    assert response.status_code == 403

def test_stale_user_tier_does_not_grant_paid_subscription(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Stale Tier User"})
    db = SessionLocal()
    try:
        db.query(User).filter(User.email == email).update({"tier": "pro"})
        db.commit()
    finally:
        db.close()

    subscription = client.get("/api/monetization/subscription")

    assert subscription.status_code == 200
    assert subscription.json()["plan_code"] == "free"


def test_forecast_and_copilot_do_not_invent_values_without_history(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "No History User"})

    forecast = client.get("/api/analytics/forecast")
    assert forecast.status_code == 200
    assert forecast.json()["available"] is False
    assert forecast.json()["projections"] == []

    copilot = client.post("/api/ai/copilot", json={"message": "Estimate my next month cash flow"})
    assert copilot.status_code == 200
    assert copilot.json()["evidence"]["forecast_available"] is False
    assert "at least one recorded month" in copilot.json()["reply"]
    assert "50,000" not in copilot.json()["reply"]


def test_insights_summary_builds_all_insight_cards_from_one_user_frame(client, monkeypatch):
    email = f"summary_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={
        "email": email,
        "password": "StrongPassword123!",
        "name": "Summary User",
    })
    original = analytics_api.dataframe_for
    calls = []

    def counted_frame(db, user):
        calls.append(user["id"] if isinstance(user, dict) else user.id)
        return original(db, user)

    monkeypatch.setattr(analytics_api, "dataframe_for", counted_frame)
    response = client.get("/api/insights/summary")

    assert response.status_code == 200
    assert set(response.json()) == {
        "health_score", "anomalies", "recurring_payments", "insights"
    }
    assert len(calls) == 1
    assert calls[0] is not None


def test_affordability_copilot_requests_a_price_instead_of_assuming_one(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Price Needed User"})

    response = client.post("/api/ai/copilot", json={"message": "Can I afford a purchase?"})

    assert response.status_code == 200
    assert response.json()["tool_called"] == "request_purchase_amount"
    assert response.json()["evidence"] == {}
    assert "include the purchase price" in response.json()["reply"]


def test_what_if_simulation_requires_a_real_income_baseline(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "No Baseline User"})

    response = client.post("/api/simulate/what-if", json={"horizon_months": 2})

    assert response.status_code == 422
    assert "provide a monthly income" in response.json()["detail"]


def test_what_if_simulation_uses_recorded_monthly_averages(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Scenario User"})
    for tx_date, description, amount, transaction_type in (
        ("2026-09-01", "September salary", "100000.00", "Income"),
        ("2026-09-02", "September expenses", "40000.00", "Expense"),
        ("2026-10-01", "October salary", "120000.00", "Income"),
        ("2026-10-02", "October expenses", "60000.00", "Expense"),
    ):
        response = client.post("/api/transactions", json={
            "date": tx_date,
            "description": description,
            "amount": amount,
            "type": transaction_type,
            "category": "Other",
        })
        assert response.status_code == 201

    response = client.post("/api/simulate/what-if", json={
        "monthly_expense_reduction": "1000.00",
        "monthly_savings_addition": "2000.00",
        "planned_purchase_amount": "10000.00",
        "target_goal_amount": "50000.00",
        "horizon_months": 2,
    })

    assert response.status_code == 200
    assert response.json()["projected_monthly_savings"] == 63000.0
    assert response.json()["projected_balance_timeline"][0]["projected_balance"] == 53000.0
    assert response.json()["projected_net_savings_over_horizon"] == 116000.0
    assert response.json()["income_source"] == "recorded_average"


def test_what_if_simulation_accepts_explicit_income_assumption(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Assumption User"})

    response = client.post("/api/simulate/what-if", json={
        "monthly_income": "75000.00",
        "monthly_savings_addition": "3000.00",
        "target_goal_amount": "100000.00",
        "horizon_months": 2,
    })

    assert response.status_code == 200
    body = response.json()
    assert body["income_source"] == "user_provided"
    assert body["projected_monthly_savings"] == 78000.0
    assert "assumption" in body["purchase_affordability_verdict"] or "scenario" in body["purchase_affordability_verdict"]


def test_admin_can_access_admin_metrics(client):
    email = f"admin_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Admin User"})
    db = SessionLocal()
    try:
        db.query(User).filter(User.email == email).update({"role": "admin"})
        db.commit()
    finally:
        db.close()

    response = client.get("/api/monetization/admin/metrics")

    assert response.status_code == 200
    assert response.json()["revenue_metrics_available"] is False

def test_import_preview_reports_bad_rows_and_uses_merchant_rules_for_blank_fields(client):
    email = f"quality_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Quality User"})

    csv_content = (
        "date,description,amount,type,category,payment_method,merchant\n"
        "2026-11-01,UPI/DR/432109876543/SWIGGY/ICICI/swiggy@icici/Order123,450.00,Expense,,,\n"
        "not-a-date,Bad date and amount,not-money,Expense,,,\n"
        "2026-11-03,Invalid type,4.00,Unknown,,,\n"
        "2026-11-04,,5.00,Expense,,,\n"
    )
    files = {"file": ("quality.csv", csv_content.encode("utf-8"), "text/csv")}
    preview = client.post("/api/import/preview", files=files)

    assert preview.status_code == 200
    preview_data = preview.json()
    assert preview_data["valid_rows"] == 1
    assert preview_data["invalid_rows"] == 3
    assert preview_data["row_errors"] == [
        {"row": 2, "errors": ["Date is missing or invalid", "Amount is missing, invalid, or non-finite"]},
        {"row": 3, "errors": ["Transaction type must be income or expense"]},
        {"row": 4, "errors": ["Description is missing"]},
    ]
    assert preview_data["preview_rows"][0]["amount"] == "450.00"
    assert preview_data["preview_rows"][0]["merchant"] == "Swiggy"
    assert preview_data["preview_rows"][0]["category"] == "Food & Dining"
    assert preview_data["preview_rows"][0]["payment_method"] == "UPI"
    assert preview_data["credits_total"] == "0.00"
    assert preview_data["debits_total"] == "450.00"

    imported = client.post(
        "/api/import",
        files={"file": ("quality.csv", csv_content.encode("utf-8"), "text/csv")},
        data={"confirm": "true"},
    )
    assert imported.status_code == 200
    assert imported.json()["imported"] == 1
    assert imported.json()["report"]["invalid_rows_removed"] == 3
    assert imported.json()["report"]["credits_total"] == "0.00"
    assert imported.json()["report"]["debits_total"] == "450.00"
    transaction = client.get("/api/transactions").json()[0]
    assert transaction["merchant"] == "Swiggy"
    assert transaction["category"] == "Food & Dining"
    assert transaction["categorization_confidence"] == 0.9


def test_import_preview_shows_bounded_errors_when_every_row_is_invalid(client):
    email = f"invalid_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Invalid User"})
    rows = ["date,description,amount,type"] + ["not-a-date,,not-money,Unknown"] * 51

    response = client.post(
        "/api/import/preview",
        files={"file": ("invalid.csv", "\n".join(rows).encode("utf-8"), "text/csv")},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["valid_rows"] == 0
    assert data["invalid_rows"] == 51
    assert len(data["row_errors"]) == 50
    assert data["row_errors_truncated"] is True
    assert data["preview_rows"] == []


def test_sample_statement_csv_download(client):
    response = client.get("/api/import/sample.csv")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "finsight-sample-statement.csv" in response.headers["content-disposition"]
    frame = pd.read_csv(io.BytesIO(response.content))
    assert list(frame.columns)[:4] == ["date", "description", "amount", "type"]
    assert len(frame) >= 5
    assert set(frame["type"].str.lower()) <= {"income", "expense"}


def test_csv_import_export(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "CSV User"})

    csv_content = (
        "date,description,amount,type,category,payment_method,merchant\n"
        "2026-11-01,Coffee,120.00,Expense,Food,UPI,Cafe\n"
        "2026-11-02,Book,450.00,Expense,Education,Card,Bookstore\n"
    )
    preview = client.post(
        "/api/import/csv/preview",
        files={"file": ("transactions.csv", csv_content.encode("utf-8"), "text/csv")}
    )
    assert preview.status_code == 200
    assert preview.json()["valid_rows"] == 2
    assert len(client.get("/api/transactions").json()) == 0

    unconfirmed = client.post(
        "/api/import/csv",
        files={"file": ("transactions.csv", csv_content.encode("utf-8"), "text/csv")}
    )
    assert unconfirmed.status_code == 409

    res = client.post(
        "/api/import/csv",
        files={"file": ("transactions.csv", csv_content.encode("utf-8"), "text/csv")},
        data={"confirm": "true"},
    )
    assert res.status_code == 200
    assert res.json()["imported"] == 2

    # Check transactions imported
    txs = client.get("/api/transactions")
    assert len(txs.json()) == 2
    assert all(transaction["categorization_confidence"] == 1.0 for transaction in txs.json())

    # Re-importing the same statement is idempotent and preserves existing rows.
    repeated = client.post(
        "/api/import/csv",
        files={"file": ("transactions.csv", csv_content.encode("utf-8"), "text/csv")},
        data={"confirm": "true"},
    )
    assert repeated.status_code == 200
    assert repeated.json()["imported"] == 0
    assert repeated.json()["report"]["duplicates_skipped"] == 2
    assert len(client.get("/api/transactions").json()) == 2

    # Export CSV
    export = client.get("/api/export/csv")
    assert export.status_code == 200
    assert b"Coffee" in export.content
    assert b"Book" in export.content


def test_csv_export_neutralizes_formula_cells_after_leading_whitespace(client):
    email = f"formula_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={
        "email": email,
        "password": "StrongPassword123!",
        "name": "Formula Guard User",
    })
    payload = {
        "date": "2026-11-10",
        "description": "=HYPERLINK(\"https://example.invalid\",\"open\")",
        "amount": "12.50",
        "type": "Expense",
        "category": "Food",
        "payment_method": "\t=IMPORTXML(\"https://example.invalid\",\"//x\")",
        "merchant": "  +cmd|'/C calc'!A0",
        "notes": "@SUM(A1:A2)",
    }
    created = client.post("/api/transactions", json=payload)
    assert created.status_code == 201

    exported = client.get("/api/export/csv")

    assert exported.status_code == 200
    assert "'=HYPERLINK" in exported.text
    assert "'\t=IMPORTXML" in exported.text
    assert "'  +cmd" in exported.text
    assert "'@SUM" in exported.text

def test_mongodb_csv_import_serializes_dates(monkeypatch):
    captured = {}

    class MongoStub:
        def existing_transaction_ids(self, user_id, transaction_ids):
            return set()

        def append_transactions(self, user_id, documents):
            captured["user_id"] = user_id
            captured["documents"] = documents

    monkeypatch.setattr(store, "mongo", MongoStub())
    frame = pd.DataFrame({
        "date": ["2026-11-01"],
        "description": ["Coffee"],
        "amount": [120],
        "type": ["Expense"],
    })

    result = load_dataframe(None, frame, {"id": 123})

    assert result["imported"] == 1
    assert captured["user_id"] == 123
    assert captured["documents"][0]["date"] == "2026-11-01"


def test_csv_import_appends_instead_of_replacing(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Append User"})
    existing = client.post("/api/transactions", json={
        "date": "2026-11-01", "description": "Existing transaction", "amount": 25,
        "type": "Expense", "category": "Other",
    })
    assert existing.status_code == 201

    content = "date,description,amount,type\n2026-11-02,Coffee,120,Expense\n"
    imported = client.post("/api/import/csv", files={"file": ("append.csv", content.encode(), "text/csv")}, data={"confirm": "true"})

    assert imported.status_code == 200
    assert imported.json()["imported"] == 1
    transactions = client.get("/api/transactions").json()
    assert {row["description"] for row in transactions} == {"Existing transaction", "Coffee"}


def test_money_inputs_and_dashboard_totals_keep_cent_precision(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Money User"})
    for description, amount in (("First", "0.10"), ("Second", "0.20")):
        response = client.post("/api/transactions", json={
            "date": "2026-11-01", "description": description, "amount": amount,
            "type": "Expense", "category": "Other",
        })
        assert response.status_code == 201
    assert client.get("/api/dashboard").json()["expenses"] == 0.3

    invalid = client.post("/api/transactions", json={
        "date": "2026-11-01", "description": "Sub-paise", "amount": "0.001",
        "type": "Expense", "category": "Other",
    })
    assert invalid.status_code == 422


def test_import_retains_identical_rows_and_skips_them_on_reimport(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Repeated Row User"})
    content = "date,description,amount,type\n2026-11-01,Coffee,120.00,Expense\n2026-11-01,Coffee,120.00,Expense\n"

    first = client.post("/api/import/csv", files={"file": ("repeated.csv", content.encode(), "text/csv")}, data={"confirm": "true"})
    assert first.status_code == 200
    assert first.json()["imported"] == 2
    assert len(client.get("/api/transactions").json()) == 2

    second = client.post("/api/import/csv", files={"file": ("repeated.csv", content.encode(), "text/csv")}, data={"confirm": "true"})
    assert second.status_code == 200
    assert second.json()["imported"] == 0



def _session_token(response) -> str:
    cookie = response.headers["set-cookie"]
    for part in cookie.split(";"):
        part = part.strip()
        if part.startswith("finsight_token="):
            return part.split("=", 1)[1]
    raise AssertionError("finsight_token cookie missing")


def test_logout_revokes_session_token(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    signup = client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Revoke User"})
    token = _session_token(signup)

    assert client.post("/api/auth/logout").status_code == 204

    replay = client.get("/api/auth/me", headers={"Cookie": f"finsight_token={token}"})
    assert replay.status_code == 401


def test_delete_account_removes_user_and_data(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    password = "StrongPassword123!"
    client.post("/api/auth/signup", json={"email": email, "password": password, "name": "Delete User"})
    client.post("/api/transactions", json={
        "date": "2026-11-01", "description": "Groceries", "amount": "100.00",
        "type": "Expense", "category": "groceries",
    })
    client.post("/api/budgets", json={"category": "groceries", "amount": 500, "month_year": "2026-11"})

    wrong = client.request("DELETE", "/api/auth/me", json={"password": "WrongPassword1!"})
    assert wrong.status_code == 403
    assert client.get("/api/auth/me").status_code == 200

    deleted = client.request("DELETE", "/api/auth/me", json={"password": password})
    assert deleted.status_code == 204
    assert client.get("/api/auth/me").status_code == 401

    relogin = client.post("/api/auth/login", json={"email": email, "password": password})
    assert relogin.status_code == 401


def test_budget_delete(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Budget Delete"})
    created = client.post("/api/budgets", json={"category": "dining", "amount": 2000, "month_year": "2026-11"})
    budget_id = created.json()["id"]

    assert client.delete(f"/api/budgets/{budget_id}").status_code == 204
    assert client.get("/api/budgets").json() == []
    assert client.delete(f"/api/budgets/{budget_id}").status_code == 404


def test_alert_preferences_crud_and_disable(client):
    email = f"alerts_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Alerts User"})

    default_prefs = client.get("/api/alerts/preferences").json()
    assert default_prefs == {"alerts_enabled": True, "budget_threshold_pct": 85, "frequency": "monthly"}

    updated = client.put("/api/alerts/preferences", json={
        "alerts_enabled": False,
        "budget_threshold_pct": 90,
        "frequency": "weekly",
    })
    assert updated.status_code == 200
    assert updated.json()["alerts_enabled"] is False
    assert client.get("/api/alerts/preferences").json()["frequency"] == "weekly"
    assert client.put("/api/alerts/preferences", json={"frequency": "hourly"}).status_code == 422

    current_month = datetime.utcnow().strftime("%Y-%m")
    client.post("/api/budgets", json={"category": "Food", "amount": 1000, "month_year": current_month})
    client.post("/api/transactions", json={
        "date": date.today().isoformat(),
        "description": "Team lunch",
        "amount": 950,
        "type": "Expense",
        "category": "Food",
    })

    # Disabled: no new budget alert is generated
    alerts = client.get("/api/alerts").json()
    assert not any(a["alert_type"] == "budget_threshold" for a in alerts)

    # Re-enabled at 85%: the 95% budget now alerts
    client.put("/api/alerts/preferences", json={"alerts_enabled": True, "budget_threshold_pct": 85})
    alerts = client.get("/api/alerts").json()
    assert any(a["alert_type"] == "budget_threshold" for a in alerts)


def test_recurring_payment_marks(client):
    email = f"recurring_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Recurring User"})

    base = date(2026, 1, 5)
    for i in range(3):
        tx_date = base + timedelta(days=30 * i)
        client.post("/api/transactions", json={
            "date": tx_date.isoformat(),
            "description": "Netflix subscription",
            "amount": 649,
            "type": "Expense",
            "category": "Entertainment",
            "merchant": "Netflix",
        })

    recurring = client.get("/api/analytics/recurring").json()
    assert recurring["available"] is True
    item = next((i for i in recurring["items"] if i["merchant"] == "Netflix"), None)
    assert item is not None
    assert item["status"] is None
    assert item["key"]

    marked = client.post("/api/analytics/recurring/marks", json={"key": item["key"], "status": "confirmed"})
    assert marked.status_code == 200

    recurring = client.get("/api/analytics/recurring").json()
    item = next(i for i in recurring["items"] if i["key"] == item["key"])
    assert item["status"] == "confirmed"

    # Summary endpoint carries the same marks
    summary = client.get("/api/insights/summary").json()
    summary_item = next(i for i in summary["recurring_payments"]["items"] if i["key"] == item["key"])
    assert summary_item["status"] == "confirmed"

    cleared = client.post("/api/analytics/recurring/marks", json={"key": item["key"], "status": "cleared"})
    assert cleared.status_code == 200
    recurring = client.get("/api/analytics/recurring").json()
    item = next(i for i in recurring["items"] if i["key"] == item["key"])
    assert item["status"] is None

    assert client.post("/api/analytics/recurring/marks", json={"key": "x", "status": "bogus"}).status_code == 422


def test_anomaly_dismissal(client):
    email = f"anom_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Anomaly User"})

    base = date(2026, 3, 1)
    amounts = [100, 120, 110, 5000]
    created_ids = []
    for i, amount in enumerate(amounts):
        res = client.post("/api/transactions", json={
            "date": (base + timedelta(days=i)).isoformat(),
            "description": f"Shopping run {i}",
            "amount": amount,
            "type": "Expense",
            "category": "Shopping",
        })
        created_ids.append(res.json()["id"])

    anomalies = client.get("/api/analytics/anomalies").json()
    flagged = [a for a in anomalies if a["id"] == created_ids[3]]
    assert flagged, "expected the ₹5,000 transaction to be flagged"

    dismiss = client.post("/api/analytics/anomalies/dismissal", json={"transaction_id": created_ids[3], "dismissed": True})
    assert dismiss.status_code == 200
    anomalies = client.get("/api/analytics/anomalies").json()
    assert all(a["id"] != created_ids[3] for a in anomalies)

    # Dismissed flags stay hidden in the insights summary too
    summary = client.get("/api/insights/summary").json()
    assert all(a["id"] != created_ids[3] for a in summary["anomalies"])

    # Restore brings the flag back
    client.post("/api/analytics/anomalies/dismissal", json={"transaction_id": created_ids[3], "dismissed": False})
    anomalies = client.get("/api/analytics/anomalies").json()
    assert any(a["id"] == created_ids[3] for a in anomalies)


def test_transaction_split_and_restore(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Split User"})
    created = client.post("/api/transactions", json={
        "date": "2025-03-10", "description": "Big Bazaar Shopping", "amount": 2000,
        "type": "Expense", "category": "Shopping",
    })
    tx_id = created.json()["id"]

    bad = client.post(f"/api/transactions/{tx_id}/split", json={"parts": [
        {"category": "Groceries", "amount": 800}, {"category": "Household", "amount": 800},
    ]})
    assert bad.status_code == 422

    ok = client.post(f"/api/transactions/{tx_id}/split", json={"parts": [
        {"category": "Groceries", "amount": 1200}, {"category": "Household", "amount": 800},
    ]})
    assert ok.status_code == 200
    assert len(ok.json()) == 2
    assert {p["category"] for p in ok.json()} == {"Groceries", "Household"}

    deleted = client.get("/api/transactions/deleted")
    assert any(item["id"] == tx_id for item in deleted.json())
    restored = client.post(f"/api/transactions/{tx_id}/restore")
    assert restored.status_code == 200
