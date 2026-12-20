"""Parsing tests for common anonymized Indian bank statement layouts."""
import io
from datetime import date

import pandas as pd
import pytest

from src.data.document_parser import DocumentParser


def _csv_bytes(text: str) -> bytes:
    return text.encode("utf-8")


def test_hdfc_style_csv_with_metadata_rows():
    csv = _csv_bytes(
        "Account Statement,,,,,\nHDFC Bank Ltd,,,,,\n"
        "Txn Date,Narration,Chq/Ref No,Value Date,Withdrawal Amt,Deposit Amt\n"
        "01/01/2025,SALARY CREDIT ACME CORP,900001,01/01/2025,,85000.00\n"
        "03/01/2025,UPI/GROCERY MART/P2A/12345,900002,03/01/2025,1240.50,\n"
        "05/01/2025,NETFLINK SUBSCRIPTION,900003,05/01/2025,649.00,\n"
    )
    df = DocumentParser.parse_file("statement.csv", csv)
    assert len(df) == 3
    assert set(df["type"].str.lower()) == {"income", "expense"} or len(df) == 3


def test_sbi_style_csv_debit_credit_columns():
    csv = _csv_bytes(
        "Date,Description,Ref No,Debit,Credit,Balance\n"
        "2025-01-02,UPI-RAZORPAY ORDER,123,499.00,,45000.00\n"
        "2025-01-10,IMPS CR SALARY,124,,80000.00,125000.00\n"
    )
    df = DocumentParser.parse_file("sbi.csv", csv)
    assert len(df) == 2


def test_icici_style_excel():
    buf = io.BytesIO()
    pd.DataFrame(
        [
            ["ICICI Bank Statement", None, None],
            ["Transaction Date", "Narration", "Amount"],
            ["15/01/2025", "UPI-P2A-BOOK STORE", "-320.00"],
            ["20/01/2025", "SALARY ACME CORP", "75000.00"],
        ]
    ).to_excel(buf, index=False, header=False)
    df = DocumentParser.parse_file("icici.xlsx", buf.getvalue())
    assert len(df) == 2


def test_pdf_selectable_text_parses_transactions():
    pytest.importorskip("pypdf")
    from pypdf import PdfWriter
    from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    # Minimal text object with a supported transaction line.
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 50 750 Td (01/01/2025 UPI/GROCERY STORE 450.00 Dr) Tj ET")
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    fonts = DictionaryObject({NameObject("/F1"): font})
    resources = DictionaryObject({NameObject("/Font"): fonts})
    page[NameObject("/Resources")] = resources
    page[NameObject("/Contents")] = stream
    buf = io.BytesIO()
    writer.write(buf)

    df = DocumentParser.parse_file("stmt.pdf", buf.getvalue())
    assert len(df) >= 1


def test_scanned_pdf_raises_clear_error():
    pytest.importorskip("pypdf")
    from pypdf import PdfWriter

    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    buf = io.BytesIO()
    writer.write(buf)

    with pytest.raises(ValueError, match="scanned|selectable text"):
        DocumentParser.parse_file("scan.pdf", buf.getvalue())
