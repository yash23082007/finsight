import os
from dotenv import load_dotenv, find_dotenv
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
env_file = os.path.join(BASE_DIR, ".env")
if os.path.isfile(env_file):
    load_dotenv(env_file)
load_dotenv(find_dotenv(usecwd=True))

configured_database_url = os.getenv("DATABASE_URL")
if os.getenv("VERCEL") and (
    not configured_database_url or configured_database_url.startswith("sqlite:///data/")
):
    DATABASE_URL = "sqlite:////tmp/finsight.db"
elif configured_database_url:
    DATABASE_URL = configured_database_url
else:
    db_dir = os.path.join(BASE_DIR, "data", "processed")
    os.makedirs(db_dir, exist_ok=True)
    db_file = os.path.join(db_dir, "finsight.db").replace(os.sep, "/")
    DATABASE_URL = f"sqlite:///{db_file}"

if DATABASE_URL.startswith("postgresql://"):
    DATABASE_URL = DATABASE_URL.replace("postgresql://", "postgresql+psycopg://", 1)

if DATABASE_URL.startswith("sqlite:///data/"):
    try:
        os.makedirs(os.path.join(BASE_DIR, "data", "processed"), exist_ok=True)
    except OSError:
        pass

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite:") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

def init_db():
    Base.metadata.create_all(bind=engine)
    if engine.dialect.name == "sqlite":
        with engine.begin() as connection:
            # Upgrade users table columns
            user_cols = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(users)")}
            if "tier" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN tier VARCHAR DEFAULT 'free'")
            if "role" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN role VARCHAR DEFAULT 'user'")
            if "created_at" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN created_at DATETIME")
            if "sessions_valid_after" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN sessions_valid_after INTEGER")
            if "alert_prefs" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN alert_prefs JSON")
            if "recurring_marks" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN recurring_marks JSON")
            if "anomaly_dismissals" not in user_cols:
                connection.exec_driver_sql("ALTER TABLE users ADD COLUMN anomaly_dismissals JSON")

            # Upgrade transactions table columns
            tx_cols = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(transactions)")}
            if "user_id" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN user_id INTEGER")
            if "normalized_description" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN normalized_description VARCHAR")
            if "subcategory" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN subcategory VARCHAR")
            if "vpa" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN vpa VARCHAR")
            if "source_document" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN source_document VARCHAR")
            if "import_batch_id" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN import_batch_id VARCHAR")
            if "categorization_confidence" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN categorization_confidence NUMERIC(4,2)")
            if "created_at" not in tx_cols:
                connection.exec_driver_sql("ALTER TABLE transactions ADD COLUMN created_at DATETIME")

            # Upgrade budgets table columns
            budget_cols = {row[1] for row in connection.exec_driver_sql("PRAGMA table_info(budgets)")}
            if "user_id" not in budget_cols:
                connection.exec_driver_sql("ALTER TABLE budgets ADD COLUMN user_id INTEGER")
            if "created_at" not in budget_cols:
                connection.exec_driver_sql("ALTER TABLE budgets ADD COLUMN created_at DATETIME")

            # Upgrade billing columns without changing existing subscription state.
            if "subscriptions" in {
                row[0] for row in connection.exec_driver_sql("SELECT name FROM sqlite_master WHERE type='table'")
            }:
                subscription_cols = {
                    row[1] for row in connection.exec_driver_sql("PRAGMA table_info(subscriptions)")
                }
                if "billing_verified" not in subscription_cols:
                    connection.exec_driver_sql(
                        "ALTER TABLE subscriptions ADD COLUMN billing_verified BOOLEAN NOT NULL DEFAULT 0"
                    )
                if "verified_at" not in subscription_cols:
                    connection.exec_driver_sql("ALTER TABLE subscriptions ADD COLUMN verified_at DATETIME")
