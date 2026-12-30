"""Bounded transaction browsing and all-or-nothing category corrections."""

from __future__ import annotations

import base64
from datetime import date
from decimal import Decimal
import hmac
import json
from bson.decimal128 import Decimal128
import re
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pymongo.errors import PyMongoError
from sqlalchemy import func, or_, select, tuple_, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db, store
from backend.core.security import auth_secret
from src.database.models import Transaction, User

router = APIRouter(prefix="/api/ledger", tags=["transactions"])
SEARCH_FIELDS = ("description", "merchant", "category", "notes")


class LedgerSearch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    cursor: str | None = Field(default=None, min_length=1, max_length=4096)
    limit: int = Field(default=25, ge=1, le=100, strict=True)
    search: str = Field(default="", max_length=200)
    type: Literal["Income", "Expense", "Refund", "Transfer"] | None = None
    category: str | None = Field(default=None, min_length=1, max_length=80)
    start_date: date | None = None
    end_date: date | None = None
    include_categories: bool = True
    sort_by: Literal["date", "description", "category", "payment_method", "amount"] = "date"
    direction: Literal["asc", "desc"] = "desc"

    @model_validator(mode="after")
    def validate_filters(self):
        if self.start_date and self.end_date and self.start_date > self.end_date:
            raise ValueError("Start date must be on or before end date")
        self.search = self.search.strip()
        if "\0" in self.search or "\0" in (self.category or ""):
            raise ValueError("Invalid search text")
        return self


class LedgerItem(BaseModel):
    """Read only the columns used by the manager, preserving amounts as decimals."""

    model_config = ConfigDict(from_attributes=True)
    id: str
    date: date
    description: str
    amount: Decimal
    type: str
    category: str | None = None
    payment_method: str | None = None
    merchant: str | None = None
    notes: str | None = None
    categorization_confidence: float | None = None
    source_document: str | None = None
    import_batch_id: str | None = None


class LedgerPage(BaseModel):
    items: list[LedgerItem]
    next_cursor: str | None
    categories: list[str] | None


class CategoryChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[Annotated[str, StringConstraints(min_length=1, max_length=512)]] = Field(min_length=1, max_length=100)
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]

    @model_validator(mode="after")
    def validate_selection(self):
        if len(set(self.ids)) != len(self.ids):
            raise ValueError("Select each transaction only once")
        if "\0" in self.category or any("\0" in item for item in self.ids):
            raise ValueError("Invalid category or transaction ID")
        return self


def _signature(user_id: int, query: LedgerSearch, position: str) -> str:
    filters = query.model_dump_json(exclude={"cursor", "limit", "include_categories"})
    message = f"ledger-v2:{user_id}:{filters}:{position}".encode()
    return hmac.digest(auth_secret(), message, "sha256").hex()


def _encode_cursor(user_id: int, query: LedgerSearch, last: LedgerItem) -> str:
    value = getattr(last, query.sort_by)
    key = "" if value is None else str(value)
    position = base64.urlsafe_b64encode(json.dumps([key, last.id], ensure_ascii=False).encode()).decode()
    return f"{position}.{_signature(user_id, query, position)}"


def _decode_cursor(user_id: int, query: LedgerSearch) -> tuple[date | Decimal | str, str] | None:
    if query.cursor is None:
        return None
    position, _, signature = query.cursor.partition(".")
    if not signature.isascii() or not hmac.compare_digest(signature, _signature(user_id, query, position)):
        raise HTTPException(status_code=422, detail="Invalid cursor for this account or filter")
    key, tx_id = json.loads(base64.urlsafe_b64decode(position))
    if query.sort_by == "date":
        key = date.fromisoformat(key)
    elif query.sort_by == "amount":
        key = Decimal(key)
    return key, tx_id


def _sql_page(db: Session, user_id: int, query: LedgerSearch, after: tuple[date | Decimal | str, str] | None):
    owner = Transaction.user_id == user_id
    columns = [getattr(Transaction, name) for name in LedgerItem.model_fields]
    stmt = select(*columns).where(owner)
    if query.type:
        stmt = stmt.where(Transaction.type == query.type)
    if query.category:
        stmt = stmt.where(Transaction.category == query.category)
    if query.start_date:
        stmt = stmt.where(Transaction.date >= query.start_date)
    if query.end_date:
        stmt = stmt.where(Transaction.date <= query.end_date)
    if query.search:
        stmt = stmt.where(or_(*(
            getattr(Transaction, field).icontains(query.search, autoescape=True) for field in SEARCH_FIELDS
        )))
    sort_column = getattr(Transaction, query.sort_by)
    if query.sort_by in ("category", "payment_method"):
        sort_column = func.coalesce(sort_column, "")
    asc = query.direction == "asc"
    if after:
        position = tuple_(sort_column, Transaction.id)
        stmt = stmt.where(position > after if asc else position < after)
    order = [col.asc() if asc else col.desc() for col in (sort_column, Transaction.id)]
    stmt = stmt.order_by(*order).limit(query.limit + 1)
    rows = db.execute(stmt).mappings().all()
    categories = None
    if query.include_categories:
        categories = db.scalars(select(Transaction.category).where(owner).distinct()).all()
    return rows, categories


