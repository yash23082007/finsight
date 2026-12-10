from backend.api.auth import router as auth_router
from backend.api.transactions import router as transactions_router
from backend.api.budgets import router as budgets_router
from backend.api.analytics import router as analytics_router

__all__ = [
    "auth_router",
    "transactions_router",
    "budgets_router",
    "analytics_router",
]
