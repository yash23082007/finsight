from datetime import date, timedelta
import uuid

import pandas as pd
from fastapi.testclient import TestClient
from backend.main import app
from src.analytics.health_score import HealthScoreCalculator


def test_actual_ratios_are_not_normalized_scores():
    result = HealthScoreCalculator.calculate_score(pd.DataFrame([
        dict(date="2026-01-01", type="Income", amount=100000),
        dict(date="2026-01-02", type="Expense", amount=2500),
    ]))
    assert result["score"] == 80
    assert result["ratios"] == [97.5, 2.5]
    assert list(result["points"].values()) == [40, 40, 0]


def test_posted_transactions_and_sorted_cursors():
    client = TestClient(app)
    email = f"{uuid.uuid4().hex}@example.com"
    assert client.post("/api/auth/signup", json=dict(email=email, name="Test", password="StrongPassword123!")).status_code == 201
    payload = dict(date="2025-02-01", description="Coffee: test", type="Expense", amount=10)
    for bad in [dict(date=(date.today()+timedelta(days=2)).isoformat()), dict(amount=10000000000), dict(amount=0)]:
        assert client.post("/api/transactions", json={**payload, **bad}).status_code == 422
    for amount in [10, 2, 2, 12]:
        assert client.post("/api/transactions", json={**payload, "amount": amount}).is_success
    for field in ["amount", "date", "description", "category", "payment_method"]:
        for direction in ["asc", "desc"]:
            query = dict(sort_by=field, direction=direction, limit=1)
            rows = []
            for _ in range(4):
                response = client.post("/api/ledger/search", json=query)
                assert response.is_success, response.text
                page = response.json()
                rows.extend(page["items"])
                query["cursor"] = page["next_cursor"]
            assert query["cursor"] is None
            assert len({r["id"] for r in rows}) == 4
            if field == "amount":
                assert [float(r[field]) for r in rows] == sorted([2, 2, 10, 12], reverse=direction=="desc")
    query = dict(sort_by="amount", limit=1)
    cursor = client.post("/api/ledger/search", json=query).json()["next_cursor"]
    assert client.post("/api/ledger/search", json=dict(cursor=cursor, sort_by="date")).status_code == 422
    assert client.post("/api/ledger/search", json=dict(sort_by="unknown")).status_code == 422


def test_nested_categories_and_goal_updates():
    from decimal import Decimal
    from backend.api.planning import _budget_spending

    totals = {"food": Decimal("5"), "food → tea → upi": Decimal("15"), "food store": Decimal("20")}
    assert _budget_spending(totals, "Food") == Decimal("20")
    assert _budget_spending(totals, "Food → Tea") == Decimal("15")
    client = TestClient(app)
    email = f"{uuid.uuid4().hex}@example.com"
    assert client.post("/api/auth/signup", json=dict(email=email, name="Test", password="StrongPassword123!")).is_success
    created = client.post("/api/goals", json=dict(title="Trip", target_amount=2000)).json()
    updated = client.put(f"/api/goals/{created['id']}", json={"category": "Travel", "current_amount": 400})
    assert updated.is_success and updated.json()["category"] == "Travel"
    assert client.get("/api/goals").json()[0]["current_amount"] == 400
