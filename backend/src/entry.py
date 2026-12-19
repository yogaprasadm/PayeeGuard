"""Cloudflare Python Worker entrypoint for PayeeGuard AI Backend."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

try:
    from workers import WorkerEntrypoint
except ImportError:  # pragma: no cover - allows importing/testing outside Workers runtime
    class WorkerEntrypoint:  # type: ignore[no-redef]
        def __init__(self, ctx: Any = None, env: Any = None):
            self.ctx = ctx
            self.env = env

from routes.dashboard import handle_dashboard_stats
from routes.payments import handle_list_payments, handle_verify_payment
from routes.suppliers import (
    handle_create_supplier,
    handle_get_supplier,
    handle_list_suppliers,
)
from services.database import DatabaseConfigError, DatabaseError
from utils.http import (
    RequestParseError,
    error_response,
    json_response,
    options_response,
    read_json_body,
    resolve_cors_origin,
)
from utils.security import (
    AUTH_TOKEN_TTL_SECONDS,
    AuthConfigurationError,
    create_auth_token,
    get_auth_token_secret,
    safe_log,
    validate_demo_credentials,
    verify_auth_token,
)

_SUPPLIER_ID_PATH_RE = re.compile(r"^/api/suppliers/([^/]+)$")
_AUTH_LOGIN_PATH = "/api/auth/login"


def _is_public_request(method: str, path: str) -> bool:
    return (
        method == "OPTIONS"
        or (method == "GET" and path in {"/", "/api/health"})
        or (method == "POST" and path == _AUTH_LOGIN_PATH)
    )


def _requires_authentication(method: str, path: str) -> bool:
    if _is_public_request(method, path):
        return False
    return path.startswith("/api/") or path in {"/", "/api/health", _AUTH_LOGIN_PATH}


async def _handle_auth_login(request: Any, env: Any, cors_origin: str):
    try:
        body = await read_json_body(request)
    except RequestParseError as exc:
        return error_response("INVALID_REQUEST", exc.message, status=exc.status, cors_origin=cors_origin)

    username = body.get("username")
    password = body.get("password")
    if not isinstance(username, str) or not isinstance(password, str) or len(username) > 256 or len(password) > 1024:
        return error_response(
            "INVALID_CREDENTIALS",
            "Invalid username or password.",
            status=401,
            cors_origin=cors_origin,
        )

    try:
        token_secret = get_auth_token_secret(env)
        credentials_valid = validate_demo_credentials(username, password, env)
    except AuthConfigurationError:
        return error_response(
            "AUTH_CONFIGURATION_ERROR",
            "Authentication service is not configured.",
            status=503,
            cors_origin=cors_origin,
        )

    if not credentials_valid:
        return error_response(
            "INVALID_CREDENTIALS",
            "Invalid username or password.",
            status=401,
            cors_origin=cors_origin,
        )

    token = create_auth_token(username, token_secret)
    return json_response(
        {"accessToken": token, "tokenType": "Bearer", "expiresIn": AUTH_TOKEN_TTL_SECONDS},
        status=200,
        cors_origin=cors_origin,
    )


async def route_request(request: Any, env: Any):
    """Pure async router shared by WorkerEntrypoint.fetch and local unit tests."""
    cors_origin = resolve_cors_origin(request, env)
    method = str(getattr(request, "method", "GET")).upper()
    parsed = urlparse(str(getattr(request, "url", "/")))
    path = parsed.path.rstrip("/") or "/"
    query_params = parse_qs(parsed.query)

    if method == "OPTIONS":
        return options_response(cors_origin=cors_origin)

    if _requires_authentication(method, path):
        try:
            token_secret = get_auth_token_secret(env)
        except AuthConfigurationError:
            return error_response(
                "AUTH_CONFIGURATION_ERROR",
                "Authentication service is not configured.",
                status=503,
                cors_origin=cors_origin,
            )

        headers = getattr(request, "headers", None)
        authorization = ""
        if headers is not None and hasattr(headers, "get"):
            authorization = headers.get("Authorization") or headers.get("authorization") or ""
        auth_parts = str(authorization).split()
        if len(auth_parts) != 2 or auth_parts[0].lower() != "bearer":
            return error_response(
                "UNAUTHORIZED",
                "Authentication required.",
                status=401,
                cors_origin=cors_origin,
            )
        if verify_auth_token(auth_parts[1], token_secret) is None:
            return error_response(
                "UNAUTHORIZED",
                "Authentication required.",
                status=401,
                cors_origin=cors_origin,
            )

    try:
        # Health / service metadata endpoint
        if path in {"/", "/api/health"}:
            if method != "GET":
                return error_response(
                    "METHOD_NOT_ALLOWED",
                    f"Method {method} is not allowed on {path}.",
                    status=405,
                    cors_origin=cors_origin,
                )
            return json_response(
                {
                    "service": "PayeeGuard AI Backend",
                    "status": "ok",
                    "note": "PayeeGuard AI verifies supplier payment requests and never executes payments.",
                },
                status=200,
                cors_origin=cors_origin,
            )

        if path == _AUTH_LOGIN_PATH:
            if method != "POST":
                return error_response(
                    "METHOD_NOT_ALLOWED",
                    f"Method {method} is not allowed on {path}.",
                    status=405,
                    cors_origin=cors_origin,
                )
            return await _handle_auth_login(request, env, cors_origin)

        # /api/suppliers
        if path == "/api/suppliers":
            if method == "POST":
                return await handle_create_supplier(request, env, cors_origin)
            if method == "GET":
                return await handle_list_suppliers(query_params, env, cors_origin)
            return error_response(
                "METHOD_NOT_ALLOWED",
                f"Method {method} is not allowed on /api/suppliers.",
                status=405,
                cors_origin=cors_origin,
            )

        # /api/suppliers/{id}
        match = _SUPPLIER_ID_PATH_RE.match(path)
        if match:
            if method == "GET":
                supplier_id = unquote(match.group(1))
                return await handle_get_supplier(supplier_id, env, cors_origin)
            return error_response(
                "METHOD_NOT_ALLOWED",
                f"Method {method} is not allowed on /api/suppliers/{{id}}.",
                status=405,
                cors_origin=cors_origin,
            )

        # /api/payments/verify
        if path == "/api/payments/verify":
            if method == "POST":
                return await handle_verify_payment(request, env, cors_origin)
            return error_response(
                "METHOD_NOT_ALLOWED",
                f"Method {method} is not allowed on /api/payments/verify.",
                status=405,
                cors_origin=cors_origin,
            )

        # /api/payments
        if path == "/api/payments":
            if method == "GET":
                return await handle_list_payments(query_params, env, cors_origin)
            return error_response(
                "METHOD_NOT_ALLOWED",
                f"Method {method} is not allowed on /api/payments.",
                status=405,
                cors_origin=cors_origin,
            )

        # /api/dashboard/stats
        if path == "/api/dashboard/stats":
            if method == "GET":
                return await handle_dashboard_stats(env, cors_origin)
            return error_response(
                "METHOD_NOT_ALLOWED",
                f"Method {method} is not allowed on /api/dashboard/stats.",
                status=405,
                cors_origin=cors_origin,
            )

        return error_response(
            "NOT_FOUND",
            f"Route '{path}' was not found.",
            status=404,
            cors_origin=cors_origin,
        )

    except DatabaseConfigError as exc:
        safe_log("ERROR", "Database configuration error", path=path, errorType=type(exc).__name__)
        return error_response(
            "DATABASE_CONFIG_ERROR",
            str(exc),
            status=503,
            cors_origin=cors_origin,
        )
    except DatabaseError as exc:
        safe_log("ERROR", "Database operation failed", path=path, errorType=type(exc).__name__)
        return error_response(
            "DATABASE_ERROR",
            str(exc),
            status=500,
            cors_origin=cors_origin,
        )
    except Exception as exc:
        safe_log("ERROR", "Unhandled server error", path=path, method=method, errorType=type(exc).__name__)
        return error_response(
            "INTERNAL_ERROR",
            "An unexpected error occurred while processing the request.",
            status=500,
            cors_origin=cors_origin,
        )


class Default(WorkerEntrypoint):
    async def fetch(self, request):
        return await route_request(request, self.env)
