"""Route handlers for /api/suppliers endpoints."""

from __future__ import annotations

from typing import Any

from services.database import (
    DuplicateResourceError,
    create_supplier,
    get_supplier_by_id,
    list_suppliers_page,
    serialize_supplier_public,
)
from utils.http import RequestParseError, error_response, json_response, read_json_body
from utils.security import safe_log, verify_bearer_authorization
from utils.validation import (
    ValidationError,
    validate_pagination,
    validate_supplier_id,
    validate_supplier_payload,
)


async def handle_create_supplier(request: Any, env: Any, cors_origin: str):
    """POST /api/suppliers - Admin-only registration of an unverified supplier."""
    admin_token = getattr(env, "SUPPLIER_ADMIN_TOKEN", None)
    if not isinstance(admin_token, str) or not admin_token.strip():
        return error_response(
            "AUTH_CONFIGURATION_ERROR",
            "Supplier registration authentication is not configured.",
            status=503,
            cors_origin=cors_origin,
        )
    if not verify_bearer_authorization(request, admin_token):
        return error_response(
            "UNAUTHORIZED",
            "Administrator authorization is required.",
            status=401,
            cors_origin=cors_origin,
        )

    try:
        body = await read_json_body(request)
        validated = validate_supplier_payload(body)
        row = await create_supplier(env, validated)
    except RequestParseError as exc:
        return error_response("INVALID_REQUEST", exc.message, status=exc.status, cors_origin=cors_origin)
    except ValidationError as exc:
        return error_response(
            "VALIDATION_ERROR",
            exc.message,
            status=400,
            details=exc.details,
            cors_origin=cors_origin,
        )
    except DuplicateResourceError as exc:
        return error_response("CONFLICT", str(exc), status=409, cors_origin=cors_origin)

    safe_log("INFO", "Registered supplier pending verification", supplierId=validated["id"])
    return json_response(serialize_supplier_public(row), status=201, cors_origin=cors_origin)


async def handle_list_suppliers(query_params: dict[str, list[str]], env: Any, cors_origin: str):
    """GET /api/suppliers - Retrieve all registered suppliers (account numbers masked)."""
    try:
        limit, offset = validate_pagination(query_params)
        rows, total = await list_suppliers_page(env, limit=limit, offset=offset)
    except ValidationError as exc:
        return error_response(
            "VALIDATION_ERROR",
            exc.message,
            status=400,
            details=exc.details,
            cors_origin=cors_origin,
        )

    suppliers = [serialize_supplier_public(row) for row in rows]
    return json_response(
        {
            "suppliers": suppliers,
            "count": len(suppliers),
            "total": total,
            "limit": limit,
            "offset": offset,
        },
        status=200,
        cors_origin=cors_origin,
    )


async def handle_get_supplier(supplier_id: str, env: Any, cors_origin: str):
    """GET /api/suppliers/{id} - Retrieve a single registered supplier (account number masked)."""
    try:
        clean_id = validate_supplier_id(supplier_id)
        row = await get_supplier_by_id(env, clean_id)
    except ValidationError as exc:
        return error_response(
            "VALIDATION_ERROR",
            exc.message,
            status=400,
            details=exc.details,
            cors_origin=cors_origin,
        )

    if row is None:
        return error_response(
            "NOT_FOUND",
            f"Supplier '{clean_id}' was not found.",
            status=404,
            cors_origin=cors_origin,
        )

    return json_response(serialize_supplier_public(row), status=200, cors_origin=cors_origin)
