from __future__ import annotations

import io
import re
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Optional
import pandas as pd
from pypdf import PdfReader


KNOWN_MERCHANTS: dict[str, tuple[str, str, str]] = {
    # Key: (Normalized Merchant, Canonical Category, Subcategory)
    "swiggy": ("Swiggy", "Food & Dining", "Online Ordering"),
    "zomato": ("Zomato", "Food & Dining", "Online Ordering"),
    "mcdonald": ("McDonald's", "Food & Dining", "Restaurants"),
    "starbucks": ("Starbucks", "Food & Dining", "Coffee & Cafes"),
    "dominos": ("Domino's Pizza", "Food & Dining", "Restaurants"),
    "blinkit": ("Blinkit", "Groceries", "Quick Commerce"),
    "zepto": ("Zepto", "Groceries", "Quick Commerce"),
    "instamart": ("Swiggy Instamart", "Groceries", "Quick Commerce"),
    "bigbasket": ("BigBasket", "Groceries", "Online Groceries"),
    "dmart": ("DMart", "Groceries", "Supermarkets"),
    "nature basket": ("Nature's Basket", "Groceries", "Supermarkets"),
    "uber": ("Uber", "Transportation", "Rideshare"),
    "ola": ("Ola Cabs", "Transportation", "Rideshare"),
    "rapido": ("Rapido", "Transportation", "Bike Taxi"),
    "irctc": ("IRCTC", "Travel", "Railways"),
    "makemytrip": ("MakeMyTrip", "Travel", "Flights & Hotels"),
    "goibibo": ("Goibibo", "Travel", "Flights & Hotels"),
    "amazon": ("Amazon", "Shopping", "E-Commerce"),
    "flipkart": ("Flipkart", "Shopping", "E-Commerce"),
    "myntra": ("Myntra", "Shopping", "Apparel"),
    "ajio": ("Ajio", "Shopping", "Apparel"),
    "nykaa": ("Nykaa", "Shopping", "Beauty & Care"),
    "netflix": ("Netflix", "Entertainment", "Streaming Video"),
    "spotify": ("Spotify", "Entertainment", "Music Streaming"),
    "hotstar": ("Disney+ Hotstar", "Entertainment", "Streaming Video"),
    "youtube": ("YouTube Premium", "Entertainment", "Streaming Video"),
    "airtel": ("Airtel", "Bills & Utilities", "Mobile & Broadband"),
    "jio": ("Reliance Jio", "Bills & Utilities", "Mobile & Broadband"),
    "bescom": ("BESCOM", "Bills & Utilities", "Electricity"),
    "tneb": ("TNEB", "Bills & Utilities", "Electricity"),
    "salary": ("Employer Salary", "Income", "Salary"),
    "dividend": ("Investment Dividend", "Income", "Investments"),
    "interest": ("Bank Interest", "Income", "Savings Interest"),
    "zerodha": ("Zerodha", "Investments", "Brokerage"),
    "groww": ("Groww", "Investments", "Mutual Funds"),
    "cred": ("CRED", "Bills & Utilities", "Credit Card Payment"),
}


class UPIParser:
    """Extracts UPI VPA, Merchant, and Reference numbers from raw bank narrative strings."""

    UPI_VPA_REGEX = re.compile(r"([a-zA-Z0-9.\-_]{2,50}@[a-zA-Z]{2,30})", re.IGNORECASE)
    UPI_REF_REGEX = re.compile(r"\b(\d{12})\b")  # Standard 12-digit UPI RRN

    @classmethod
    def parse(cls, description: str) -> dict[str, Optional[str]]:
        text = str(description).strip()
        vpa_match = cls.UPI_VPA_REGEX.search(text)
        ref_match = cls.UPI_REF_REGEX.search(text)

        vpa = vpa_match.group(1).lower() if vpa_match else None
        ref_id = ref_match.group(1) if ref_match else None

        # Check for UPI indicators
        is_upi = "upi" in text.lower() or vpa is not None

        return {
            "is_upi": is_upi,
            "vpa": vpa,
            "reference_id": ref_id,
        }


