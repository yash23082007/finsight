from __future__ import annotations

import io
import os
import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from datetime import date
from pathlib import Path
from typing import Any, Generator, Optional

import pandas as pd
from dotenv import find_dotenv, load_dotenv
from fastapi import Cookie, Depends, FastAPI, File, Header, HTTPException, Query, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
env_file = os.path.join(APP_DIR, ".env")
if os.path.isfile(env_file):
    load_dotenv(env_file)
load_dotenv(find_dotenv(usecwd=True))

from src.analytics.insights import InsightEngine
from src.analytics.health_score import HealthScoreCalculator
from src.database.connection import SessionLocal, init_db
from src.database.models import Budget, Transaction, User
from src.database.repository import Repository
from src.database.store import Store
from src.data.cleaner import DataCleaner
from src.data.validator import DataValidator

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
MAX_UPLOAD_ROWS = 100_000
CORS_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]
CORS_ORIGINS.extend(
    origin
    for origin in (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
    )
    if origin not in CORS_ORIGINS
)
# Auto-detect Vercel deployment URL
_vercel_url = os.getenv("VERCEL_URL")
if _vercel_url:
    for scheme in ("https://", "http://"):
        candidate = f"{scheme}{_vercel_url}"
        if candidate not in CORS_ORIGINS:
            CORS_ORIGINS.append(candidate)
_vercel_project = os.getenv("VERCEL_PROJECT_PRODUCTION_URL")
if _vercel_project:
    candidate = f"https://{_vercel_project}"
    if candidate not in CORS_ORIGINS:
        CORS_ORIGINS.append(candidate)
COOKIE_SAMESITE = (os.getenv("COOKIE_SAMESITE") or "lax").strip().lower()
if COOKIE_SAMESITE not in {"lax", "strict", "none"}:
    raise ValueError("COOKIE_SAMESITE must be 'lax', 'strict', or 'none'")
COOKIE_SECURE = (
    bool(os.getenv("VERCEL"))
    or COOKIE_SAMESITE == "none"
    or (os.getenv("COOKIE_SECURE") or "").strip().lower() in {"1", "true", "yes"}
)

app = FastAPI(title="FinSight API", version="1.0.0", description="REST API for personal financial analysis")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
store = Store()


class TransactionBase(BaseModel):
    date: date
    description: str = Field(min_length=1, max_length=200)
    amount: float = Field(ge=0)
    type: str = Field(pattern="^(Income|Expense)$")
    category: str = Field(default="Other", max_length=80)
    payment_method: str = Field(default="Other", max_length=80)
    merchant: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=500)


class TransactionCreate(TransactionBase):
    pass


class TransactionUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: Optional[date] = None
    description: Optional[str] = Field(default=None, min_length=1, max_length=200)
    amount: Optional[float] = Field(default=None, ge=0)
    type: Optional[str] = Field(default=None, pattern="^(Income|Expense)$")
    category: Optional[str] = Field(default=None, max_length=80)
    payment_method: Optional[str] = Field(default=None, max_length=80)
    merchant: Optional[str] = Field(default=None, max_length=120)
    notes: Optional[str] = Field(default=None, max_length=500)


class TransactionResponse(TransactionBase):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: Optional[int] = None


class BudgetCreate(BaseModel):
    category: str = Field(min_length=1, max_length=80)
    amount: float = Field(ge=0)
    month_year: str = Field(pattern=r"^\d{4}-\d{2}$")


class BudgetResponse(BudgetCreate):
    model_config = ConfigDict(from_attributes=True)
    id: int


class AuthPayload(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=8, max_length=128)
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)


class UserResponse(BaseModel):
    id: int
    email: str
    name: str


class AuthResponse(BaseModel):
    user: UserResponse


def get_db() -> Generator[Session | None, None, None]:
    if store.using_mongo():
        yield None
        return
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def password_hash(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 210_000)
    return f"{base64.urlsafe_b64encode(salt).decode()}${base64.urlsafe_b64encode(digest).decode()}"


def password_matches(password: str, stored: str) -> bool:
    try:
        salt_text, digest_text = stored.split("$", 1)
        expected = password_hash(password, base64.urlsafe_b64decode(salt_text))
        return hmac.compare_digest(expected, stored)
    except (ValueError, TypeError):
        return False


