"""Security helpers for masking, normalization, AI payload minimization, and safe logging."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import re
import time
from typing import Any

_ACCOUNT_LIKE_SEQUENCE_RE = re.compile(r"(?<!\w)\d(?:[ \t-]*\d){5,}(?!\w)")
AUTH_TOKEN_ISSUER = "payeeguard-ai"
AUTH_TOKEN_AUDIENCE = "payeeguard-api"
AUTH_TOKEN_TTL_SECONDS = 30 * 60
_AUTH_TOKEN_SECRET_MIN_BYTES = 32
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


class AuthConfigurationError(Exception):
    """Raised when required authentication secrets are not configured safely."""


def get_auth_token_secret(env: Any) -> str:
    secret = getattr(env, "AUTH_TOKEN_SECRET", None) if env is not None else None
    secret_bytes = _auth_secret_bytes(secret)
    if len(secret_bytes) < _AUTH_TOKEN_SECRET_MIN_BYTES:
        raise AuthConfigurationError("Authentication is not configured.")
    return secret


def validate_demo_credentials(username: str, password: str, env: Any) -> bool:
    expected_username = getattr(env, "DEMO_USERNAME", None) if env is not None else None
    expected_password = getattr(env, "DEMO_PASSWORD", None) if env is not None else None
    if not isinstance(expected_username, str) or not expected_username:
        raise AuthConfigurationError("Authentication is not configured.")
    if not isinstance(expected_password, str) or not expected_password:
        raise AuthConfigurationError("Authentication is not configured.")
    if not isinstance(username, str) or not isinstance(password, str):
        return False
    try:
        username_bytes = username.encode("utf-8")
        password_bytes = password.encode("utf-8")
        expected_username_bytes = expected_username.encode("utf-8")
        expected_password_bytes = expected_password.encode("utf-8")
    except UnicodeEncodeError:
        return False

    username_matches = hmac.compare_digest(username_bytes, expected_username_bytes)
    password_matches = hmac.compare_digest(password_bytes, expected_password_bytes)
    return bool(username_matches & password_matches)


def _auth_secret_bytes(secret: Any) -> bytes:
    if not isinstance(secret, str) or not secret:
        raise AuthConfigurationError("Authentication is not configured.")
    try:
        return secret.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise AuthConfigurationError("Authentication is not configured.") from exc


def _base64url_encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _base64url_decode(value: str) -> bytes:
    if not value or re.fullmatch(r"[A-Za-z0-9_-]+", value) is None:
        raise ValueError("Invalid token encoding.")
    padded = value + ("=" * (-len(value) % 4))
    decoded = base64.b64decode(padded.encode("ascii"), altchars=b"-_", validate=True)
    if _base64url_encode(decoded) != value:
        raise ValueError("Invalid token encoding.")
    return decoded


def create_auth_token(subject: str, secret: str, *, now: int | None = None) -> str:
    secret_bytes = _auth_secret_bytes(secret)
    if len(secret_bytes) < _AUTH_TOKEN_SECRET_MIN_BYTES:
        raise AuthConfigurationError("Authentication is not configured.")
    if not isinstance(subject, str) or not subject or len(subject) > 128:
        raise ValueError("Invalid token subject.")

    issued_at = int(time.time()) if now is None else int(now)
    header = {"alg": "HS256", "typ": "JWT"}
    claims = {
        "sub": subject,
        "iat": issued_at,
        "exp": issued_at + AUTH_TOKEN_TTL_SECONDS,
        "iss": AUTH_TOKEN_ISSUER,
        "aud": AUTH_TOKEN_AUDIENCE,
    }
    encoded_header = _base64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    encoded_claims = _base64url_encode(
        json.dumps(claims, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{encoded_header}.{encoded_claims}".encode("ascii")
    signature = hmac.new(secret_bytes, signing_input, hashlib.sha256).digest()
    return f"{encoded_header}.{encoded_claims}.{_base64url_encode(signature)}"


def verify_auth_token(
    token: str,
    secret: str,
    *,
    now: int | None = None,
) -> dict[str, Any] | None:
    secret_bytes = _auth_secret_bytes(secret)
    if len(secret_bytes) < _AUTH_TOKEN_SECRET_MIN_BYTES:
        raise AuthConfigurationError("Authentication is not configured.")
    if not isinstance(token, str) or len(token) > 4096:
        return None

    parts = token.split(".")
    if len(parts) != 3:
        return None

    try:
        header = json.loads(_base64url_decode(parts[0]).decode("utf-8"))
        if header != {"alg": "HS256", "typ": "JWT"}:
            return None
        signature = _base64url_decode(parts[2])
        if len(signature) != hashlib.sha256().digest_size:
            return None
        signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
        expected_signature = hmac.new(secret_bytes, signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(signature, expected_signature):
            return None

        claims = json.loads(_base64url_decode(parts[1]).decode("utf-8"))
    except (ValueError, TypeError, UnicodeDecodeError, binascii.Error):
        return None

    if not isinstance(claims, dict) or set(claims) != {"sub", "iat", "exp", "iss", "aud"}:
        return None
    if not isinstance(claims["sub"], str) or not claims["sub"] or len(claims["sub"]) > 128:
        return None
    if type(claims["iat"]) is not int or type(claims["exp"]) is not int:
        return None
    current_time = int(time.time()) if now is None else int(now)
    if claims["iat"] > current_time or claims["exp"] <= current_time:
        return None
    if claims["exp"] <= claims["iat"] or claims["exp"] - claims["iat"] > AUTH_TOKEN_TTL_SECONDS:
        return None
    if claims["iss"] != AUTH_TOKEN_ISSUER or claims["aud"] != AUTH_TOKEN_AUDIENCE:
        return None
    return claims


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


def verify_bearer_authorization(request: Any, expected_token: Any) -> bool:
    """Constant-time verify an Authorization: Bearer token without logging it."""
    if (
        not isinstance(expected_token, str)
        or not expected_token
        or expected_token != expected_token.strip()
        or any(character.isspace() for character in expected_token)
    ):
        return False

    headers = getattr(request, "headers", None)
    if headers is None:
        return False

    try:
        authorization = headers.get("Authorization")
    except (AttributeError, TypeError):
        authorization = None

    if authorization is None and hasattr(headers, "items"):
        try:
            authorization = next(
                (
                    value
                    for name, value in headers.items()
                    if str(name).casefold() == "authorization"
                ),
                None,
            )
        except (AttributeError, TypeError):
            authorization = None

    if not isinstance(authorization, str):
        return False

    parts = authorization.split()
    if len(parts) != 2 or parts[0].casefold() != "bearer":
        return False

    return hmac.compare_digest(
        parts[1].encode("utf-8"),
        expected_token.encode("utf-8"),
    )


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
