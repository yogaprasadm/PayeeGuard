"""Strict input validation for PayeeGuard AI REST endpoints."""

from __future__ import annotations

import math
import re
from typing import Any

from utils.security import normalize_account_number, normalize_ifsc

VALID_PAYMENT_STATUSES = frozenset(
    {"SAFE", "SUSPICIOUS", "HIGH_RISK", "PENDING_VERIFICATION"}
)

_ID_RE = re.compile(r"^[A-Za-z0-9_-]{2,64}$")
_ACCOUNT_RE = re.compile(r"^[A-Z0-9]{6,34}$")
_IFSC_RE = re.compile(r"^[A-Z]{4}0[A-Z0-9]{6}$")
_CURRENCY_RE = re.compile(r"^[A-Z]{3,8}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PHONE_RE = re.compile(r"^[+\d\s\-()]{7,25}$")
_MAX_AMOUNT = 1_000_000_000.0


class ValidationError(Exception):
    """Raised when incoming request data fails validation."""

    def __init__(self, message: str, details: list[dict[str, str]] | None = None):
        super().__init__(message)
        self.message = message
        self.details = details or []


def _require_string(
    data: dict[str, Any],
    field: str,
    errors: list[dict[str, str]],
    *,
    min_len: int = 1,
    max_len: int = 255,
) -> str:
    value = data.get(field)
    if not isinstance(value, str):
        errors.append({"field": field, "message": f"{field} must be a non-empty string."})
        return ""
    cleaned = value.strip()
    if len(cleaned) < min_len:
        errors.append(
            {"field": field, "message": f"{field} must be at least {min_len} characters."}
        )
    elif len(cleaned) > max_len:
        errors.append(
            {"field": field, "message": f"{field} must be at most {max_len} characters."}
        )
    return cleaned


def _optional_string(
    data: dict[str, Any],
    field: str,
    errors: list[dict[str, str]],
    *,
    max_len: int = 255,
) -> str | None:
    value = data.get(field)
    if value is None:
        return None
    if not isinstance(value, str):
        errors.append({"field": field, "message": f"{field} must be a string."})
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_len:
        errors.append(
            {"field": field, "message": f"{field} must be at most {max_len} characters."}
        )
    return cleaned


def validate_supplier_id(supplier_id: str) -> str:
    """Validate a supplier ID path or query parameter."""
    cleaned = (supplier_id or "").strip()
    if not _ID_RE.match(cleaned):
        raise ValidationError(
            "Invalid supplier ID format.",
            [{"field": "id", "message": "Use 2-64 letters, digits, hyphens, or underscores."}],
        )
    return cleaned


def validate_supplier_payload(data: Any) -> dict[str, Any]:
    """Validate POST /api/suppliers payload."""
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object.")

    errors: list[dict[str, str]] = []

    raw_id = data.get("id") if data.get("id") is not None else data.get("supplierId")
    supplier_id = ""
    if not isinstance(raw_id, str) or not _ID_RE.match(raw_id.strip()):
        errors.append(
            {
                "field": "id",
                "message": "id (or supplierId) must be 2-64 alphanumeric, hyphen, or underscore characters.",
            }
        )
    else:
        supplier_id = raw_id.strip()

    beneficiary_name = _require_string(data, "beneficiaryName", errors, min_len=2, max_len=255)
    raw_name = _optional_string(data, "name", errors, max_len=255)
    if raw_name is not None and len(raw_name) < 2:
        errors.append({"field": "name", "message": "name must be at least 2 characters."})
    name = raw_name if raw_name else beneficiary_name

    raw_account = _require_string(data, "accountNumber", errors, min_len=6, max_len=40)
    account_number = normalize_account_number(raw_account) if raw_account else ""
    if raw_account and (not _ACCOUNT_RE.match(account_number) or not any(ch.isdigit() for ch in account_number)):
        errors.append(
            {
                "field": "accountNumber",
                "message": "accountNumber must contain 6-34 alphanumeric characters (including digits).",
            }
        )

    raw_ifsc = _require_string(data, "ifsc", errors, min_len=11, max_len=20)
    ifsc = normalize_ifsc(raw_ifsc) if raw_ifsc else ""
    if raw_ifsc and not _IFSC_RE.match(ifsc):
        errors.append(
            {
                "field": "ifsc",
                "message": "ifsc must match the 11-character IFSC format (e.g., ABCD0001234).",
            }
        )

    bank_name = _optional_string(data, "bankName", errors, max_len=255)
    verified_email = _optional_string(data, "verifiedContactEmail", errors, max_len=255)
    if verified_email and not _EMAIL_RE.match(verified_email):
        errors.append(
            {"field": "verifiedContactEmail", "message": "Invalid email address format."}
        )

    verified_phone = _optional_string(data, "verifiedContactPhone", errors, max_len=64)
    if verified_phone:
        digit_count = sum(ch.isdigit() for ch in verified_phone)
        if not _PHONE_RE.match(verified_phone) or digit_count < 7 or digit_count > 15:
            errors.append(
                {
                    "field": "verifiedContactPhone",
                    "message": "Invalid phone number format (must contain 7-15 digits).",
                }
            )

    notes = _optional_string(data, "notes", errors, max_len=1000)

    is_verified = data.get("isVerified", False)
    if not isinstance(is_verified, bool):
        errors.append({"field": "isVerified", "message": "isVerified must be a boolean."})
    elif is_verified:
        errors.append(
            {
                "field": "isVerified",
                "message": "isVerified cannot be true during supplier registration.",
            }
        )

    if errors:
        raise ValidationError("Invalid supplier registration payload.", errors)

    return {
        "id": supplier_id,
        "name": name,
        "beneficiaryName": beneficiary_name,
        "accountNumber": account_number,
        "ifsc": ifsc,
        "bankName": bank_name,
        "verifiedContactEmail": verified_email,
        "verifiedContactPhone": verified_phone,
        "isVerified": is_verified,
        "notes": notes,
    }


def validate_payment_verify_payload(data: Any) -> dict[str, Any]:
    """Validate POST /api/payments/verify payload."""
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object.")

    errors: list[dict[str, str]] = []

    supplier_id = _require_string(data, "supplierId", errors, min_len=2, max_len=64)
    if supplier_id and not _ID_RE.match(supplier_id):
        errors.append(
            {
                "field": "supplierId",
                "message": "supplierId must be 2-64 alphanumeric, hyphen, or underscore characters.",
            }
        )

    invoice_number = _require_string(data, "invoiceNumber", errors, min_len=1, max_len=128)

    raw_amount = data.get("amount")
    amount = 0.0
    if isinstance(raw_amount, bool) or not isinstance(raw_amount, (int, float)):
        errors.append({"field": "amount", "message": "amount must be a positive number."})
    else:
        amount = float(raw_amount)
        if not math.isfinite(amount) or amount <= 0 or amount > _MAX_AMOUNT:
            errors.append(
                {
                    "field": "amount",
                    "message": f"amount must be greater than 0 and at most {_MAX_AMOUNT:,.0f}.",
                }
            )

    raw_currency = _optional_string(data, "currency", errors, max_len=8)
    currency = raw_currency.upper() if raw_currency else "INR"
    if not _CURRENCY_RE.match(currency):
        errors.append(
            {"field": "currency", "message": "currency must be a 3-8 letter ISO code (e.g., INR)."}
        )

    beneficiary_name = _require_string(data, "beneficiaryName", errors, min_len=2, max_len=255)

    raw_account = _require_string(data, "accountNumber", errors, min_len=6, max_len=40)
    account_number = normalize_account_number(raw_account) if raw_account else ""
    if raw_account and (not _ACCOUNT_RE.match(account_number) or not any(ch.isdigit() for ch in account_number)):
        errors.append(
            {
                "field": "accountNumber",
                "message": "accountNumber must contain 6-34 alphanumeric characters (including digits).",
            }
        )

    raw_ifsc = _require_string(data, "ifsc", errors, min_len=11, max_len=20)
    ifsc = normalize_ifsc(raw_ifsc) if raw_ifsc else ""
    if raw_ifsc and not _IFSC_RE.match(ifsc):
        errors.append(
            {
                "field": "ifsc",
                "message": "ifsc must match the 11-character IFSC format (e.g., ABCD0001234).",
            }
        )

    payment_instructions = _optional_string(data, "paymentInstructions", errors, max_len=2000) or ""

    if errors:
        raise ValidationError("Invalid payment verification payload.", errors)

    return {
        "supplierId": supplier_id,
        "invoiceNumber": invoice_number,
        "amount": round(amount, 2),
        "currency": currency,
        "beneficiaryName": beneficiary_name,
        "accountNumber": account_number,
        "ifsc": ifsc,
        "paymentInstructions": payment_instructions,
    }


def validate_pagination(query_params: dict[str, list[str]]) -> tuple[int, int]:
    """Parse and clamp limit/offset query parameters safely."""
    limit = 50
    offset = 0
    errors: list[dict[str, str]] = []

    if "limit" in query_params and query_params["limit"]:
        try:
            limit = int(query_params["limit"][0])
            if limit < 1 or limit > 100:
                raise ValueError
        except ValueError:
            errors.append({"field": "limit", "message": "limit must be an integer between 1 and 100."})

    if "offset" in query_params and query_params["offset"]:
        try:
            offset = int(query_params["offset"][0])
            if offset < 0:
                raise ValueError
        except ValueError:
            errors.append({"field": "offset", "message": "offset must be a non-negative integer."})

    if errors:
        raise ValidationError("Invalid pagination parameters.", errors)

    return limit, offset


def validate_status_filter(status_value: str | None) -> str | None:
    """Validate optional payment status filter query param."""
    if not status_value:
        return None
    normalized = status_value.strip().upper()
    if normalized not in VALID_PAYMENT_STATUSES:
        raise ValidationError(
            "Invalid status filter.",
            [
                {
                    "field": "status",
                    "message": f"status must be one of: {', '.join(sorted(VALID_PAYMENT_STATUSES))}.",
                }
            ],
        )
    return normalized
