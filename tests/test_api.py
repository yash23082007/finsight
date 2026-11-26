import io
import os
import uuid
import pytest
import pandas as pd
from fastapi.testclient import TestClient

# Ensure SQLite is used during test runs
os.environ["MONGODB_URI"] = ""
os.environ["AUTH_SECRET"] = "FZFV7XEdrrofy46GIibdRZUGCN7pAj2RycxZM9pn5vBvggTSZtYPWxRG9LynR1xV"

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

def test_csv_import_export(client):
    email = f"user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "CSV User"})

    csv_content = (
        "date,description,amount,type,category,payment_method,merchant\n"
        "2026-11-01,Coffee,120.00,Expense,Food,UPI,Cafe\n"
        "2026-11-02,Book,450.00,Expense,Education,Card,Bookstore\n"
    )
    res = client.post(
        "/api/import/csv",
        files={"file": ("transactions.csv", csv_content.encode("utf-8"), "text/csv")}
    )
    assert res.status_code == 200
    assert res.json()["imported"] == 2

    # Check transactions imported
    txs = client.get("/api/transactions")
    assert len(txs.json()) == 2

    # Export CSV
    export = client.get("/api/export/csv")
    assert export.status_code == 200
    assert b"Coffee" in export.content
    assert b"Book" in export.content

def test_mongodb_csv_import_serializes_dates(monkeypatch):
    captured = {}

    class MongoStub:
        def replace_transactions(self, user_id, documents):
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

