"""Route handlers for /api/payments endpoints."""

from __future__ import annotations

from typing import Any

from services.database import list_payments_page, serialize_payment_public
from services.verification import RISK_SCORE_DISCLAIMER, verify_payment_request
from utils.http import RequestParseError, error_response, json_response, read_json_body
from utils.validation import (
    ValidationError,
    validate_pagination,
    validate_payment_verify_payload,
    validate_status_filter,
    validate_supplier_id,
)


async def handle_verify_payment(request: Any, env: Any, cors_origin: str):
    """POST /api/payments/verify - Validate, verify, analyze, store, and return risk assessment."""
    try:
        body = await read_json_body(request)
        validated = validate_payment_verify_payload(body)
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

    result = await verify_payment_request(env, validated)
    return json_response(result, status=200, cors_origin=cors_origin)


async def handle_list_payments(query_params: dict[str, list[str]], env: Any, cors_origin: str):
    """GET /api/payments - Retrieve payment verification history."""
    try:
        limit, offset = validate_pagination(query_params)
        raw_status = query_params.get("status", [None])[0]
        status_filter = validate_status_filter(raw_status)
        raw_supplier_id = query_params.get("supplierId", [None])[0]
        supplier_filter = validate_supplier_id(raw_supplier_id) if raw_supplier_id else None
        rows, total = await list_payments_page(
            env,
            limit=limit,
            offset=offset,
            status=status_filter,
            supplier_id=supplier_filter,
        )
    except ValidationError as exc:
        return error_response(
            "VALIDATION_ERROR",
            exc.message,
            status=400,
            details=exc.details,
            cors_origin=cors_origin,
        )

    payments = [serialize_payment_public(row) for row in rows]
    return json_response(
        {
            "payments": payments,
            "count": len(payments),
            "total": total,
            "limit": limit,
            "offset": offset,
            "riskScoreDisclaimer": RISK_SCORE_DISCLAIMER,
        },
        status=200,
        cors_origin=cors_origin,
    )
