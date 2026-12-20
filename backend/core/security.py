from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any
from fastapi import HTTPException, Response

from backend.core.config import COOKIE_SECURE, COOKIE_SAMESITE


def auth_secret() -> bytes:
    value = (os.getenv("AUTH_SECRET") or "").strip()
    if not value or len(value) < 32:
        raise HTTPException(status_code=503, detail="AUTH_SECRET must be at least 32 characters")
    return value.encode()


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


def make_token(user: Any) -> str:
    user_id = user["id"] if isinstance(user, dict) else user.id
    now = int(time.time())
    valid_after = (
        user.get("sessions_valid_after")
        if isinstance(user, dict)
        else getattr(user, "sessions_valid_after", None)
    )
    iat = now if not valid_after else max(now, int(valid_after) + 1)
    payload = base64.urlsafe_b64encode(
        json.dumps({"id": user_id, "iat": iat, "exp": iat + 30 * 24 * 3600}).encode()
    ).decode().rstrip("=")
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
