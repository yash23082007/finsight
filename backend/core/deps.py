from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from typing import Any, Generator, Optional

from fastapi import Cookie, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from backend.core.security import auth_secret
from src.database.connection import SessionLocal
from src.database.models import User
from src.database.store import Store

store = Store()


def get_db() -> Generator[Session | None, None, None]:
    if store.using_mongo():
        yield None
        return
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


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
        if user is not None:
            valid_after = (
                user.get("sessions_valid_after")
                if isinstance(user, dict)
                else getattr(user, "sessions_valid_after", None)
            )
            if valid_after and int(claims.get("iat") or 0) <= int(valid_after):
                user = None
    except (ValueError, TypeError, KeyError, json.JSONDecodeError):
        user = None
    if not user:
        raise HTTPException(status_code=401, detail="Invalid session")
    return user
