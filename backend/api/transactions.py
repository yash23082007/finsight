from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
import hashlib
import io
import json
import os
from typing import Any, Optional
import uuid

import pandas as pd
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from backend.core.config import MAX_UPLOAD_BYTES, MAX_UPLOAD_ROWS
from backend.core.deps import current_user, get_db, store
from backend.schemas.transactions import (
    TransactionCreate,
    TransactionResponse,
    TransactionSplitRequest,
    TransactionUpdate,
)
from backend.core.user_rate_limit import import_limiter, user_bucket
from backend.services.data_service import dataframe_for
from src.data.cleaner import DataCleaner
from src.data.document_parser import DocumentParser, MerchantNormalizer
from src.data.validator import DataValidator
from src.database.models import DeletedTransaction, ImportBatch, Transaction, User
from src.database.repository import Repository

router = APIRouter(prefix="/api", tags=["transactions"])
MAX_IMPORT_ROW_ERRORS = 50


def _has_optional_value(value: Any, unavailable: set[str] | None = None) -> bool:
    if value is None or pd.isna(value):
        return False
    normalized = str(value).strip().casefold()
    return normalized not in {"", "unknown", "nan", "none", *(unavailable or set())}


def _categorization_confidence(norm: dict[str, Any], user_supplied: bool) -> float:
    if user_supplied:
        return 1.0
    if norm.get("known_merchant"):
        return 0.9
    if norm.get("merchant"):
        return 0.5
    return 0.3


def _credit_debit_totals(cleaned: pd.DataFrame) -> tuple[str, str]:
    credits = Decimal("0")
    debits = Decimal("0")
    for _, row in cleaned.iterrows():
        amount = Decimal(str(row["amount"])).copy_abs()
        if str(row.get("type", "")).strip().casefold() == "income":
            credits += amount
        else:
            debits += amount
    return f"{credits:.2f}", f"{debits:.2f}"


def _limit_row_errors(report: dict[str, Any]) -> dict[str, Any]:
    errors = report.get("row_errors", [])
    report["row_errors"] = errors[:MAX_IMPORT_ROW_ERRORS]
    report["row_errors_truncated"] = len(errors) > MAX_IMPORT_ROW_ERRORS
    return report


def _safe_csv_text(value: Any) -> Any:
    if value is None or pd.isna(value):
        return value
    text = str(value)
    formula_candidate = text.lstrip(" \t\r\n\ufeff")
    if formula_candidate.startswith(("=", "+", "-", "@")):
        return "'" + text
    return value


