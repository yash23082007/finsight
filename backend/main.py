from __future__ import annotations

import logging
import os
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.api.ai import router as ai_router
from backend.api.analytics import router as analytics_router
from backend.api.auth import router as auth_router
from backend.api.budgets import router as budgets_router
from backend.api.ledger import router as ledger_router
from backend.api.ml_analytics import router as ml_analytics_router
from backend.api.monetization import router as monetization_router
from backend.api.planning import router as planning_router
from backend.api.transactions import load_dataframe, router as transactions_router
from backend.core.config import APP_DIR, CORS_ORIGINS
from backend.core.deps import current_user, get_db, store
from backend.core.security import (
    auth_secret,
    make_token,
    password_hash,
    password_matches,
    set_auth_cookie,
)
from backend.schemas.auth import AuthPayload, AuthResponse, UserResponse
from backend.schemas.budgets import BudgetCreate, BudgetResponse
from backend.schemas.transactions import (
    TransactionBase,
    TransactionCreate,
    TransactionResponse,
    TransactionUpdate,
)
from src.billing.catalog import seed_plan_catalog
from src.database.connection import SessionLocal, init_db

# Re-exports for backwards compatibility with tests and existing imports
__all__ = [
    "app",
    "store",
    "load_dataframe",
    "get_db",
    "current_user",
    "auth_secret",
    "password_hash",
    "password_matches",
    "make_token",
    "set_auth_cookie",
    "TransactionBase",
    "TransactionCreate",
    "TransactionUpdate",
    "TransactionResponse",
    "BudgetCreate",
    "BudgetResponse",
    "AuthPayload",
    "UserResponse",
    "AuthResponse",
]

app = FastAPI(
    title="FinSight API",
    version="3.0.0",
    description="Enterprise-Grade AI Financial Intelligence Platform REST API",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


request_logger = logging.getLogger("finsight.api")


@app.middleware("http")
async def request_logging(request: Request, call_next):
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        request_logger.exception(
            "unhandled_request_error method=%s path=%s",
            request.method,
            request.url.path,
        )
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})
    elapsed_ms = round((time.perf_counter() - started) * 1000, 1)
    if response.status_code >= 500 or request.url.path.startswith("/api/"):
        request_logger.info(
            "request method=%s path=%s status=%s duration_ms=%s",
            request.method,
            request.url.path,
            response.status_code,
            elapsed_ms,
        )
    return response


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    request_logger.exception(
        "unhandled_exception method=%s path=%s",
        request.method,
        request.url.path,
    )
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


def initialize_database() -> None:
    if not store.using_mongo():
        init_db()
    db = None if store.using_mongo() else SessionLocal()
    try:
        seed_plan_catalog(db, store.mongo)
    finally:
        if db is not None:
            db.close()


initialize_database()


@app.get("/api/health")
@app.get("/healthz", include_in_schema=False)
def health() -> dict[str, str]:
    try:
        store.ping()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Database unavailable: {exc}") from exc
    return {"status": "ok", "service": "finsight-api"}


# Include domain routers
app.include_router(auth_router)
app.include_router(transactions_router)
app.include_router(ledger_router)
app.include_router(budgets_router)
app.include_router(analytics_router)
app.include_router(planning_router)
app.include_router(monetization_router)
app.include_router(ml_analytics_router)
app.include_router(ai_router)

# Mount frontend build if available
FRONTEND_DIST = Path(APP_DIR) / "frontend" / "dist"
if (FRONTEND_DIST / "index.html").is_file():
    app.mount("/", StaticFiles(directory=FRONTEND_DIST, html=True), name="frontend")
