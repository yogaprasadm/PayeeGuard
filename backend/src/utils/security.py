"""Security helpers for masking, normalization, AI payload minimization, and safe logging."""

from __future__ import annotations

import hashlib
import json
import re
from typing import Any

_ACCOUNT_LIKE_SEQUENCE_RE = re.compile(r"(?<!\w)\d(?:[ \t-]*\d){5,}(?!\w)")
_SENSITIVE_KEY_TOKENS = (
    "account",
    "password",
    "passwd",
    "secret",
    "token",
    "connection",
    "credential",
    "authorization",
    "cookie",
    "ifsc",
)


def normalize_account_number(value: str) -> str:
    """Strip spaces/hyphens and uppercase for deterministic comparison."""
    return re.sub(r"[\s\-]+", "", value).upper()


def normalize_ifsc(value: str) -> str:
    """Strip whitespace and uppercase IFSC code."""
    return re.sub(r"\s+", "", value).upper()


def normalize_name(value: str) -> str:
    """Collapse internal whitespace and case-fold for comparison."""
    return re.sub(r"\s+", " ", value).strip().casefold()


def mask_account_number(value: str | None) -> str:
    """Mask a bank account number, revealing at most the last 4 characters."""
    if not value:
        return "****"
    normalized = normalize_account_number(str(value))
    if len(normalized) <= 4:
        return "*" * max(4, len(normalized))
    return ("*" * (len(normalized) - 4)) + normalized[-4:]


def get_account_last4(value: str) -> str:
    """Return the last 4 characters of a normalized account number."""
    normalized = normalize_account_number(value)
    return normalized[-4:] if len(normalized) >= 4 else normalized.rjust(4, "*")


def hash_account_number(value: str) -> str:
    """Return a SHA-256 hex digest of a normalized account number."""
    normalized = normalize_account_number(value)
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def redact_sensitive_text(text: str) -> str:
    """Mask account-like digit sequences in free-text log messages."""
    def _mask_match(match: re.Match[str]) -> str:
        digits = re.sub(r"[\s-]", "", match.group(0))
        return ("*" * (len(digits) - 4)) + digits[-4:]

    return _ACCOUNT_LIKE_SEQUENCE_RE.sub(_mask_match, text)


def _redact_value(key: str, value: Any) -> Any:
    key_lower = key.lower()
    if any(token in key_lower for token in _SENSITIVE_KEY_TOKENS):
        if "masked" in key_lower or "last4" in key_lower:
            return value
        if "account" in key_lower and isinstance(value, str):
            return mask_account_number(value)
        return "[REDACTED]"
    if isinstance(value, dict):
        return {k: _redact_value(str(k), v) for k, v in value.items()}
    if isinstance(value, list):
        return [_redact_value(key, item) for item in value]
    if isinstance(value, str):
        return redact_sensitive_text(value)
    return value


def safe_log(level: str, message: str, **context: Any) -> None:
    """Emit a structured JSON log entry with sensitive fields and account numbers redacted."""
    entry: dict[str, Any] = {
        "level": level.upper(),
        "message": redact_sensitive_text(message),
    }
    if context:
        entry["context"] = {k: _redact_value(k, v) for k, v in context.items()}
    print(json.dumps(entry, default=str))


def sanitize_for_ai(
    registered_supplier: dict[str, Any] | None,
    payment_request: dict[str, Any],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Minimize data sent to the AI module (never pass full bank account numbers or raw PII)."""
    sanitized_supplier: dict[str, Any] = {}
    if registered_supplier:
        account_masked = registered_supplier.get("accountNumberMasked") or mask_account_number(
            registered_supplier.get("account_number")
        )
        sanitized_supplier = {
            "id": registered_supplier.get("id"),
            "name": registered_supplier.get("name"),
            "beneficiaryName": registered_supplier.get("beneficiary_name"),
            "accountNumberMasked": account_masked,
            "accountLast4": registered_supplier.get("account_number_last4") or account_masked[-4:],
            "ifsc": registered_supplier.get("ifsc"),
            "bankName": registered_supplier.get("bank_name"),
            "isVerified": bool(registered_supplier.get("is_verified", False)),
        }

    sanitized_payment = {
        "supplierId": payment_request.get("supplierId"),
        "invoiceNumber": payment_request.get("invoiceNumber"),
        "amount": float(payment_request.get("amount", 0)),
        "currency": payment_request.get("currency", "INR"),
        "beneficiaryName": payment_request.get("beneficiaryName"),
        "accountNumberMasked": mask_account_number(payment_request.get("accountNumber")),
        "accountLast4": get_account_last4(payment_request.get("accountNumber", "")),
        "ifsc": payment_request.get("ifsc"),
        "paymentInstructions": payment_request.get("paymentInstructions", ""),
    }

    return sanitized_supplier, sanitized_payment
