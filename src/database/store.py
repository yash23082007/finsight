from __future__ import annotations

import os
import re
import time
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

import pandas as pd
from bson.decimal128 import Decimal128
from sqlalchemy import text

from .connection import SessionLocal, engine, init_db
from .models import Budget, Transaction, User
from src.utils.logging_config import logger


class MongoStore:
    def __init__(self, uri: str, database_name: str):
        from pymongo import MongoClient

        self.client = MongoClient(uri, appname="finsight", connect=False, serverSelectionTimeoutMS=2000)
        self.database = self.client[database_name]
        self.users = self.database.users
        self.transactions = self.database.transactions
        self.budgets = self.database.budgets
        self.goals = self.database.savings_goals
        self.alerts = self.database.alerts
        self.plans = self.database.plans
        self.import_batches = self.database.import_batches
        self.auth_attempts = self.database.auth_attempts
        self.deleted_transactions = self.database.deleted_transactions
        self._indexes_ready = False

    @staticmethod
    def _encode_money(document: dict[str, Any]) -> dict[str, Any]:
        stored = dict(document)
        for field in ("amount", "target_amount", "current_amount"):
            amount = stored.get(field)
            if isinstance(amount, Decimal):
                stored[field] = Decimal128(amount)
        return stored

    @staticmethod
    def _decode_money(document: dict[str, Any] | None) -> dict[str, Any] | None:
        if document is None:
            return None
        result = {key: value for key, value in document.items() if key != "_id"}
        for field in ("amount", "target_amount", "current_amount"):
            amount = result.get(field)
            if isinstance(amount, Decimal128):
                result[field] = amount.to_decimal()
            elif amount is not None:
                result[field] = Decimal(str(amount))
        return result

    def ping(self) -> None:
        self.client.admin.command("ping")
        if not self._indexes_ready:
            self.users.create_index("email", unique=True)
            self.transactions.create_index([("user_id", 1), ("date", -1)])
            self.budgets.create_index([("user_id", 1), ("month_year", -1), ("category", 1)], unique=True)
            self.goals.create_index([("user_id", 1), ("created_at", -1)])
            self.alerts.create_index([("user_id", 1), ("created_at", -1)])
            self.alerts.create_index(
                [("user_id", 1), ("dedupe_key", 1)],
                unique=True,
                partialFilterExpression={"dedupe_key": {"$type": "string"}},
            )
            self.plans.create_index("code", unique=True)
            self.import_batches.create_index([("user_id", 1), ("created_at", -1)])
            self.auth_attempts.create_index([("key", 1), ("ts", 1)])
            self.auth_attempts.create_index("ts", expireAfterSeconds=3600)
            self._indexes_ready = True

    def seed_plans(self, plans: tuple[dict[str, Any], ...]) -> None:
        for plan in plans:
            self.plans.update_one(
                {"code": plan["code"]},
                {"$setOnInsert": dict(plan)},
                upsert=True,
            )

    def list_plans(self, enabled_only: bool = True) -> list[dict[str, Any]]:
        query = {"enabled": True} if enabled_only else {}
        return list(self.plans.find(query, {"_id": 0}).sort([("sort_order", 1), ("code", 1)]))

    def get_plan(self, code: str) -> dict[str, Any] | None:
        return self.plans.find_one({"code": code}, {"_id": 0})

    def _next_id(self, name: str) -> int:
        from pymongo import ReturnDocument

        result = self.database.counters.find_one_and_update(
            {"_id": name},
            {"$inc": {"value": 1}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return int(result["value"])

    def find_user_by_email(self, email: str) -> dict[str, Any] | None:
        return self.users.find_one({"email": email})

    def find_user_by_id(self, user_id: int) -> dict[str, Any] | None:
        return self.users.find_one({"id": user_id})

    def revoke_sessions(self, user_id: int) -> None:
        self.users.update_one({"id": user_id}, {"$set": {"sessions_valid_after": int(time.time())}})

    def record_auth_failure(self, bucket_key: str, timestamp: float) -> None:
        self.auth_attempts.insert_one({"key": bucket_key, "ts": timestamp})

    def recent_auth_failures(self, bucket_key: str, since: float) -> list[float]:
        cursor = self.auth_attempts.find({"key": bucket_key, "ts": {"$gte": since}}, {"ts": 1, "_id": 0})
        return [doc["ts"] for doc in cursor]

    def clear_auth_failures(self, bucket_key: str) -> None:
        self.auth_attempts.delete_many({"key": bucket_key})

    def clear_all_auth_failures(self) -> None:
        self.auth_attempts.delete_many({})

    def stash_deleted_transaction(self, user_id: int, document: dict[str, Any]) -> None:
        stored = {k: v for k, v in document.items() if k != "_id"}
        self.deleted_transactions.update_one(
            {"id": stored.get("id"), "user_id": user_id},
            {"$set": {"document": self._encode_money(stored), "deleted_at": time.time()}},
            upsert=True,
        )

    def list_deleted_transactions(self, user_id: int, limit: int = 50) -> list[dict[str, Any]]:
        cursor = (
            self.deleted_transactions.find({"user_id": user_id}, {"_id": 0})
            .sort("deleted_at", -1)
            .limit(limit)
        )
        return [
            {"id": doc["id"], "deleted_at": doc["deleted_at"], **self._decode_money(doc["document"])}
            for doc in cursor
        ]

    def restore_deleted_transaction(self, transaction_id: str, user_id: int) -> dict[str, Any] | None:
        entry = self.deleted_transactions.find_one({"id": transaction_id, "user_id": user_id})
        if not entry:
            return None
        document = self._decode_money(dict(entry["document"]))
        self.transactions.update_one({"id": transaction_id}, {"$set": self._encode_money(document)}, upsert=True)
        self.deleted_transactions.delete_one({"_id": entry["_id"]})
        return document

    def delete_user(self, user_id: int) -> None:
        for collection in (self.transactions, self.budgets, self.goals, self.alerts):
            collection.delete_many({"user_id": user_id})
        self.users.delete_one({"id": user_id})

    def update_user_password(self, user_id: int, password_hash: str) -> bool:
        result = self.users.update_one({"id": user_id}, {"$set": {"password_hash": password_hash}})
        return result.matched_count > 0

    def create_user(self, email: str, name: str, password_hash: str) -> dict[str, Any]:
        document = {"id": self._next_id("users"), "email": email, "name": name, "password_hash": password_hash}
        self.users.insert_one(document)
        return document

    def list_transactions(self, user_id: int, search: str | None = None, transaction_type: str | None = None, category: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {"user_id": user_id}
        if transaction_type:
            query["type"] = transaction_type
        if category:
            query["category"] = category
        if search:
            safe_search = re.escape(search)
            query["$or"] = [
                {"description": {"$regex": safe_search, "$options": "i"}},
                {"merchant": {"$regex": safe_search, "$options": "i"}},
                {"notes": {"$regex": safe_search, "$options": "i"}},
            ]
        return [self._decode_money(document) for document in self.transactions.find(query, {"_id": 0}).sort("date", -1)]

    def get_transaction(self, transaction_id: str, user_id: int) -> dict[str, Any] | None:
        return self._decode_money(self.transactions.find_one({"id": transaction_id, "user_id": user_id}, {"_id": 0}))

    def save_transaction(self, document: dict[str, Any]) -> dict[str, Any]:
        self.transactions.replace_one(
            {"id": document["id"], "user_id": document["user_id"]}, self._encode_money(document), upsert=True
        )
        return document

    def delete_transaction(self, transaction_id: str, user_id: int) -> bool:
        return self.transactions.delete_one({"id": transaction_id, "user_id": user_id}).deleted_count == 1

    def dataframe(self, user_id: int) -> pd.DataFrame:
        rows = list(self.transactions.find({"user_id": user_id}, {"_id": 0, "user_id": 0}))
        columns = ["id", "date", "description", "amount", "type", "category", "payment_method", "merchant", "notes"]
        if not rows:
            return pd.DataFrame(columns=columns)
        return pd.DataFrame([self._decode_money(row) for row in rows])

    def replace_transactions(self, user_id: int, documents: list[dict[str, Any]]) -> None:
        # Replace a user's import as one MongoDB transaction. If insertion fails,
        # the existing transaction list remains intact.
        with self.client.start_session() as session:
            with session.start_transaction():
                self.transactions.delete_many({"user_id": user_id}, session=session)
                if documents:
                    self.transactions.insert_many([self._encode_money(document) for document in documents], session=session)

    def existing_transaction_ids(self, user_id: int, transaction_ids: list[str]) -> set[str]:
        if not transaction_ids:
            return set()
        return set(self.transactions.distinct("id", {"user_id": user_id, "id": {"$in": transaction_ids}}))

    def append_transactions(self, user_id: int, documents: list[dict[str, Any]]) -> None:
        if documents:
            self.transactions.insert_many([self._encode_money(document) for document in documents], ordered=True)

    def list_budgets(self, user_id: int, month_year: str | None = None) -> list[dict[str, Any]]:
        query: dict[str, Any] = {"user_id": user_id}
        if month_year:
            query["month_year"] = month_year
        return [self._decode_money(document) for document in self.budgets.find(query, {"_id": 0}).sort([("month_year", -1), ("category", 1)])]

    def save_budget(self, user_id: int, category: str, amount: Decimal, month_year: str) -> dict[str, Any]:
        existing = self.budgets.find_one({"user_id": user_id, "category": category, "month_year": month_year})
        document = existing or {"id": self._next_id("budgets"), "user_id": user_id, "category": category, "month_year": month_year}
        document["amount"] = amount
        self.budgets.replace_one(
            {"id": document["id"], "user_id": user_id},
            self._encode_money(document),
            upsert=True,
        )
        return self._decode_money(document)

    def update_budget(self, budget_id: int, user_id: int, values: dict[str, Any]) -> dict[str, Any] | None:
        budget = self.budgets.find_one({"id": budget_id, "user_id": user_id})
        if not budget:
            return None
        budget.update(values)
        self.budgets.replace_one({"id": budget_id, "user_id": user_id}, self._encode_money(budget))
        return self._decode_money(budget)

    def delete_budget(self, budget_id: int, user_id: int) -> bool:
        return self.budgets.delete_one({"id": budget_id, "user_id": user_id}).deleted_count == 1

    def list_goals(self, user_id: int) -> list[dict[str, Any]]:
        return [
            self._decode_money(document)
            for document in self.goals.find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1)
        ]

    def create_goal(self, user_id: int, values: dict[str, Any]) -> dict[str, Any]:
        document = {
            "id": self._next_id("savings_goals"),
            "user_id": user_id,
            **values,
            "target_date": values["target_date"].isoformat() if values.get("target_date") else None,
            "status": "active",
        }
        self.goals.insert_one(self._encode_money(document))
        return document

    def update_goal(self, goal_id: int, user_id: int, values: dict[str, Any]) -> dict[str, Any] | None:
        goal = self.goals.find_one({"id": goal_id, "user_id": user_id})
        if not goal:
            return None
        goal.update(values)
        if goal.get("target_date") is not None and isinstance(goal["target_date"], date):
            goal["target_date"] = goal["target_date"].isoformat()
        self.goals.replace_one({"id": goal_id, "user_id": user_id}, self._encode_money(goal))
        return self._decode_money(goal)

    def delete_goal(self, goal_id: int, user_id: int) -> bool:
        return self.goals.delete_one({"id": goal_id, "user_id": user_id}).deleted_count == 1

    def monthly_expenses_by_category(self, user_id: int, month_year: str) -> dict[str, Decimal]:
        """Total expense amounts for a month grouped by casefolded category (one query)."""
        year, month = (int(part) for part in month_year.split("-", 1))
        next_month = date(year + (month // 12), month % 12 + 1, 1).isoformat()
        rows = self.transactions.find(
            {
                "user_id": user_id,
                "type": "Expense",
                "date": {"$gte": f"{month_year}-01", "$lt": next_month},
            },
            {"_id": 0, "amount": 1, "category": 1},
        )
        totals: dict[str, Decimal] = {}
        for row in rows:
            decoded = self._decode_money(row)
            if not decoded or decoded.get("amount") is None:
                continue
            key = str(decoded.get("category") or "").casefold()
            totals[key] = totals.get(key, Decimal("0.00")) + decoded["amount"]
        return totals

    def create_alert_once(
        self,
        user_id: int,
        dedupe_key: str,
        alert: dict[str, Any],
    ) -> bool:
        from pymongo.errors import DuplicateKeyError

        document = {
            "id": self._next_id("alerts"),
            "user_id": user_id,
            "dedupe_key": dedupe_key,
            **alert,
        }
        try:
            self.alerts.insert_one(document)
            return True
        except DuplicateKeyError:
            return False

    def list_alerts(self, user_id: int, limit: int = 15) -> list[dict[str, Any]]:
        return list(
            self.alerts.find({"user_id": user_id}, {"_id": 0})
            .sort("created_at", -1)
            .limit(limit)
        )

    def update_user_alert_prefs(self, user_id: int, prefs: dict[str, Any]) -> None:
        self.users.update_one({"id": user_id}, {"$set": {"alert_prefs": prefs}})

    def update_user_recurring_marks(self, user_id: int, marks: dict[str, Any]) -> None:
        self.users.update_one({"id": user_id}, {"$set": {"recurring_marks": marks}})

    def update_user_anomaly_dismissals(self, user_id: int, dismissals: dict[str, Any]) -> None:
        self.users.update_one({"id": user_id}, {"$set": {"anomaly_dismissals": dismissals}})

    def mark_alert_read(self, alert_id: int, user_id: int) -> None:
        self.alerts.update_one(
            {"id": alert_id, "user_id": user_id},
            {"$set": {"is_read": True}},
        )

    def create_import_batch(
        self,
        user_id: int,
        batch_id: str,
        filename: str,
        file_type: str,
        total_records: int,
        inserted_records: int,
        duplicate_records: int,
    ) -> None:
        self.import_batches.insert_one({
            "id": batch_id,
            "user_id": user_id,
            "filename": filename,
            "file_type": file_type,
            "total_records": total_records,
            "inserted_records": inserted_records,
            "duplicate_records": duplicate_records,
            "status": "completed",
            "created_at": datetime.utcnow(),
        })

    def list_import_batches(self, user_id: int) -> list[dict[str, Any]]:
        return [
            {key: value for key, value in document.items() if key != "_id"}
            for document in self.import_batches.find({"user_id": user_id}).sort("created_at", -1)
        ]

    def rollback_import_batch(self, batch_id: str, user_id: int) -> tuple[str, int, str | None]:
        """Returns (status, deleted_count, filename). status is ok|missing|rolled_back."""
        batch = self.import_batches.find_one({"id": batch_id, "user_id": user_id})
        if not batch:
            return "missing", 0, None
        if batch.get("status") == "rolled_back":
            return "rolled_back", 0, batch.get("filename")
        deleted = self.transactions.delete_many(
            {"import_batch_id": batch_id, "user_id": user_id}
        ).deleted_count
        self.import_batches.update_one(
            {"id": batch_id, "user_id": user_id},
            {"$set": {"status": "rolled_back"}},
        )
        return "ok", deleted, batch.get("filename")


class Store:
    def __init__(self) -> None:
        uri = (os.getenv("MONGODB_URI") or "").strip()
        database_name = (os.getenv("MONGODB_DATABASE") or "finsight").strip() or "finsight"
        running_on_render = (os.getenv("RENDER") or "").strip().lower() == "true"
        self.mongo = None
        if uri:
            try:
                candidate = MongoStore(uri, database_name)
                candidate.ping()
                self.mongo = candidate
                logger.info("Successfully connected to MongoDB (%s)", database_name)
            except Exception as exc:
                if running_on_render:
                    raise RuntimeError(
                        "MongoDB is configured but unavailable. Check MONGODB_URI, "
                        "the Atlas cluster status, and Atlas network access settings."
                    ) from exc
                logger.warning("MongoDB unavailable (%s). Falling back to SQLite database.", exc)
                self.mongo = None
        elif running_on_render:
            raise RuntimeError(
                "MONGODB_URI must be configured on Render; its local SQLite filesystem is ephemeral."
            )

        if not self.mongo:
            init_db()

    def ping(self) -> None:
        if self.mongo:
            self.mongo.ping()
        else:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))

    def using_mongo(self) -> bool:
        return self.mongo is not None

    def session(self):
        return SessionLocal()
