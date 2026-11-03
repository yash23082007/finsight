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
            for table, column in (("transactions", "user_id"), ("budgets", "user_id")):
                columns = {row[1] for row in connection.exec_driver_sql(f"PRAGMA table_info({table})")}
                if column not in columns:
                    connection.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {column} INTEGER")
            connection.exec_driver_sql("DELETE FROM transactions WHERE user_id IS NULL")
            connection.exec_driver_sql("DELETE FROM budgets WHERE user_id IS NULL")