def load_dataframe(
    db: Session | None,
    frame: pd.DataFrame,
    user: User | dict[str, Any],
    batch_id: Optional[str] = None,
    source_filename: str = "upload.csv",
) -> dict[str, Any]:
    cleaned, report = DataCleaner.clean_data(frame)
    if cleaned.empty:
        raise HTTPException(
            status_code=422,
            detail="No valid transactions found in the file. Please ensure dates, amounts, and transaction types are valid.",
        )
    report["credits_total"], report["debits_total"] = _credit_debit_totals(cleaned)
    user_id = user["id"] if isinstance(user, dict) else user.id
    file_type = os.path.splitext(os.path.basename(source_filename))[1].lstrip(".").lower() or "bin"
    source_columns = {str(column).strip().lower(): column for column in frame.columns}
    source_id_column = source_columns.get("transaction_id")
    used_ids: set[str] = set()
    occurrence_counts: dict[str, int] = {}
    transactions = []

    for index, row in cleaned.iterrows():
        source_id = frame.at[index, source_id_column] if source_id_column is not None and index in frame.index else None
        transaction_id = str(source_id).strip() if source_id is not None else ""
        raw_desc = str(row.get("description", "Unknown"))
        norm = MerchantNormalizer.normalize(raw_desc)

        # Merge user category if user explicitly supplied it in CSV and it's not 'Other'
        final_category = row.get("category", "")
        user_supplied_category = _has_optional_value(final_category, {"other"})
        if not user_supplied_category:
            final_category = norm["category"]
        else:
            final_category = str(final_category).strip()

        final_merchant = row.get("merchant", "")
        if not _has_optional_value(final_merchant, {"other"}):
            final_merchant = norm["merchant"]
        else:
            final_merchant = str(final_merchant).strip()

        final_payment_method = row.get("payment_method", "")
        if not _has_optional_value(final_payment_method, {"other"}):
            final_payment_method = norm["payment_method"]
        else:
            final_payment_method = str(final_payment_method).strip()

        if transaction_id.lower() in {"", "nan", "none"} or transaction_id in used_ids:
            stable_fields = {
                "user_id": user_id,
                "date": pd.to_datetime(row["date"]).date().isoformat(),
                "description": raw_desc.strip().casefold(),
                "amount": f"{Decimal(str(row['amount'])):.2f}",
                "type": str(row.get("type", "Expense")).strip().casefold(),
                "category": final_category.casefold(),
                "payment_method": final_payment_method.casefold(),
                "merchant": final_merchant.casefold(),
                "notes": str(row.get("notes", "")).strip(),
            }
            fingerprint = hashlib.sha256(json.dumps(stable_fields, sort_keys=True).encode("utf-8")).hexdigest()
            occurrence = occurrence_counts.get(fingerprint, 0)
            occurrence_counts[fingerprint] = occurrence + 1
            transaction_id = f"import_{fingerprint}_{occurrence}"
        used_ids.add(transaction_id)

        document = dict(
            id=transaction_id,
            date=pd.to_datetime(row["date"]).date(),
            description=raw_desc,
            normalized_description=norm["normalized_description"],
            amount=Decimal(str(row["amount"])).quantize(Decimal("0.01")),
            type=str(row.get("type", "Expense")),
            category=final_category,
            subcategory=norm["subcategory"],
            payment_method=final_payment_method,
            merchant=final_merchant,
            vpa=norm["vpa"],
            notes=str(row.get("notes", "")),
            source_document=source_filename,
            import_batch_id=batch_id,
            categorization_confidence=_categorization_confidence(norm, user_supplied_category),
            user_id=user_id,
        )
        if store.mongo:
            document["date"] = document["date"].isoformat()
            transactions.append(document)
        else:
            transactions.append(Transaction(**document))

    if store.mongo:
        existing_ids = store.mongo.existing_transaction_ids(user_id, [item["id"] for item in transactions])
        new_transactions = [item for item in transactions if item["id"] not in existing_ids]
        store.mongo.append_transactions(user_id, new_transactions)
        if batch_id:
            store.mongo.create_import_batch(
                user_id=user_id,
                batch_id=batch_id,
                filename=source_filename,
                file_type=file_type,
                total_records=len(transactions),
                inserted_records=len(new_transactions),
                duplicate_records=len(transactions) - len(new_transactions),
            )
    else:
        candidate_ids = [item.id for item in transactions]
        existing = {
            transaction_id: owner_id
            for transaction_id, owner_id in db.query(Transaction.id, Transaction.user_id)
            .filter(Transaction.id.in_(candidate_ids))
            .all()
        }
        for item in transactions:
            if item.id in existing and existing[item.id] != user_id:
                item.id = f"import_{hashlib.sha256(f'{user_id}:{item.id}'.encode()).hexdigest()}_0"
        collision_ids = [item.id for item in transactions]
        existing.update({
            transaction_id: owner_id
            for transaction_id, owner_id in db.query(Transaction.id, Transaction.user_id)
            .filter(Transaction.id.in_(collision_ids))
            .all()
        })
        new_transactions = [item for item in transactions if existing.get(item.id) != user_id]
        for item in new_transactions:
            if item.id in existing:
                item.id = f"import_{hashlib.sha256(f'{user_id}:{item.id}:{uuid.uuid4()}'.encode()).hexdigest()}_0"
        try:
            db.add_all(new_transactions)
            if batch_id:
                batch_record = ImportBatch(
                    id=batch_id,
                    user_id=user_id,
                    filename=source_filename,
                    file_type=file_type,
                    total_records=len(transactions),
                    inserted_records=len(new_transactions),
                    duplicate_records=len(transactions) - len(new_transactions),
                    status="completed",
                )
                db.add(batch_record)
            db.commit()
        except Exception:
            db.rollback()
            raise

    report["duplicates_skipped"] = len(transactions) - len(new_transactions)
    _limit_row_errors(report)
    return {
        "imported": len(new_transactions),
        "batch_id": batch_id,
        "report": report,
    }


