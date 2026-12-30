from __future__ import annotations

from typing import Optional
from pydantic import BaseModel, Field


class AuthPayload(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=8, max_length=128)
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)


class LoginPayload(BaseModel):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=1, max_length=128)


class AccountDeletePayload(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class UserResponse(BaseModel):
    id: int
    email: str
    name: str
    tier: str = "free"
    role: str = "user"


class AuthResponse(BaseModel):
    user: UserResponse


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=8, max_length=256)
    new_password: str = Field(min_length=10, max_length=256)
