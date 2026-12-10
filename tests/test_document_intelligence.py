import io
import uuid
from decimal import Decimal
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from backend.main import app
from src.data import document_parser
from src.data.document_parser import DocumentParser, MerchantNormalizer, UPIParser


@pytest.fixture
def client():
    return TestClient(app)


def test_upi_parser():
    upi_sample = "UPI/DR/432109876543/ZOMATO/ICICI/zomato@icici/Order123"
    result = UPIParser.parse(upi_sample)
    assert result["is_upi"] is True
    assert result["vpa"] == "zomato@icici"
    assert result["reference_id"] == "432109876543"


def test_merchant_normalizer():
    norm1 = MerchantNormalizer.normalize("UPI-SWIGGY BANGALORE-swiggy@hdfcbank-492102938401")
    assert norm1["merchant"] == "Swiggy"
    assert norm1["category"] == "Food & Dining"
    assert norm1["subcategory"] == "Online Ordering"
    assert norm1["payment_method"] == "UPI"

    norm2 = MerchantNormalizer.normalize("ACH D- NETFLIX ENTERTAINMENT SERVICES")
    assert norm2["merchant"] == "Netflix"
    assert norm2["category"] == "Entertainment"

    norm3 = MerchantNormalizer.normalize("UBER INDIA TECHNOLOGY MUMBAI")
    assert norm3["merchant"] == "Uber"
    assert norm3["category"] == "Transportation"


def test_excel_document_parsing():
    df_raw = pd.DataFrame({
        "Date": ["2026-10-01", "2026-10-02"],
        "Narration": ["Salary Credit Infosys", "Swiggy Bangalore Order"],
        "Withdrawal": [None, 350.0],
        "Deposit": [75000.0, None],
    })
    buffer = io.BytesIO()
    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        df_raw.to_excel(writer, index=False)
    buffer.seek(0)

    parsed = DocumentParser.parse_file("statement.xlsx", buffer.getvalue())
    assert len(parsed) == 2
    assert "amount" in parsed.columns
    assert "type" in parsed.columns


def test_pdf_statement_amounts_are_parsed_as_decimal(monkeypatch):
    class Page:
        def extract_text(self):
            return "15/10/2026 UPI/Zomato/12345 1,234.50 Dr 12500.00"

    class Reader:
        def __init__(self, _content):
            self.pages = [Page()]

    monkeypatch.setattr(document_parser, "PdfReader", Reader)

    parsed = DocumentParser.parse_file("statement.pdf", b"pdf")

    assert parsed.loc[0, "amount"] == Decimal("1234.50")
    assert isinstance(parsed.loc[0, "amount"], Decimal)


def test_excel_split_debit_credit_amounts_are_parsed_as_decimal():
    parsed = DocumentParser._standardize_columns(pd.DataFrame({
        "date": ["2026-10-01", "2026-10-02"],
        "description": ["Debit purchase", "Credit salary"],
        "debit_amount": ["₹1,234.50", None],
        "credit_amount": [None, "Rs. 50,000.00"],
    }))

    assert parsed["amount"].tolist() == [Decimal("1234.50"), Decimal("50000.00")]
    assert parsed["type"].tolist() == ["Expense", "Income"]


def test_batch_import_and_rollback_workflow(client):
    email = f"batch_user_{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/auth/signup", json={"email": email, "password": "StrongPassword123!", "name": "Batch User"})

    csv_data = "date,description,amount,type\n2026-11-01,Test Swiggy Order,450.00,Expense\n2026-11-02,Test Uber Ride,250.00,Expense\n"
    files = {"file": ("bank_stmt.csv", io.BytesIO(csv_data.encode("utf-8")), "text/csv")}

    # 1. Preview
    prev = client.post("/api/import/preview", files=files)
    assert prev.status_code == 200
    assert prev.json()["valid_rows"] == 2

    # 2. Confirm import
    files = {"file": ("bank_stmt.csv", io.BytesIO(csv_data.encode("utf-8")), "text/csv")}
    imp = client.post("/api/import", files=files, data={"confirm": "true"})
    assert imp.status_code == 200
    batch_id = imp.json()["batch_id"]
    assert imp.json()["imported"] == 2

    # 3. List batches
    batches = client.get("/api/import/batches")
    assert batches.status_code == 200
    batch_list = batches.json()
    assert len(batch_list) >= 1
    assert batch_list[0]["id"] == batch_id

    # 4. Rollback batch
    rb = client.post(f"/api/import/batches/{batch_id}/rollback")
    assert rb.status_code == 200
    assert rb.json()["status"] == "rolled_back"
    assert rb.json()["deleted_transactions"] == 2

    # 5. Subsequent rollback should be rejected
    rb_dup = client.post(f"/api/import/batches/{batch_id}/rollback")
    assert rb_dup.status_code == 400