async def parse_uploaded_file(file: UploadFile) -> tuple[pd.DataFrame, str]:
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")
    lower_name = file.filename.lower()
    if not lower_name.endswith((".csv", ".xlsx", ".xls", ".pdf")):
        raise HTTPException(status_code=400, detail="Supported statement formats are CSV, Excel (.xlsx/.xls), and PDF.")

    content = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail=f"Files must be {MAX_UPLOAD_BYTES // (1024*1024)} MB or smaller")

    try:
        frame = DocumentParser.parse_file(file.filename, content)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse document: {exc}") from exc

    if len(frame) > MAX_UPLOAD_ROWS:
        raise HTTPException(status_code=413, detail=f"Statement contains more than {MAX_UPLOAD_ROWS} rows")

    valid, report = DataValidator.validate_csv(frame)
    if not valid:
        raise HTTPException(status_code=422, detail=report)

    return frame, file.filename


@router.get("/transactions", response_model=list[TransactionResponse])
def transactions(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
    search: Optional[str] = Query(default=None),
    transaction_type: Optional[str] = Query(default=None, alias="type"),
    category: Optional[str] = None,
) -> list[Transaction]:
    if search:
        search = search[:100]
    if store.mongo:
        return store.mongo.list_transactions(user["id"], search, transaction_type, category)
    query = db.query(Transaction).filter(Transaction.user_id == user.id).order_by(Transaction.date.desc())
    if transaction_type:
        query = query.filter(Transaction.type == transaction_type)
    if category:
        query = query.filter(Transaction.category == category)
    if search:
        needle = f"%{search}%"
        query = query.filter(
            (Transaction.description.ilike(needle))
            | (Transaction.merchant.ilike(needle))
            | (Transaction.notes.ilike(needle))
        )
    return query.all()


