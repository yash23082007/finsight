from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from backend.core.deps import current_user, get_db, store
from backend.schemas.budgets import BudgetCreate, BudgetResponse
from src.database.models import Budget, User

router = APIRouter(prefix="/api/budgets", tags=["budgets"])


@router.get("", response_model=list[BudgetResponse])
def get_budgets(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    month_year: Optional[str] = None,
) -> list[Budget]:
    if store.mongo:
        return store.mongo.list_budgets(user["id"], month_year)
    query = db.query(Budget).filter(Budget.user_id == user.id).order_by(Budget.month_year.desc(), Budget.category.asc())
    return query.filter(Budget.month_year == month_year).all() if month_year else query.all()


@router.post("", response_model=BudgetResponse, status_code=201)
def create_or_update_budget(
    payload: BudgetCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Budget:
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


@router.put("/{budget_id}", response_model=BudgetResponse)
def update_budget(
    budget_id: int,
    payload: BudgetCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Budget:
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


@router.delete("/{budget_id}", status_code=204)
def delete_budget(
    budget_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> None:
    if store.mongo:
        if not store.mongo.delete_budget(budget_id, user["id"]):
            raise HTTPException(status_code=404, detail="Budget not found")
        return
    budget = db.query(Budget).filter(Budget.id == budget_id, Budget.user_id == user.id).first()
    if not budget:
        raise HTTPException(status_code=404, detail="Budget not found")
    db.delete(budget)
    db.commit()