class MerchantNormalizer:
    """Normalizes raw bank narrations into standard merchant names, categories, and payment types."""

    @classmethod
    def normalize(cls, raw_desc: str) -> dict[str, Any]:
        text = str(raw_desc).strip()
        lower_text = text.lower()

        # Check UPI details
        upi_info = UPIParser.parse(text)

        # Match against known merchants
        matched_merchant = ""
        matched_category = "Other"
        matched_subcategory = "General"
        known_match = False

        for keyword, (merchant_name, category, subcategory) in KNOWN_MERCHANTS.items():
            if keyword in lower_text:
                matched_merchant = merchant_name
                matched_category = category
                matched_subcategory = subcategory
                known_match = True
                break

        # If no merchant matched, attempt clean fallback from description
        if not matched_merchant:
            if upi_info["vpa"]:
                # Use handle prefix as merchant name if reasonable
                handle_prefix = upi_info["vpa"].split("@")[0].replace(".", " ").replace("-", " ")
                if not handle_prefix.isdigit() and len(handle_prefix) > 2:
                    matched_merchant = handle_prefix.title()
            else:
                # Clean prefix words like "POS", "ACH", "NEFT", "RTGS", "IMPS"
                cleaned = re.sub(
                    r"^(pos|ach|neft|rtgs|imps|upi|atm|e-comm|bbps)[\s/\-_:]+",
                    "",
                    text,
                    flags=re.IGNORECASE,
                )
                parts = cleaned.split("/")
                candidate = parts[0].strip() if parts else cleaned.strip()
                matched_merchant = candidate[:40].title() if len(candidate) > 2 else ""

        # Payment method detection
        payment_method = "Other"
        if upi_info["is_upi"]:
            payment_method = "UPI"
        elif any(k in lower_text for k in ("pos", "card", "visa", "mastercard", "rupay")):
            payment_method = "Debit/Credit Card"
        elif any(k in lower_text for k in ("neft", "rtgs", "imps", "netbanking")):
            payment_method = "Net Banking"
        elif "atm" in lower_text or "cash" in lower_text:
            payment_method = "Cash / ATM"

        return {
            "normalized_description": f"{matched_merchant} - {matched_subcategory}" if matched_merchant else text,
            "merchant": matched_merchant,
            "category": matched_category,
            "subcategory": matched_subcategory,
            "payment_method": payment_method,
            "vpa": upi_info["vpa"],
            "known_merchant": known_match,
        }


