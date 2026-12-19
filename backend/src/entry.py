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
from utils.http import error_response, json_response, options_response, resolve_cors_origin
from utils.security import safe_log

_SUPPLIER_ID_PATH_RE = re.compile(r"^/api/suppliers/([^/]+)$")


async def route_request(request: Any, env: Any):
    """Pure async router shared by WorkerEntrypoint.fetch and local unit tests."""
    cors_origin = resolve_cors_origin(request, env)
    method = str(getattr(request, "method", "GET")).upper()
    parsed = urlparse(str(getattr(request, "url", "/")))
    path = parsed.path.rstrip("/") or "/"
    query_params = parse_qs(parsed.query)

    if method == "OPTIONS":
        return options_response(cors_origin=cors_origin)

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