@router.post("/transactions", response_model=TransactionResponse, status_code=201)
def create_transaction(
    payload: TransactionCreate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Transaction:
    norm = MerchantNormalizer.normalize(payload.description)
    merchant = payload.merchant or norm["merchant"]
    user_supplied_category = payload.category != "Other"
    category = payload.category if user_supplied_category else norm["category"]
    confidence = _categorization_confidence(norm, user_supplied_category)

    if store.mongo:
        return store.mongo.save_transaction(
            {
                "id": str(uuid.uuid4()),
                "user_id": user["id"],
                **payload.model_dump(),
                "merchant": merchant,
                "category": category,
                "categorization_confidence": confidence,
                "date": payload.date.isoformat(),
            }
        )
    transaction = Transaction(
        id=str(uuid.uuid4()),
        user_id=user.id,
        normalized_description=norm["normalized_description"],
        subcategory=norm["subcategory"],
        vpa=norm["vpa"],
        categorization_confidence=confidence,
        **payload.model_dump(),
    )
    if not transaction.merchant and merchant:
        transaction.merchant = merchant
    if transaction.category == "Other" and category != "Other":
        transaction.category = category
    return Repository(db).add_transaction(transaction)


@router.put("/transactions/{transaction_id}", response_model=TransactionResponse)
def update_transaction(
    transaction_id: str,
    payload: TransactionUpdate,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> Transaction:
    updates = payload.model_dump(exclude_unset=True)
    if "category" in updates:
        updates["categorization_confidence"] = 1.0
    if store.mongo:
        transaction = store.mongo.get_transaction(transaction_id, user["id"])
        if not transaction:
            raise HTTPException(status_code=404, detail="Transaction not found")
        transaction.update(updates)
        if isinstance(transaction.get("date"), date):
            transaction["date"] = transaction["date"].isoformat()
        return store.mongo.save_transaction(transaction)
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    for field, value in updates.items():
        setattr(transaction, field, value)
    db.commit()
    db.refresh(transaction)
    return transaction


def _stash_deleted(db: Session, user_id: int, transaction) -> None:
    payload = {
        "id": transaction.id,
        "date": transaction.date.isoformat() if transaction.date else None,
        "description": transaction.description,
        "amount": float(transaction.amount),
        "type": transaction.type,
        "category": transaction.category,
        "payment_method": transaction.payment_method,
        "merchant": transaction.merchant,
        "notes": transaction.notes,
        "recurring": bool(getattr(transaction, "recurring", False)),
    }
    db.add(DeletedTransaction(id=transaction.id, user_id=user_id, payload=payload))
    db.commit()


@router.delete("/transactions/{transaction_id}", status_code=204)
def delete_transaction(
    transaction_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> None:
    if store.mongo:
        document = store.mongo.get_transaction(transaction_id, user["id"])
        if not document:
            raise HTTPException(status_code=404, detail="Transaction not found")
        store.mongo.stash_deleted_transaction(user["id"], document)
        store.mongo.delete_transaction(transaction_id, user["id"])
        return
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == user.id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    _stash_deleted(db, user.id, transaction)
    db.delete(transaction)
    db.commit()


@router.get("/transactions/deleted")
def list_deleted_transactions(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[dict[str, Any]]:
    user_id = user["id"] if isinstance(user, dict) else user.id
    if store.mongo:
        return store.mongo.list_deleted_transactions(user_id)
    rows = (
        db.query(DeletedTransaction)
        .filter(DeletedTransaction.user_id == user_id)
        .order_by(DeletedTransaction.deleted_at.desc())
        .limit(50)
        .all()
    )
    return [{"id": row.id, "deleted_at": row.deleted_at.isoformat() if row.deleted_at else None, **(row.payload or {})} for row in rows]


@router.post("/transactions/{transaction_id}/restore")
def restore_transaction(
    transaction_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    user_id = user["id"] if isinstance(user, dict) else user.id
    if store.mongo:
        document = store.mongo.restore_deleted_transaction(transaction_id, user_id)
        if not document:
            raise HTTPException(status_code=404, detail="Deleted transaction not found")
        return document
    row = db.get(DeletedTransaction, transaction_id)
    if not row or row.user_id != user_id:
        raise HTTPException(status_code=404, detail="Deleted transaction not found")
    payload = dict(row.payload or {})
    payload["date"] = date.fromisoformat(payload["date"]) if payload.get("date") else date.today()
    restored = Transaction(id=transaction_id, user_id=user_id, **{k: v for k, v in payload.items() if k in {
        "date", "description", "amount", "type", "category", "payment_method", "merchant", "notes",
    }})
    db.add(restored)
    db.delete(row)
    db.commit()
    db.refresh(restored)
    return restored


@router.post("/transactions/{transaction_id}/split", response_model=list[TransactionResponse])
def split_transaction(
    transaction_id: str,
    payload: TransactionSplitRequest,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
):
    """Replace one transaction with category-split parts.

    The parts must sum exactly to the original amount. The original is moved
    to the deleted-transaction stash, so the split can be undone by restoring it
    and removing the parts manually if needed.
    """
    user_id = user["id"] if isinstance(user, dict) else user.id

    if store.mongo:
        original = store.mongo.get_transaction(transaction_id, user_id)
        if not original:
            raise HTTPException(status_code=404, detail="Transaction not found")
        original_amount = Decimal(str(original.get("amount", "0")))
        parts_sum = sum((part.amount for part in payload.parts), Decimal("0"))
        if abs(parts_sum - original_amount) > Decimal("0.01"):
            raise HTTPException(status_code=422, detail=f"Split amounts must add up to the transaction amount (₹{original_amount})")
        raw_date = original.get("date")
        if hasattr(raw_date, "isoformat"):
            raw_date = raw_date.isoformat()[:10]
        documents = []
        for part in payload.parts:
            documents.append({
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "date": raw_date,
                "description": original.get("description"),
                "amount": part.amount,
                "type": original.get("type", "Expense"),
                "category": part.category.strip(),
                "payment_method": original.get("payment_method"),
                "merchant": original.get("merchant"),
                "notes": part.notes or original.get("notes"),
            })
        store.mongo.append_transactions(user_id, documents)
        store.mongo.stash_deleted_transaction(user_id, original)
        store.mongo.delete_transaction(transaction_id, user_id)
        return documents

    transaction = db.query(Transaction).filter(Transaction.id == transaction_id, Transaction.user_id == user_id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    original_amount = Decimal(str(transaction.amount))
    parts_sum = sum((part.amount for part in payload.parts), Decimal("0"))
    if abs(parts_sum - original_amount) > Decimal("0.01"):
        raise HTTPException(status_code=422, detail=f"Split amounts must add up to the transaction amount (₹{original_amount})")
    original_fields = {
        "date": transaction.date,
        "description": transaction.description,
        "type": transaction.type,
        "payment_method": transaction.payment_method,
        "merchant": transaction.merchant,
        "notes": transaction.notes,
    }
    _stash_deleted(db, user_id, transaction)
    db.delete(transaction)
    db.commit()
    created = []
    for part in payload.parts:
        row = Transaction(
            id=str(uuid.uuid4()),
            user_id=user_id,
            date=original_fields["date"],
            description=original_fields["description"],
            amount=part.amount,
            type=original_fields["type"],
            category=part.category.strip(),
            payment_method=original_fields["payment_method"],
            merchant=original_fields["merchant"],
            notes=part.notes or original_fields["notes"],
        )
        db.add(row)
        created.append(row)
    db.commit()
    for row in created:
        db.refresh(row)
    return created


SAMPLE_STATEMENT_CSV = """date,description,amount,type,category,merchant,payment_method,notes
2025-01-01,Sample Works Inc SALARY,85000,Income,Salary,Sample Works Inc,Net Banking,Monthly salary credit
2025-01-03,UPI-P2A-DEMO GROCERY STORE-9000000001,1240.50,Expense,Groceries,Demo Grocery Store,UPI,Weekly groceries
2025-01-05,NETFLIX.COM,649,Expense,Entertainment,Netflix,Debit/Credit Card,Subscription
2025-01-08,UPI-P2M-DEMO ELECTRICITY BOARD,2100,Expense,Utilities,Demo Electricity Board,UPI,Monthly bill
2025-01-12,UPI-P2A-RENT PAYMENT-DEMO PROPERTIES,18000,Expense,Rent,Demo Properties,UPI,Monthly rent
2025-01-15,AMAZON PAY INDIA,2430.75,Expense,Shopping,Amazon,Debit/Credit Card,Online order
2025-01-18,FUEL STATION-DEMO PETROL PUMP,1500,Expense,Transport,Demo Petrol Pump,UPI,Fuel
2025-01-22,DEMO CAFE COFFEE,320,Expense,Food & Dining,Demo Cafe,UPI,Coffee and snacks
2025-01-25,INTEREST CREDIT-SAMPLE BANK,412.30,Income,Interest,Sample Bank,Net Banking,Savings interest
2025-01-28,UPI-P2A-DEMO PHARMACY,540,Expense,Healthcare,Demo Pharmacy,UPI,Medicines
"""


@router.get("/import/sample.csv")
def sample_statement_csv() -> Response:
    return Response(
        content=SAMPLE_STATEMENT_CSV,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="finsight-sample-statement.csv"'},
    )


@router.post("/import/preview")
@router.post("/import/csv/preview")
async def preview_statement(
    file: UploadFile = File(...),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    import_limiter.check(user_bucket(user, "import"))
    frame, filename = await parse_uploaded_file(file)
    cleaned, report = DataCleaner.clean_data(frame)
    credits_total, debits_total = _credit_debit_totals(cleaned)

    preview_rows = []
    for _, row in cleaned.head(20).iterrows():
        raw_desc = str(row.get("description", "Unknown"))
        norm = MerchantNormalizer.normalize(raw_desc)
        category = row.get("category", "")
        cat = str(category).strip() if _has_optional_value(category, {"other"}) else norm["category"]
        merchant = row.get("merchant", "")
        merch = str(merchant).strip() if _has_optional_value(merchant, {"other"}) else norm["merchant"]
        payment_method = row.get("payment_method", "")
        payment_method = (
            str(payment_method).strip()
            if _has_optional_value(payment_method, {"other"})
            else norm["payment_method"]
        )

        preview_rows.append({
            "date": pd.to_datetime(row["date"]).date().isoformat(),
            "description": raw_desc,
            "normalized_description": norm["normalized_description"],
            "merchant": merch,
            "category": cat,
            "amount": format(Decimal(str(row["amount"])).quantize(Decimal("0.01")), "f"),
            "type": str(row.get("type", "Expense")),
            "payment_method": payment_method,
            "vpa": norm["vpa"],
        })

    row_errors = report.get("row_errors", [])
    return {
        "filename": filename,
        "format": filename.split(".")[-1].upper(),
        "rows_read": len(frame),
        "valid_rows": len(cleaned),
        "invalid_rows": report["invalid_rows_removed"],
        "credits_total": credits_total,
        "debits_total": debits_total,
        "row_errors": row_errors[:MAX_IMPORT_ROW_ERRORS],
        "row_errors_truncated": len(row_errors) > MAX_IMPORT_ROW_ERRORS,
        "preview_rows": preview_rows,
        "preview_truncated": len(cleaned) > len(preview_rows),
    }


@router.post("/import")
@router.post("/import/csv")
async def import_statement(
    file: UploadFile = File(...),
    confirm: bool = Form(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    if not confirm:
        raise HTTPException(status_code=409, detail="Preview the statement and confirm the import before saving transactions")
    import_limiter.check(user_bucket(user, "import"))
    frame, filename = await parse_uploaded_file(file)
    batch_id = f"batch_{uuid.uuid4().hex[:12]}"
    return load_dataframe(db, frame, user, batch_id=batch_id, source_filename=filename)


@router.get("/import/batches")
def list_import_batches(
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> list[dict[str, Any]]:
    if store.mongo:
        return store.mongo.list_import_batches(user["id"])
    batches = db.query(ImportBatch).filter(ImportBatch.user_id == user.id).order_by(ImportBatch.created_at.desc()).all()
    return [
        {
            "id": b.id,
            "filename": b.filename,
            "file_type": b.file_type,
            "total_records": b.total_records,
            "inserted_records": b.inserted_records,
            "duplicate_records": b.duplicate_records,
            "status": b.status,
            "created_at": b.created_at.isoformat() if b.created_at else None,
        }
        for b in batches
    ]


@router.post("/import/batches/{batch_id}/rollback")
def rollback_import_batch(
    batch_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict[str, Any]:
    if store.mongo:
        status, deleted_count, filename = store.mongo.rollback_import_batch(batch_id, user["id"])
        if status == "missing":
            raise HTTPException(status_code=404, detail="Import batch not found")
        if status == "rolled_back":
            raise HTTPException(status_code=400, detail="This batch has already been rolled back")
        return {
            "batch_id": batch_id,
            "status": "rolled_back",
            "deleted_transactions": deleted_count,
            "message": f"Successfully rolled back {deleted_count} transactions imported from {filename}",
        }

    batch = db.query(ImportBatch).filter(ImportBatch.id == batch_id, ImportBatch.user_id == user.id).first()
    if not batch:
        raise HTTPException(status_code=404, detail="Import batch not found")
    if batch.status == "rolled_back":
        raise HTTPException(status_code=400, detail="This batch has already been rolled back")

    deleted_count = db.query(Transaction).filter(
        Transaction.import_batch_id == batch_id,
        Transaction.user_id == user.id,
    ).delete(synchronize_session=False)

    batch.status = "rolled_back"
    db.commit()

    return {
        "batch_id": batch_id,
        "status": "rolled_back",
        "deleted_transactions": deleted_count,
        "message": f"Successfully rolled back {deleted_count} transactions imported from {batch.filename}",
    }


@router.get("/export/csv")
def export_csv(db: Session = Depends(get_db), user: User = Depends(current_user)) -> StreamingResponse:
    frame = dataframe_for(db, user)
    for column in ("description", "merchant", "notes", "category", "payment_method"):
        if column in frame.columns:
            frame[column] = frame[column].map(_safe_csv_text)
    stream = io.StringIO()
    frame.to_csv(stream, index=False)
    stream.seek(0)
    return StreamingResponse(
        iter([stream.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=finsight-transactions.csv"},
    )