class DocumentParser:
    """Multi-format statement parser supporting CSV, Excel (.xlsx, .xls), and PDF bank statements."""

    DATE_FORMATS = [
        "%Y-%m-%d",
        "%d-%m-%Y",
        "%d/%m/%Y",
        "%d/%m/%y",
        "%d-%b-%Y",
        "%d %b %Y",
        "%d-%B-%Y",
        "%d %B %Y",
    ]

    @classmethod
    def parse_file(cls, filename: str, content: bytes) -> pd.DataFrame:
        lower_name = filename.lower()
        if lower_name.endswith(".csv"):
            return cls._parse_csv(content)
        elif lower_name.endswith((".xlsx", ".xls")):
            return cls._parse_excel(content)
        elif lower_name.endswith(".pdf"):
            return cls._parse_pdf(content)
        else:
            raise ValueError(f"Unsupported file format: {filename}. Supported: CSV, Excel (.xlsx/.xls), PDF.")

    @classmethod
    def _parse_csv(cls, content: bytes) -> pd.DataFrame:
        try:
            text = content.decode("utf-8")
        except UnicodeDecodeError:
            text = content.decode("latin1")
        # Bank CSV exports often include metadata rows before the real header.
        # Detect the header row the same way the Excel path does.
        lines = text.splitlines()
        header_keywords = {"date", "description", "narration", "particulars", "amount", "withdrawal", "deposit", "type", "debit", "credit"}
        best_row, best_matches = 0, 0
        for idx, line in enumerate(lines[:25]):
            cells = {cell.strip().lower() for cell in line.split(",")}
            matches = len(cells & header_keywords)
            if matches > best_matches:
                best_matches, best_row = matches, idx
        df = pd.read_csv(io.StringIO(text), skiprows=best_row)
        return cls._standardize_columns(df)

    @classmethod
    def _parse_excel(cls, content: bytes) -> pd.DataFrame:
        # Bank statements often have 2-10 rows of preliminary metadata before the actual headers.
        # Find the row that best matches transaction header columns.
        excel_file = io.BytesIO(content)
        preview_df = pd.read_excel(excel_file, nrows=25, header=None)

        best_header_row = 0
        max_matches = 0
        header_keywords = {"date", "description", "narration", "particulars", "amount", "withdrawal", "deposit", "type", "debit", "credit"}

        for row_idx, row in preview_df.iterrows():
            row_str_values = {str(val).strip().lower() for val in row.values if pd.notna(val)}
            matches = len(row_str_values.intersection(header_keywords))
            if matches > max_matches:
                max_matches = matches
                best_header_row = int(row_idx)

        excel_file.seek(0)
        df = pd.read_excel(excel_file, skiprows=best_header_row)
        return cls._standardize_columns(df)

    @classmethod
    def _parse_pdf(cls, content: bytes) -> pd.DataFrame:
        """Extract transactions from PDF statement text."""
        reader = PdfReader(io.BytesIO(content))
        all_text = ""
        pages_with_text = 0
        for page in reader.pages:
            text = page.extract_text()
            if text and text.strip():
                pages_with_text += 1
                all_text += text + "\n"

        # Image-only/scanned PDFs yield no selectable text — say so explicitly
        # instead of failing later with a misleading "no rows" error.
        if not all_text.strip() or (len(reader.pages) > 0 and pages_with_text == 0):
            raise ValueError(
                "This PDF appears to be a scanned image or contains no selectable text. "
                "FinSight cannot read scanned documents yet — export a text-based statement "
                "from your bank or use CSV/Excel instead."
            )

        lines = [line.strip() for line in all_text.splitlines() if line.strip()]
        records = []

        # Regex for common Indian statement line formats:
        # Example: 15/10/2026 UPI/Zomato/12345 450.00 Dr 12500.00
        # or: 2026-10-15 Salary Credited 50000.00 Cr
        line_pattern = re.compile(
            r"^(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2})\s+(.+?)\s+([₹$€]?\s*[\d,]+\.?\d*)\s*(dr|cr|expense|income)?\b",
            re.IGNORECASE,
        )

        for line in lines:
            match = line_pattern.search(line)
            if match:
                dt_str, desc, amt_str, type_str = match.groups()
                amt_clean = re.sub(r"[^\d.]", "", amt_str)
                if not amt_clean:
                    continue
                try:
                    amt = Decimal(amt_clean)
                    if not amt.is_finite():
                        continue
                except (InvalidOperation, ValueError):
                    continue

                tx_type = "Expense"
                if type_str:
                    tx_type = "Income" if type_str.lower() in ("cr", "income", "credit") else "Expense"

                records.append({
                    "date": dt_str,
                    "description": desc.strip(),
                    "amount": amt,
                    "type": tx_type,
                })

        if not records:
            raise ValueError(
                "No transaction rows could be automatically extracted from the uploaded PDF. "
                "The file has selectable text, but its layout does not match a supported "
                "statement format — try CSV or Excel export instead."
            )

        return pd.DataFrame(records)

    @classmethod
    def _standardize_columns(cls, df: pd.DataFrame) -> pd.DataFrame:
        """Map common bank statement column names (HDFC, SBI, ICICI, Axis) to canonical FinSight columns."""
        col_map = {}
        for col in df.columns:
            clean_name = str(col).strip().lower()
            if clean_name in ("txn date", "transaction date", "tran date", "value date", "date"):
                col_map[col] = "date"
            elif clean_name in ("narration", "particulars", "description", "transaction remarks", "details"):
                col_map[col] = "description"
            elif clean_name in ("withdrawal amt", "debit", "withdrawal", "dr amt"):
                col_map[col] = "debit_amount"
            elif clean_name in ("deposit amt", "credit", "deposit", "cr amt"):
                col_map[col] = "credit_amount"
            elif clean_name in ("amount", "transaction amount", "amt"):
                col_map[col] = "amount"
            elif clean_name in ("type", "dr/cr", "cr/dr"):
                col_map[col] = "type"

        standard_df = df.rename(columns=col_map).copy()

        # Handle split debit / credit columns if present
        if "amount" not in standard_df.columns:
            if "debit_amount" in standard_df.columns and "credit_amount" in standard_df.columns:
                records = []
                for _, row in standard_df.iterrows():
                    debit = row.get("debit_amount")
                    credit = row.get("credit_amount")
                    date_val = row.get("date")
                    desc = row.get("description", "Unknown")

                    credit_amount = cls._parse_amount(credit)
                    debit_amount = cls._parse_amount(debit)
                    if credit_amount is not None and credit_amount > 0:
                        records.append({
                            "date": date_val,
                            "description": desc,
                            "amount": credit_amount,
                            "type": "Income",
                        })
                    elif debit_amount is not None and debit_amount > 0:
                        records.append({
                            "date": date_val,
                            "description": desc,
                            "amount": debit_amount,
                            "type": "Expense",
                        })
                return pd.DataFrame(records)

        return standard_df

    @staticmethod
    def _parse_amount(value: Any) -> Optional[Decimal]:
        if pd.isna(value):
            return None
        normalized = str(value).strip()
        normalized = re.sub(r"^(?:rs\.?|inr)\s*", "", normalized, flags=re.IGNORECASE)
        normalized = re.sub(r"[₹$€£¥,\s]", "", normalized)
        try:
            amount = Decimal(normalized)
        except (InvalidOperation, ValueError):
            return None
        return amount if amount.is_finite() else None
