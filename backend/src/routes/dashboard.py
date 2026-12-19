"""Route handler for /api/dashboard/stats endpoint."""

from __future__ import annotations

from typing import Any

from services.database import get_dashboard_stats
from services.verification import RISK_SCORE_DISCLAIMER
from utils.http import json_response


async def handle_dashboard_stats(env: Any, cors_origin: str):
    """GET /api/dashboard/stats - Retrieve dashboard verification statistics."""
    stats = await get_dashboard_stats(env)
    stats["riskScoreDisclaimer"] = RISK_SCORE_DISCLAIMER
    return json_response(stats, status=200, cors_origin=cors_origin)
