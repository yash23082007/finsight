import pytest
import pandas as pd
from sqlalchemy import create_engine, text
from decimal import Decimal
from src.database import connection
from src.database.models import Base
from src.database.store import MongoStore
from src.data.cleaner import DataCleaner
from src.data.validator import DataValidator
from src.analytics.health_score import HealthScoreCalculator
from src.analytics.insights import InsightEngine
from src.analytics.recurring import RecurringPaymentDetector

def test_data_validator():
    df_valid = pd.DataFrame({
        'date': ['2023-01-01'],
        'description': ['Test'],
        'amount': [100],
        'type': ['Expense']
    })
    is_valid, _ = DataValidator.validate_csv(df_valid)
    assert is_valid == True

    df_invalid = pd.DataFrame({
        'description': ['Test'],
        'amount': [100]
    })
    is_valid, report = DataValidator.validate_csv(df_invalid)
    assert is_valid == False
    assert 'date' in report['missing_columns']

def test_data_cleaner():
    df_raw = pd.DataFrame({
        'date': ['2023-01-01', 'invalid', '2023-01-01'],
        'description': ['Test', 'Test 2', 'Test'],
        'amount': ['$100', '200', '₹1,250.50'],
        'type': ['Expense', 'Income', 'Expense']
    })
    
    df_clean, report = DataCleaner.clean_data(df_raw)
    
    # Invalid rows are removed, while identical-looking transactions survive
    # because two real purchases can share date, description, and amount.
    assert len(df_clean) == 2
    assert df_clean.iloc[0]['amount'] == 100.0
    assert df_clean.iloc[1]['amount'] == 1250.5
    assert 'transaction_id' in df_clean.columns


def test_cleaner_reports_invalid_rows_once_with_field_errors():
    df = pd.DataFrame({
        "date": ["2026-11-01", "not-a-date", "2026-11-03", "2026-11-04"],
        "description": ["Valid", "Bad date and amount", "Invalid type", ""],
        "amount": ["12.34", "not-money", "4.00", "5.00"],
        "type": ["Expense", "Expense", "Unknown", "Expense"],
    })

    cleaned, report = DataCleaner.clean_data(df)

    assert len(cleaned) == 1
    assert report["invalid_rows_removed"] == 3
    assert report["row_errors"] == [
        {"row": 2, "errors": ["Date is missing or invalid", "Amount is missing, invalid, or non-finite"]},
        {"row": 3, "errors": ["Transaction type must be income or expense"]},
        {"row": 4, "errors": ["Description is missing"]},
    ]


def test_cleaner_preserves_iso_and_day_first_dates():
    df = pd.DataFrame({
        'date': ['2026-11-01', '01/11/2026'],
        'description': ['ISO date', 'Bank date'],
        'amount': [10, 20],
        'type': ['Expense', 'Expense'],
    })

    cleaned, _ = DataCleaner.clean_data(df)

    assert cleaned['date'].dt.strftime('%Y-%m-%d').tolist() == ['2026-11-01', '2026-11-01']


def test_cleaner_rounds_currency_to_paise_without_binary_float():
    cleaned, _ = DataCleaner.clean_data(pd.DataFrame({
        "date": ["2026-11-01"], "description": ["Rounding"], "amount": ["₹1.005"], "type": ["Expense"],
    }))

    assert cleaned.iloc[0]["amount"] == Decimal("1.01")


def test_mongodb_money_round_trip_preserves_decimal():
    stored = MongoStore._encode_money({"amount": Decimal("0.10")})
    restored = MongoStore._decode_money(stored)

    assert restored["amount"] == Decimal("0.10")

def test_health_score():
    # Perfect score scenario
    df = pd.DataFrame({
        'date': pd.date_range(start='1/1/2023', periods=90, freq='D'),
        'amount': [30] * 90, # 90 days * 30 = 2700 expense
        'type': ['Expense'] * 90
    })
    # Add income
    df.loc[90] = ['2023-02-01', 5000, 'Income']
    df.loc[91] = ['2023-03-01', 5000, 'Income']
    df.loc[92] = ['2023-01-01', 5000, 'Income'] # total 15000 income
    
    # Savings: 15000 - 2700 = 12300 (82% savings rate)
    
    res = HealthScoreCalculator.calculate_score(df)
    assert res['score'] > 80 # Should be a very high score
    assert res['available'] is True


