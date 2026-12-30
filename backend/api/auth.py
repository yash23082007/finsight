from __future__ import annotations

import base64
import time

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from backend.core.auth_rate_limit import auth_attempt_limiter, request_client_address
from backend.core.deps import current_user, get_db, store
from backend.core.security import auth_secret, make_token, password_hash, password_matches, set_auth_cookie
from backend.schemas.auth import AccountDeletePayload, AuthPayload, LoginPayload, AuthResponse, PasswordChangeRequest, UserResponse
from src.database.models import (
    Alert,
    Budget,
    ImportBatch,
    Payment,
    SavingsGoal,
    Subscription,
    Transaction,
    User,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])
_DUMMY_PASSWORD_HASH = (
    f"{base64.urlsafe_b64encode(bytes(16)).decode()}$"
    f"{base64.urlsafe_b64encode(bytes(32)).decode()}"
)
_SIGNUP_CONFLICT_MESSAGE = (
    "Could not complete signup. Sign in if you have an account, or try another email."
)


@router.post("/signup", response_model=AuthResponse, status_code=201)
def signup(
    payload: AuthPayload,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
) -> AuthResponse:
    auth_secret()
    client_address = request_client_address(request)
    auth_attempt_limiter.check(client_address, "signup")
    email = payload.email.strip().lower()
    if store.mongo:
        if store.mongo.find_user_by_email(email):
            password_hash(payload.password)
            auth_attempt_limiter.record_failure(client_address, "signup")
            raise HTTPException(status_code=409, detail=_SIGNUP_CONFLICT_MESSAGE)
        user = store.mongo.create_user(email, payload.name or email.split("@")[0].title(), password_hash(payload.password))
        token = make_token(user)
        set_auth_cookie(response, token)
        auth_attempt_limiter.clear(client_address, "signup")
        return AuthResponse(user=UserResponse(**{key: user.get(key) for key in ("id", "email", "name")}))
    if db.query(User).filter(User.email == email).first():
        password_hash(payload.password)
        auth_attempt_limiter.record_failure(client_address, "signup")
        raise HTTPException(status_code=409, detail=_SIGNUP_CONFLICT_MESSAGE)
    user = User(
        email=email,
        name=payload.name or email.split("@")[0].title(),
        password_hash=password_hash(payload.password),
        tier="free",
        role="user",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = make_token(user)
    set_auth_cookie(response, token)
    auth_attempt_limiter.clear(client_address, "signup")
    return AuthResponse(user=UserResponse.model_validate(user, from_attributes=True))


@router.post("/login", response_model=AuthResponse)
def login(
    payload: LoginPayload,
    response: Response,
    request: Request,
    db: Session = Depends(get_db),
) -> AuthResponse:
    client_address = request_client_address(request)
    auth_attempt_limiter.check(client_address, "login")
    email = payload.email.strip().lower()
    if store.mongo:
        user = store.mongo.find_user_by_email(email)
        stored_hash = user["password_hash"] if user else _DUMMY_PASSWORD_HASH
        password_ok = password_matches(payload.password, stored_hash)
        if not user or not password_ok:
            auth_attempt_limiter.record_failure(client_address, "login")
            raise HTTPException(status_code=401, detail="Invalid email or password")
        token = make_token(user)
        set_auth_cookie(response, token)
        auth_attempt_limiter.clear(client_address, "login")
        return AuthResponse(user=UserResponse(**{key: user.get(key) for key in ("id", "email", "name")}))
    user = db.query(User).filter(User.email == email).first()
    stored_hash = user.password_hash if user else _DUMMY_PASSWORD_HASH
    password_ok = password_matches(payload.password, stored_hash)
    if not user or not password_ok:
        auth_attempt_limiter.record_failure(client_address, "login")
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = make_token(user)
    set_auth_cookie(response, token)
    auth_attempt_limiter.clear(client_address, "login")
    return AuthResponse(user=UserResponse.model_validate(user, from_attributes=True))


@router.post("/logout", status_code=204)
def logout(
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> None:
    user_id = user["id"] if isinstance(user, dict) else user.id
    if store.mongo:
        store.mongo.revoke_sessions(user_id)
    elif db is not None:
        record = db.get(User, user_id)
        if record is not None:
            record.sessions_valid_after = int(time.time())
            db.commit()
    response.delete_cookie("finsight_token")


@router.delete("/me", status_code=204)
def delete_account(
    payload: AccountDeletePayload,
    response: Response,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> None:
    stored_hash = user.get("password_hash") if isinstance(user, dict) else user.password_hash
    if not password_matches(payload.password, stored_hash):
        raise HTTPException(status_code=403, detail="Password is incorrect")
    user_id = user["id"] if isinstance(user, dict) else user.id
    if store.mongo:
        store.mongo.delete_user(user_id)
    elif db is not None:
        for model in (ImportBatch, Payment, Subscription, Alert, SavingsGoal, Budget, Transaction):
            db.query(model).filter(model.user_id == user_id).delete(synchronize_session=False)
        db.delete(user)
        db.commit()
    response.delete_cookie("finsight_token")


@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(current_user)) -> UserResponse:
    if isinstance(user, dict):
        return UserResponse(**{key: user.get(key) for key in ("id", "email", "name")})
    return UserResponse.model_validate(user, from_attributes=True)


@router.post("/change-password")
def change_password(
    payload: PasswordChangeRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Change the account password and revoke every existing session."""
    if payload.new_password != payload.new_password.strip():
        raise HTTPException(status_code=422, detail="Password must not have leading or trailing spaces")
    if not any(char.isupper() for char in payload.new_password) or not any(char.islower() for char in payload.new_password) or not any(char.isdigit() for char in payload.new_password):
        raise HTTPException(status_code=422, detail="Password must contain an uppercase letter, a lowercase letter, and a number")

    user_id = user["id"] if isinstance(user, dict) else user.id
    stored_hash = user.get("password_hash") if isinstance(user, dict) else user.password_hash
    if not password_matches(payload.current_password, stored_hash):
        raise HTTPException(status_code=401, detail="Current password is incorrect")

    new_hash = password_hash(payload.new_password)
    if store.mongo:
        if not store.mongo.update_user_password(int(user_id), new_hash):
            raise HTTPException(status_code=404, detail="User not found")
        store.mongo.revoke_sessions(int(user_id))
    elif db is not None:
        record = db.get(User, int(user_id))
        if record is None:
            raise HTTPException(status_code=404, detail="User not found")
        record.password_hash = new_hash
        record.sessions_valid_after = int(time.time())
        db.commit()
    return {"message": "Password updated. Please sign in again."}
