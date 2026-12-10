import pandas as pd
import uuid
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Tuple
from src.utils.logging_config import logger

class DataCleaner:
    """Cleans and standardizes transaction data."""
    
    @staticmethod
    def clean_data(df: pd.DataFrame) -> Tuple[pd.DataFrame, dict]:
        """
        Cleans the dataframe.
        Returns: Tuple of cleaned dataframe and a report dictionary.
        """
        report = {
            "rows_read": len(df),
            "initial_rows": len(df),
            "duplicates_removed": 0,
            "missing_values_handled": 0,
            "invalid_rows_removed": 0,
            "row_errors": [],
        }
        
        df_clean = df.copy()
        df_clean.columns = df_clean.columns.astype(str).str.lower().str.strip()

        parsed_dates = []
        parsed_amounts = []
        normalized_types = []
        valid_positions = []
        row_errors = []

        if 'date' in df_clean.columns:
            raw_dates = df_clean['date'].astype('string').str.strip()
            iso_dates = raw_dates.str.match(r'^\d{4}-\d{1,2}-\d{1,2}(?:[T ].*)?$', na=False)
            parsed_dates = pd.Series(pd.NaT, index=df_clean.index, dtype='datetime64[ns]')
            parsed_dates.loc[iso_dates] = pd.to_datetime(
                raw_dates.loc[iso_dates], errors='coerce', format='mixed', dayfirst=False
            )
            parsed_dates.loc[~iso_dates] = pd.to_datetime(
                raw_dates.loc[~iso_dates], errors='coerce', format='mixed', dayfirst=True
            )
        else:
            parsed_dates = pd.Series(pd.NaT, index=df_clean.index, dtype='datetime64[ns]')

        def parse_amount(value):
            if pd.isna(value):
                return None
            normalized = str(value).strip()
            normalized = re.sub(r"^(?:rs\.?|inr)\s*", "", normalized, flags=re.IGNORECASE)
            normalized = re.sub(r"[₹$€£¥,\s]", "", normalized)
            try:
                amount = Decimal(normalized)
                return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) if amount.is_finite() else None
            except (InvalidOperation, ValueError):
                return None

        for position, (_, row) in enumerate(df_clean.iterrows()):
            errors = []
            parsed_date = parsed_dates.iloc[position]
            if pd.isna(parsed_date):
                errors.append("Date is missing or invalid")

            amount = parse_amount(row.get("amount"))
            if amount is None:
                errors.append("Amount is missing, invalid, or non-finite")

            raw_description = row.get("description")
            description = "" if pd.isna(raw_description) else str(raw_description).strip()
            if description.casefold() in {"", "nan", "none"}:
                errors.append("Description is missing")

            raw_type = row.get("type")
            transaction_type = "" if pd.isna(raw_type) else str(raw_type).strip().casefold()
            if transaction_type not in {"income", "expense"}:
                errors.append("Transaction type must be income or expense")
            else:
                transaction_type = transaction_type.title()

            if errors:
                row_errors.append({"row": position + 1, "errors": errors})
                continue

            valid_positions.append(position)
            parsed_amounts.append(amount.copy_abs())
            normalized_types.append(transaction_type)

        report["invalid_rows_removed"] = len(row_errors)
        report["row_errors"] = row_errors

        df_clean = df_clean.iloc[valid_positions].copy()
        df_clean["date"] = parsed_dates.iloc[valid_positions].to_numpy()
        df_clean["amount"] = parsed_amounts
        df_clean["type"] = normalized_types

        for col in ('description', 'category', 'merchant', 'payment_method'):
            if col in df_clean.columns:
                def normalize_optional(value):
                    if pd.isna(value):
                        return "Unknown"
                    normalized = str(value).strip()
                    if normalized.casefold() in {"", "nan", "none"}:
                        return "Unknown"
                    return normalized.title()

                df_clean[col] = df_clean[col].map(normalize_optional)

        # Generate IDs if missing
        if 'transaction_id' not in df_clean.columns:
            df_clean['transaction_id'] = [str(uuid.uuid4()) for _ in range(len(df_clean))]
        else:
            seen_ids = set()
            replacement_ids = []
            for value in df_clean['transaction_id']:
                candidate = str(value).strip()
                if not candidate or candidate.lower() in {"nan", "none"} or candidate in seen_ids:
                    candidate = str(uuid.uuid4())
                seen_ids.add(candidate)
                replacement_ids.append(candidate)
            df_clean['transaction_id'] = replacement_ids
            
        # Ensure notes column exists
        if 'notes' not in df_clean.columns:
            df_clean['notes'] = ''
            
        report["final_rows"] = len(df_clean)
        return df_clean, report