def test_health_score_groups_expenses_by_calendar_month_with_exact_components():
    df = pd.DataFrame({
        "date": pd.to_datetime([
            "2026-01-01", "2026-01-15", "2026-01-31",
            "2026-02-01", "2026-02-15", "2026-02-28",
            "2026-03-01", "2026-03-15", "2026-03-31",
        ]),
        "amount": [1000, 60, 40, 1000, 120, 80, 1000, 180, 120],
        "type": ["Income", "Expense", "Expense"] * 3,
    })

    result = HealthScoreCalculator.calculate_score(df)

    assert result["score"] == 90
    assert result["components"] == {
        "Savings Rate": 100,
        "Expense Control": 100,
        "Consistency": 50,
    }


def test_health_score_marks_insufficient_data_unavailable():
    empty_result = HealthScoreCalculator.calculate_score(pd.DataFrame())
    no_income_result = HealthScoreCalculator.calculate_score(pd.DataFrame({
        'date': pd.to_datetime(['2026-11-01']),
        'amount': [500],
        'type': ['Expense'],
    }))

    assert empty_result['available'] is False
    assert no_income_result['available'] is False


def test_insights_do_not_call_income_only_history_balanced():
    insights = InsightEngine.generate_insights(pd.DataFrame({
        'date': pd.to_datetime(['2026-11-01']),
        'amount': [50000],
        'type': ['Income'],
        'category': ['Salary'],
    }))

    assert len(insights) == 1
    assert 'No expenses are recorded' in insights[0]['description']


def test_recurring_detector_finds_stable_monthly_expenses_only():
    frame = pd.DataFrame({
        "date": pd.to_datetime(["2026-01-01", "2026-01-31", "2026-03-02"]),
        "description": ["Streaming plan"] * 3,
        "merchant": ["StreamCo"] * 3,
        "amount": [Decimal("499.00"), Decimal("499.00"), Decimal("499.00")],
        "type": ["Expense"] * 3,
        "category": ["Entertainment"] * 3,
    })

    candidates = RecurringPaymentDetector.detect(frame)

    assert len(candidates) == 1
    assert candidates[0]["frequency"] == "Monthly"
    assert candidates[0]["average_amount"] == "499.00"
    assert candidates[0]["observed_transactions"] == 3
    assert candidates[0]["next_expected_date"] == "2026-04-01"


def test_recurring_detector_rejects_irregular_payment_intervals():
    frame = pd.DataFrame({
        "date": pd.to_datetime(["2026-01-01", "2026-01-31", "2026-04-01"]),
        "merchant": ["Variable Shop"] * 3,
        "amount": [Decimal("100.00")] * 3,
        "type": ["Expense"] * 3,
    })

    assert RecurringPaymentDetector.detect(frame) == []


def test_recurring_detector_rejects_unstable_amounts():
    frame = pd.DataFrame({
        "date": pd.to_datetime(["2026-01-01", "2026-01-31", "2026-03-02"]),
        "merchant": ["Variable Shop"] * 3,
        "amount": [Decimal("100.00"), Decimal("500.00"), Decimal("100.00")],
        "type": ["Expense"] * 3,
    })

    assert RecurringPaymentDetector.detect(frame) == []


def test_database_initialization_preserves_unowned_legacy_rows(monkeypatch, tmp_path):
    test_engine = create_engine(f"sqlite:///{tmp_path / 'legacy.db'}")
    Base.metadata.create_all(bind=test_engine)
    with test_engine.begin() as db:
        db.execute(text("INSERT INTO transactions (id, date, description, amount, type, category, payment_method, merchant, notes, user_id) VALUES ('legacy-tx', '2024-01-01', 'Legacy transaction', 10, 'Expense', 'Other', 'Other', '', '', NULL)"))
        db.execute(text("INSERT INTO budgets (category, amount, month_year, user_id) VALUES ('Legacy', 20, '2024-01', NULL)"))

    monkeypatch.setattr(connection, "engine", test_engine)
    connection.init_db()

    with test_engine.connect() as db:
        assert db.execute(text("SELECT COUNT(*) FROM transactions WHERE id = 'legacy-tx'")).scalar_one() == 1
        assert db.execute(text("SELECT COUNT(*) FROM budgets WHERE category = 'Legacy'")).scalar_one() == 1
    test_engine.dispose()
