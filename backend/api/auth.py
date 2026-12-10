from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db, store
from backend.core.security import auth_secret, make_token, password_hash, password_matches, set_auth_cookie
from backend.schemas.auth import AuthPayload, AuthResponse, UserResponse
from src.database.models import User

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", response_model=AuthResponse, status_code=201)
def signup(payload: AuthPayload, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    auth_secret()
    email = payload.email.strip().lower()
    if store.mongo:
        if store.mongo.find_user_by_email(email):
            raise HTTPException(status_code=409, detail="An account with this email already exists")
        user = store.mongo.create_user(email, payload.name or email.split("@")[0].title(), password_hash(payload.password))
        token = make_token(user)
        set_auth_cookie(response, token)
        return AuthResponse(user=UserResponse(**{key: user.get(key) for key in ("id", "email", "name")}))
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists")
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
    return AuthResponse(user=UserResponse.model_validate(user, from_attributes=True))


@router.post("/login", response_model=AuthResponse)
def login(payload: AuthPayload, response: Response, db: Session = Depends(get_db)) -> AuthResponse:
    email = payload.email.strip().lower()
    if store.mongo:
        user = store.mongo.find_user_by_email(email)
        if not user or not password_matches(payload.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid email or password")
        token = make_token(user)
        set_auth_cookie(response, token)
        return AuthResponse(user=UserResponse(**{key: user.get(key) for key in ("id", "email", "name")}))
    user = db.query(User).filter(User.email == email).first()
    if not user or not password_matches(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    token = make_token(user)
    set_auth_cookie(response, token)
    return AuthResponse(user=UserResponse.model_validate(user, from_attributes=True))


@router.post("/logout", status_code=204)
def logout(response: Response) -> None:
    response.delete_cookie("finsight_token")


@router.get("/me", response_model=UserResponse)
def me(user: User = Depends(current_user)) -> UserResponse:
    if isinstance(user, dict):
        return UserResponse(**{key: user.get(key) for key in ("id", "email", "name")})
    return UserResponse.model_validate(user, from_attributes=True)