def _mongo_page(mongo, user_id: int, query: LedgerSearch, after: tuple[date | Decimal | str, str] | None):
    criteria = {"user_id": user_id}
    if query.type:
        criteria["type"] = query.type
    if query.category:
        criteria["category"] = query.category
    if query.start_date:
        criteria["date"] = {"$gte": query.start_date.isoformat()}
    if query.end_date:
        criteria.setdefault("date", {})["$lte"] = query.end_date.isoformat()
    if query.search:
        literal = re.escape(query.search)
        criteria["$or"] = [{field: {"$regex": literal, "$options": "i"}} for field in SEARCH_FIELDS]
    field = query.sort_by
    direction = 1 if query.direction == "asc" else -1
    op = "$gt" if direction == 1 else "$lt"
    pipeline = [{"$match": criteria}]
    if field in ("category", "payment_method"):
        pipeline.append({"$set": {field: {"$ifNull": ["$" + field, ""]}}})
    if after:
        key, tx_id = after
        if isinstance(key, date):
            key = key.isoformat()
        elif isinstance(key, Decimal):
            key = Decimal128(key)
        pipeline.append({"$match": {"$or": [
            {field: {op: key}},
            {field: key, "id": {op: tx_id}},
        ]}})
    projection = {"_id": 0, **dict.fromkeys(LedgerItem.model_fields, 1)}
    cursor = mongo.transactions.aggregate([
        *pipeline, {"$sort": {field: direction, "id": direction}},
        {"$limit": query.limit + 1}, {"$project": projection},
    ])
    rows = [mongo._decode_money(document) for document in cursor]
    categories = mongo.transactions.distinct("category", {"user_id": user_id}) if query.include_categories else None
    return rows, categories


@router.post("/search")
def search_ledger(
    query: LedgerSearch,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> LedgerPage:
    """Keep free-text search and cursor data out of access-log URLs."""
    user_id = user["id"] if isinstance(user, dict) else user.id
    after = _decode_cursor(user_id, query)
    if store.mongo:
        rows, categories = _mongo_page(store.mongo, user_id, query, after)
    else:
        rows, categories = _sql_page(db, user_id, query, after)
    items = [LedgerItem.model_validate(row) for row in rows[:query.limit]]
    return LedgerPage(
        items=items,
        next_cursor=_encode_cursor(user_id, query, items[-1]) if len(rows) > query.limit else None,
        categories=sorted(filter(None, categories), key=str.casefold) if categories is not None else None,
    )


def _check_count(matched: int, requested: int) -> None:
    if matched != requested:
        raise HTTPException(status_code=404, detail="Selection unavailable. Refresh and select transactions again.")


@router.patch("/category")
def change_category(
    payload: CategoryChange,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, int]:
    """Commit only when every selected transaction is present in this ledger."""
    user_id = user["id"] if isinstance(user, dict) else user.id
    values = {"category": payload.category, "categorization_confidence": 1.0}
    count = len(payload.ids)
    try:
        if store.mongo:
            mongo = store.mongo
            criteria = {"user_id": user_id, "id": {"$in": payload.ids}}
            with mongo.client.start_session() as session, session.start_transaction():
                # Legacy collections may contain repeated external IDs.
                ids = mongo.transactions.find(criteria, {"id": 1, "_id": 0}, session=session)
                _check_count(len({row["id"] for row in ids}), count)
                result = mongo.transactions.update_many(criteria, {"$set": values}, session=session)
                _check_count(result.matched_count, count)
        else:
            stmt = update(Transaction).where(
                Transaction.user_id == user_id, Transaction.id.in_(payload.ids)
            ).values(**values).execution_options(synchronize_session=False)
            _check_count(db.execute(stmt).rowcount, count)
            db.commit()
    except HTTPException:
        if db is not None:
            db.rollback()
        raise
    except (SQLAlchemyError, PyMongoError):
        if db is not None:
            db.rollback()
        raise HTTPException(status_code=503, detail="Unable to confirm the category change. Refresh before retrying.") from None
    return {"updated": count}
