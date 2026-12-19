"""HTTP response, CORS, and JSON body parsing helpers for Cloudflare Python Workers."""

from __future__ import annotations

import json
from datetime import date, datetime
from decimal import Decimal
from typing import Any

try:
    from workers import Response
except ImportError:  # pragma: no cover - local unit tests outside Workers runtime
    class Response:  # type: ignore[no-redef]
        def __init__(self, body: str = "", status: int = 200, headers: dict[str, str] | None = None):
            self.body = body
            self.status = status
            self.headers = headers or {}

_MAX_BODY_BYTES = 65_536


class RequestParseError(Exception):
    """Raised when an incoming HTTP body cannot be parsed as a JSON object."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


def _json_default(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    raise TypeError(f"Object of type {type(value).__name__} is not JSON serializable")


def resolve_cors_origin(request: Any, env: Any) -> str:
    """Resolve Access-Control-Allow-Origin from ALLOWED_ORIGINS env var."""
    allowed_raw = getattr(env, "ALLOWED_ORIGINS", "*") if env is not None else "*"
    if not allowed_raw or str(allowed_raw).strip() == "*":
        return "*"
    allowed = [origin.strip() for origin in str(allowed_raw).split(",") if origin.strip()]
    request_origin = ""
    if request is not None and hasattr(request, "headers"):
        request_origin = request.headers.get("origin") or request.headers.get("Origin") or ""
    if request_origin and request_origin in allowed:
        return request_origin
    return allowed[0] if allowed else "*"


def cors_headers(origin: str = "*") -> dict[str, str]:
    return {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400",
    }


def json_response(
    payload: Any,
    status: int = 200,
    cors_origin: str = "*",
) -> Response:
    """Serialize payload to JSON with standard security and CORS headers."""
    body = json.dumps(payload, default=_json_default)
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        **cors_headers(cors_origin),
    }
    return Response(body, status=status, headers=headers)


def error_response(
    code: str,
    message: str,
    status: int = 400,
    details: list[dict[str, str]] | None = None,
    cors_origin: str = "*",
) -> Response:
    """Return a consistent structured JSON error response."""
    error_body: dict[str, Any] = {
        "code": code,
        "message": message,
    }
    if details:
        error_body["details"] = details
    return json_response({"error": error_body}, status=status, cors_origin=cors_origin)


def options_response(cors_origin: str = "*") -> Response:
    """Handle CORS preflight OPTIONS requests."""
    return Response("", status=204, headers=cors_headers(cors_origin))


async def read_json_body(request: Any) -> dict[str, Any]:
    """Read and parse a JSON object body with size protection."""
    try:
        raw_text = await request.text()
    except Exception as exc:
        raise RequestParseError("Unable to read request body.", status=400) from exc

    if raw_text is None or not str(raw_text).strip():
        raise RequestParseError("Request body cannot be empty.", status=400)

    if len(str(raw_text).encode("utf-8")) > _MAX_BODY_BYTES:
        raise RequestParseError("Request body exceeds maximum allowed size (64 KB).", status=413)

    try:
        parsed = json.loads(raw_text)
    except json.JSONDecodeError as exc:
        raise RequestParseError("Request body must contain valid JSON.", status=400) from exc

    if not isinstance(parsed, dict):
        raise RequestParseError("Request body must be a JSON object.", status=400)

    return parsed