def make_token(user: User | dict[str, Any]) -> str:
    user_id = user["id"] if isinstance(user, dict) else user.id
    payload = base64.urlsafe_b64encode(json.dumps({"id": user_id, "exp": int(time.time()) + 30 * 24 * 3600}).encode()).decode().rstrip("=")
    secret = auth_secret()
    signature = hmac.new(secret, payload.encode(), hashlib.sha256).hexdigest()
    return f"{payload}.{signature}"


def set_auth_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        "finsight_token",
        token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite=COOKIE_SAMESITE,
        max_age=30 * 24 * 3600,
    )


def auth_secret() -> bytes:
    value = (os.getenv("AUTH_SECRET") or "").strip()
    if not value or len(value) < 32:
        raise HTTPException(status_code=503, detail="AUTH_SECRET must be at least 32 characters")
    return value.encode()


def current_user(
    authorization: Optional[str] = Header(default=None),
    finsight_token: Optional[str] = Cookie(default=None),
    db: Session | None = Depends(get_db),
) -> User | dict[str, Any]:
    token = finsight_token
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1]
    if not token:
        raise HTTPException(status_code=401, detail="Sign in to continue")
    try:
        payload, signature = token.split(".", 1)
        secret = auth_secret()
        expected = hmac.new(secret, payload.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(signature, expected):
            raise ValueError
        claims = json.loads(base64.urlsafe_b64decode(payload + "==="))
        if int(claims["exp"]) <= int(time.time()):
            raise ValueError
        user_id = claims["id"]
        user = store.mongo.find_user_by_id(int(user_id)) if store.mongo else db.get(User, int(user_id))
    except (ValueError, TypeError, KeyError, json.JSONDecodeError):
        user = None
    if not user:
        raise HTTPException(status_code=401, detail="Invalid session")
    return user


def transaction_dict(transaction: Transaction) -> dict[str, Any]:
    return {
        "id": transaction.id,
        "date": transaction.date.isoformat(),
        "description": transaction.description,
        "amount": transaction.amount,
        "type": transaction.type,
        "category": transaction.category,
        "payment_method": transaction.payment_method,
        "merchant": transaction.merchant,
        "notes": transaction.notes or "",
    }


def dataframe_for(db: Session | None, user: User | dict[str, Any]) -> pd.DataFrame:
    standard_cols = ["id", "date", "description", "amount", "type", "category", "payment_method", "merchant", "notes"]
    if store.mongo:
        df = store.mongo.dataframe(user["id"])
    else:
        query = db.query(Transaction).filter(Transaction.user_id == user.id)
        df = pd.read_sql(query.statement, db.bind)
    if df.empty:
        return pd.DataFrame(columns=standard_cols)
    return df


def load_dataframe(db: Session | None, frame: pd.DataFrame, user: User | dict[str, Any]) -> dict[str, Any]:
    cleaned, report = DataCleaner.clean_data(frame)
    if cleaned.empty:
        raise HTTPException(
            status_code=422,
            detail="No valid transactions found in the CSV. Please ensure dates, amounts, and transaction types are valid."
        )
    used_ids: set[str] = set()
    transactions = []
    for _, row in cleaned.iterrows():
        transaction_id = str(row.get("transaction_id", "")).strip()
        if not transaction_id or transaction_id in used_ids or transaction_id.lower() in {"nan", "none"}:
            transaction_id = str(uuid.uuid4())
        used_ids.add(transaction_id)
        document = dict(
            id=transaction_id,
            date=pd.to_datetime(row["date"]).date(),
            description=str(row.get("description", "Unknown")),
            amount=float(row["amount"]),
            type=str(row.get("type", "Expense")),
            category=str(row.get("category", "Other")),
            payment_method=str(row.get("payment_method", "Other")),
            merchant=str(row.get("merchant", "")),
            notes=str(row.get("notes", "")),
            user_id=user["id"] if isinstance(user, dict) else user.id,
        )
        if store.mongo:
            # PyMongo/BSON cannot encode datetime.date; keep Mongo dates in the
            # same ISO-8601 string form used by the transaction API.
            document["date"] = document["date"].isoformat()
            transactions.append(document)
        else:
            transactions.append(Transaction(**document))
    if store.mongo:
        store.mongo.replace_transactions(user["id"], transactions)
        return {"imported": len(transactions), "report": report}
    repo = Repository(db)
    db.query(Transaction).filter(Transaction.user_id == user.id).delete()
    repo.bulk_add_transactions(transactions)
    return {"imported": len(transactions), "report": report}


def initialize_database() -> None:
    if not store.using_mongo():
        init_db()


@app.on_event("startup")
def startup() -> None:
    initialize_database()


@app.get("/api/health")
@app.get("/healthz", include_in_schema=False)
def health() -> dict[str, str]:
    try:
        store.ping()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}") from exc
    return {"status": "ok", "service": "finsight-api"}


