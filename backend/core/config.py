from __future__ import annotations

import os
from pathlib import Path
from dotenv import find_dotenv, load_dotenv

APP_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
env_file = os.path.join(APP_DIR, ".env")
if os.path.isfile(env_file):
    load_dotenv(env_file)
load_dotenv(find_dotenv(usecwd=True))

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB for CSV/Excel/PDF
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

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///data/processed/finsight.db")
MONGODB_URI = os.getenv("MONGODB_URI")
MONGODB_DATABASE = os.getenv("MONGODB_DATABASE", "finsight")
RAZORPAY_KEY_ID = os.getenv("RAZORPAY_KEY_ID", "")
RAZORPAY_KEY_SECRET = os.getenv("RAZORPAY_KEY_SECRET", "")
RAZORPAY_WEBHOOK_SECRET = os.getenv("RAZORPAY_WEBHOOK_SECRET", "")
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY")
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
