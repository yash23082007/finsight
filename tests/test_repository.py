from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from src.database.connection import Base
from src.database.models import Budget, Transaction, User
from src.database.repository import Repository


def test_repository_financial_helpers_are_scoped_to_the_requested_user(tmp_path):
    engine = create_engine(f"sqlite:///{(tmp_path / 'repository.db').as_posix()}")
    Base.metadata.create_all(bind=engine)
    session_factory = sessionmaker(bind=engine)
    db = session_factory()
    try:
        first_user = User(email="first@example.com", name="First", password_hash="hash")
        second_user = User(email="second@example.com", name="Second", password_hash="hash")
        db.add_all([first_user, second_user])
        db.flush()
        first_id, second_id = first_user.id, second_user.id
        db.add_all([
            Transaction(
                id="first-tx", user_id=first_id, date=date(2026, 1, 1),
                description="First", amount=Decimal("10.00"), type="Expense", category="Food",
            ),
            Transaction(
                id="second-tx", user_id=second_id, date=date(2026, 1, 1),
                description="Second", amount=Decimal("20.00"), type="Expense", category="Food",
            ),
            Transaction(
                id="unowned-tx", user_id=None, date=date(2026, 1, 1),
                description="Legacy", amount=Decimal("30.00"), type="Expense", category="Food",
            ),
        ])
        db.add_all([
            Budget(user_id=first_id, category="Food", amount=Decimal("100.00"), month_year="2026-01"),
            Budget(user_id=second_id, category="Food", amount=Decimal("200.00"), month_year="2026-01"),
        ])
        db.commit()

        repository = Repository(db)
        assert set(repository.get_all_transactions_df(second_id)["id"]) == {"second-tx"}
        assert set(repository.get_budgets_df(second_id)["user_id"]) == {second_id}

        updated = repository.save_budget(
            first_id,
            Budget(category="Food", amount=Decimal("125.00"), month_year="2026-01"),
        )
        assert updated.user_id == first_id
        assert updated.amount == Decimal("125.00")
        assert db.query(Budget).filter_by(user_id=second_id).one().amount == Decimal("200.00")

        assert repository.clear_all_transactions(first_id) == 1
        assert {row.id for row in db.query(Transaction).all()} == {"second-tx", "unowned-tx"}
        with pytest.raises(ValueError, match="user ID is required"):
            repository.clear_all_transactions(None)
    finally:
        db.close()
        engine.dispose()
