from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, inspect, text


PROJECT_ROOT = Path(__file__).resolve().parents[1]


def run_migrations(database_url: str) -> None:
    config = Config(str(PROJECT_ROOT / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    command.upgrade(config, "head")


def test_baseline_migration_creates_current_schema(tmp_path):
    database_url = f"sqlite:///{(tmp_path / 'fresh.db').as_posix()}"
    run_migrations(database_url)

    engine = create_engine(database_url)
    inspector = inspect(engine)
    assert {
        "users",
        "transactions",
        "budgets",
        "savings_goals",
        "alerts",
        "subscriptions",
        "payments",
        "import_batches",
        "plans",
        "alembic_version",
    }.issubset(set(inspector.get_table_names()))
    assert "user_id" in {column["name"] for column in inspector.get_columns("transactions")}
    assert "user_id" in {column["name"] for column in inspector.get_columns("budgets")}
    assert "tier" in {column["name"] for column in inspector.get_columns("users")}
    assert {"billing_verified", "verified_at"}.issubset(
        {column["name"] for column in inspector.get_columns("subscriptions")}
    )
    plan_columns = {column["name"] for column in inspector.get_columns("plans")}
    assert {"monthly_price_paise", "annual_price_paise", "entitlements", "purchasable"}.issubset(plan_columns)
    engine.dispose()


def test_baseline_migration_adopts_legacy_tables_without_deleting_rows(tmp_path):
    database_url = f"sqlite:///{(tmp_path / 'legacy.db').as_posix()}"
    engine = create_engine(database_url)
    with engine.begin() as db:
        db.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR NOT NULL, name VARCHAR NOT NULL, password_hash VARCHAR NOT NULL)"))
        db.execute(text("CREATE TABLE transactions (id VARCHAR PRIMARY KEY, date DATE, description VARCHAR, amount NUMERIC(12, 2), type VARCHAR, category VARCHAR, payment_method VARCHAR, merchant VARCHAR, notes TEXT)"))
        db.execute(text("CREATE TABLE budgets (id INTEGER PRIMARY KEY, category VARCHAR, amount NUMERIC(12, 2), month_year VARCHAR)"))
        db.execute(text("INSERT INTO users VALUES (1, 'legacy@example.com', 'Legacy User', 'hash')"))
        db.execute(text("INSERT INTO transactions VALUES ('legacy-tx', '2024-02-01', 'Legacy transaction', 12.50, 'Expense', 'Other', 'Cash', '', '')"))
        db.execute(text("INSERT INTO budgets VALUES (1, 'Legacy', 30, '2024-02')"))
    engine.dispose()

    run_migrations(database_url)

    engine = create_engine(database_url)
    with engine.connect() as db:
        assert db.execute(text("SELECT email FROM users WHERE id = 1")).scalar_one() == "legacy@example.com"
        assert db.execute(text("SELECT description FROM transactions WHERE id = 'legacy-tx'")).scalar_one() == "Legacy transaction"
        assert db.execute(text("SELECT category FROM budgets WHERE id = 1")).scalar_one() == "Legacy"
        assert db.execute(text("SELECT user_id FROM transactions WHERE id = 'legacy-tx'")).scalar_one() is None
    engine.dispose()
