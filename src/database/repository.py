from sqlalchemy.orm import Session
from typing import List
import pandas as pd
from .models import Transaction, Budget

class Repository:
    def __init__(self, db: Session):
        self.db = db

    def add_transaction(self, transaction: Transaction) -> Transaction:
        self.db.add(transaction)
        self.db.commit()
        self.db.refresh(transaction)
        return transaction

    def bulk_add_transactions(self, transactions: List[Transaction]):
        self.db.add_all(transactions)
        self.db.commit()

    @staticmethod
    def _require_user_id(user_id: int | None) -> int:
        if user_id is None:
            raise ValueError("A user ID is required for financial data operations")
        return user_id

    def get_all_transactions_df(self, user_id: int) -> pd.DataFrame:
        user_id = self._require_user_id(user_id)
        query = self.db.query(Transaction).filter(Transaction.user_id == user_id)
        return pd.read_sql(query.statement, self.db.bind)

    def clear_all_transactions(self, user_id: int) -> int:
        user_id = self._require_user_id(user_id)
        deleted = (
            self.db.query(Transaction)
            .filter(Transaction.user_id == user_id)
            .delete(synchronize_session=False)
        )
        self.db.commit()
        return deleted

    def get_budgets_df(self, user_id: int) -> pd.DataFrame:
        user_id = self._require_user_id(user_id)
        query = self.db.query(Budget).filter(Budget.user_id == user_id)
        return pd.read_sql(query.statement, self.db.bind)

    def save_budget(self, user_id: int, budget: Budget) -> Budget:
        user_id = self._require_user_id(user_id)
        existing = self.db.query(Budget).filter_by(
            user_id=user_id,
            category=budget.category,
            month_year=budget.month_year,
        ).first()
        if existing:
            existing.amount = budget.amount
            saved = existing
        else:
            saved = Budget(
                user_id=user_id,
                category=budget.category,
                amount=budget.amount,
                month_year=budget.month_year,
            )
            self.db.add(saved)
        self.db.commit()
        self.db.refresh(saved)
        return saved