@app.post("/api/auth/signup", response_model=AuthResponse, status_code=201)
def signup(payload: AuthPayload, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    # Validate token configuration before persisting a user. Otherwise a missing
    # AUTH_SECRET can create an account that the user cannot sign into.
    auth_secret()
    email = payload.email.strip().lower()
    if store.mongo:
        if store.mongo.find_user_by_email(email):
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        user = store.mongo.create_user(email, payload.name or email.split("@")[0].title(), password_hash(payload.password))
        token = make_token(user)
        set_auth_cookie(response, token)
        return AuthResponse(user=UserResponse(**{key: user[key] for key in ("id", "email", "name")}))
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
    user = User(email=email, name=payload.name or email.split("@")[0].title(), password_hash=password_hash(payload.password))
    db.add(user)
    db.commit()
    db.refresh(user)
    token = make_token(user)
    set_auth_cookie(response, token)
    return AuthResponse(user=UserResponse.model_validate(user, from_attributes=True))


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: AuthPayload, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    email = payload.email.strip().lower()
    if store.mongo:
        user = store.mongo.find_user_by_email(email)
        if not user or not password_matches(payload.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        token = make_token(user)
        set_auth_cookie(response, token)
        return AuthResponse(user=UserResponse(**{key: user[key] for key in ("id", "email", "name")}))
    user = db.query(User).filter(User.email == email).first()
    if not user or not password_matches(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = make_token(user)
    set_auth_cookie(response, token)
    return AuthResponse(user=UserResponse.model_validate(user, from_attributes=True))


@app.post("/api/auth/logout", status_code=204)
def logout(response: Response) -> None:
    response.delete_cookie("finsight_token")


@app.get("/api/auth/me", response_model=UserResponse)
def me(user: User = Depends(current_user)) -> UserResponse:
    if isinstance(user, dict):
        return UserResponse(**{key: user[key] for key in ("id", "email", "name")})
    return UserResponse.model_validate(user, from_attributes=True)


@app.get("/api/dashboard")
def dashboard(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "amount" not in frame.columns:
        return {"income": 0.0, "expenses": 0.0, "savings": 0.0, "savings_rate": 0.0, "monthly": [], "categories": [], "recent_transactions": []}
    frame = frame.copy()
    frame["date"] = pd.to_datetime(frame["date"], errors="coerce")
    frame = frame.dropna(subset=["date"])
    if frame.empty:
        return {"income": 0.0, "expenses": 0.0, "savings": 0.0, "savings_rate": 0.0, "monthly": [], "categories": [], "recent_transactions": []}

    income = float(frame.loc[frame["type"] == "Income", "amount"].sum())
    expenses = float(frame.loc[frame["type"] == "Expense", "amount"].sum())
    
    monthly_grouped = frame.assign(month=frame["date"].dt.to_period("M").astype(str)).groupby(["month", "type"])["amount"].sum().unstack(fill_value=0).reset_index()
    monthly_rows = [
        {
            "month": str(row["month"]),
            "income": float(row.get("Income", 0)),
            "expenses": float(row.get("Expense", 0)),
            "savings": float(row.get("Income", 0) - row.get("Expense", 0)),
        }
        for _, row in monthly_grouped.iterrows()
    ]
    
    expenses_df = frame[frame["type"] == "Expense"]
    if not expenses_df.empty and "category" in expenses_df.columns:
        categories = expenses_df.groupby("category")["amount"].sum().sort_values(ascending=False).reset_index()
        cat_rows = [{"name": str(row["category"]), "value": float(row["amount"])} for _, row in categories.iterrows()]
    else:
        cat_rows = []

    recent = frame.sort_values("date", ascending=False).head(8).to_dict("records")
    for row in recent:
        if pd.notna(row.get("date")):
            row["date"] = pd.Timestamp(row["date"]).date().isoformat()
        if "amount" in row and row["amount"] is not None:
            row["amount"] = float(row["amount"])

    savings = income - expenses
    savings_rate = (savings / income * 100) if income > 0 else 0.0
    return {
        "income": income,
        "expenses": expenses,
        "savings": savings,
        "savings_rate": savings_rate,
        "monthly": monthly_rows,
        "categories": cat_rows,
        "recent_transactions": recent,
    }


@app.get("/api/transactions", response_model=list[TransactionResponse])
def transactions(db: Session = Depends(get_db), user: User = Depends(current_user), search: Optional[str] = Query(default=None), transaction_type: Optional[str] = Query(default=None, alias="type"), category: Optional[str] = None) -> list[Transaction]:
    if store.mongo:
        return store.mongo.list_transactions(user["id"], search, transaction_type, category)
    query = db.query(Transaction).filter(Transaction.user_id == user.id).order_by(Transaction.date.desc())
    if transaction_type:
        query = query.filter(Transaction.type == transaction_type)
    if category:
        query = query.filter(Transaction.category == category)
    if search:
        needle = f"%{search}%"
        query = query.filter((Transaction.description.ilike(needle)) | (Transaction.merchant.ilike(needle)))
    return query.all()


@app.post("/api/transactions", response_model=TransactionResponse, status_code=201)
def create_transaction(payload: TransactionCreate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> Transaction:
    if store.mongo:
        return store.mongo.save_transaction({"id": str(uuid.uuid4()), "user_id": user["id"], **payload.model_dump(), "date": payload.date.isoformat()})
    transaction = Transaction(id=str(uuid.uuid4()), user_id=user.id, **payload.model_dump())
    return Repository(db).add_transaction(transaction)


@app.put("/api/transactions/{transaction_id}", response_model=TransactionResponse)
def update_transaction(transaction_id: str, payload: TransactionUpdate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> Transaction:
    if store.mongo:
        transaction = store.mongo.get_transaction(transaction_id, user["id"])
        if not transaction:
            raise HTTPException(status_code=404, detail="Transaction not found")
        transaction.update(payload.model_dump(exclude_unset=True))
        if isinstance(transaction.get("date"), date):
            transaction["date"] = transaction["date"].isoformat()
        return store.mongo.save_transaction(transaction)
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    for field, value in payload.model_dump(exclude_unset=True).items():
        setattr(transaction, field, value)
    db.commit()
    db.refresh(transaction)
    return transaction


@app.delete("/api/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> None:
    if store.mongo:
        if not store.mongo.delete_transaction(transaction_id, user["id"]):
            raise HTTPException(status_code=404, detail="Transaction not found")
        return
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    db.delete(transaction)
    db.commit()


@app.get("/api/analytics/expenses")
def expense_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "category" not in frame.columns:
        return {"total": 0.0, "by_category": []}
    expenses = frame[frame["type"] == "Expense"]
    if expenses.empty:
        return {"total": 0.0, "by_category": []}
    return {
        "total": float(expenses["amount"].sum()),
        "by_category": [
            {"category": str(category), "amount": float(amount)}
            for category, amount in expenses.groupby("category")["amount"].sum().sort_values(ascending=False).items()
        ],
    }


@app.get("/api/analytics/income")
def income_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "category" not in frame.columns:
        return {"total": 0.0, "by_category": []}
    income = frame[frame["type"] == "Income"]
    if income.empty:
        return {"total": 0.0, "by_category": []}
    return {
        "total": float(income["amount"].sum()),
        "by_category": [
            {"category": str(category), "amount": float(amount)}
            for category, amount in income.groupby("category")["amount"].sum().items()
        ],
    }


@app.get("/api/analytics/savings")
def savings_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    summary = dashboard(db, user)
    return {"savings": summary["savings"], "savings_rate": summary["savings_rate"], "monthly": summary["monthly"]}


@app.get("/api/analytics/monthly")
def monthly_analytics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[dict[str, Any]]:
    return dashboard(db, user)["monthly"]


@app.get("/api/analytics/statistics")
def statistics(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    if frame.empty or "type" not in frame.columns or "amount" not in frame.columns:
        return {"average_expense": 0.0, "median_expense": 0.0, "largest_expense": 0.0, "transaction_count": 0}
    expenses = frame.loc[frame["type"] == "Expense", "amount"]
    avg_exp = float(expenses.mean()) if not expenses.empty and pd.notna(expenses.mean()) else 0.0
    med_exp = float(expenses.median()) if not expenses.empty and pd.notna(expenses.median()) else 0.0
    max_exp = float(expenses.max()) if not expenses.empty and pd.notna(expenses.max()) else 0.0
    return {
        "average_expense": avg_exp,
        "median_expense": med_exp,
        "largest_expense": max_exp,
        "transaction_count": int(len(frame)),
    }


@app.get("/api/analytics/health-score")
def health_score(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    frame = dataframe_for(db, user)
    return HealthScoreCalculator.calculate_score(frame)


@app.get("/api/budgets", response_model=list[BudgetResponse])
def budgets(db: Session = Depends(get_db), user: User = Depends(current_user), month_year: Optional[str] = None) -> list[Budget]:
    if store.mongo:
        return store.mongo.list_budgets(user["id"], month_year)
    query = db.query(Budget).filter(Budget.user_id == user.id).order_by(Budget.month_year.desc(), Budget.category.asc())
    return query.filter(Budget.month_year == month_year).all() if month_year else query.all()


@app.post("/api/budgets", response_model=BudgetResponse, status_code=201)
def create_or_update_budget(payload: BudgetCreate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> Budget:
    if store.mongo:
        return store.mongo.save_budget(user["id"], payload.category, payload.amount, payload.month_year)
    budget = db.query(Budget).filter_by(category=payload.category, month_year=payload.month_year, user_id=user.id).first()
    if budget:
        budget.amount = payload.amount
    else:
        budget = Budget(user_id=user.id, **payload.model_dump())
        db.add(budget)
    db.commit()
    db.refresh(budget)
    return budget


@app.put("/api/budgets/{budget_id}", response_model=BudgetResponse)
def update_budget(budget_id: int, payload: BudgetCreate, db: Session = Depends(get_db), user: User = Depends(current_user)) -> Budget:
    if store.mongo:
        budget = store.mongo.update_budget(budget_id, user["id"], payload.model_dump())
        if not budget:
            raise HTTPException(status_code=404, detail="Budget not found")
        return budget
    budget = db.query(Budget).filter(Budget.id == budget_id, Budget.user_id == user.id).first()
    if not budget:
        raise HTTPException(status_code=404, detail="Budget not found")
    for field, value in payload.model_dump().items():
        setattr(budget, field, value)
    db.commit()
    db.refresh(budget)
    return budget


@app.get("/api/insights")
def insights(db: Session = Depends(get_db), user: User = Depends(current_user)) -> list[dict[str, Any]]:
    return InsightEngine.generate_insights(dataframe_for(db, user))


@app.post("/api/import/csv")
async def import_csv(file: UploadFile = File(...), db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict[str, Any]:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Please upload a CSV file")
    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="CSV files must be 4 MB or smaller")
    try:
        frame = pd.read_csv(io.BytesIO(content), nrows=MAX_UPLOAD_ROWS + 1)
        if len(frame) > MAX_UPLOAD_ROWS:
            raise HTTPException(status_code=413, detail="CSV files must contain 100,000 rows or fewer")
    except HTTPException:
        raise
    except (pd.errors.ParserError, UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Could not read CSV: {exc}") from exc
    valid, report = DataValidator.validate_csv(frame)
    if not valid:
        raise HTTPException(status_code=422, detail=report)
    return load_dataframe(db, frame, user)


@app.get("/api/export/csv")
def export_csv(db: Session = Depends(get_db), user: User = Depends(current_user)) -> StreamingResponse:
    frame = dataframe_for(db, user)
    for column in ("description", "merchant", "notes", "category", "payment_method"):
        if column in frame.columns:
            frame[column] = frame[column].map(
                lambda value: "'" + str(value) if str(value).startswith(("=", "+", "-", "@")) else value
            )
    stream = io.StringIO()
    frame.to_csv(stream, index=False)
    stream.seek(0)
    return StreamingResponse(iter([stream.getvalue()]), media_type="text/csv", headers={"Content-Disposition": "attachment; filename=finsight-transactions.csv"})


# Render runs the API and frontend from one web service. The Vite build is
# produced during deployment; mounting it last keeps all /api routes above it.
FRONTEND_DIST = Path(APP_DIR) / "frontend" / "dist"
if (FRONTEND_DIST / "index.html").is_file():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
