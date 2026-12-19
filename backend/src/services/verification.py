"""Payment verification workflow combining deterministic checks with Member 3's AI risk engine.

CRITICAL SECURITY RULES:
- A bank account mismatch or other critical verified-detail mismatch must NEVER be
  overridden by the AI model.
- AI cannot independently authorize a payment.
- Full bank account numbers are never sent to AI or logged.
- Matching bank details alone are never treated as proof that an invoice is authentic.
- Suspicious bank-detail changes require independent verification via a previously trusted
  contact channel.
- Risk scores are application indicators (0-100), NOT scientifically calibrated probabilities.
"""

from __future__ import annotations

import math
import uuid
from typing import Any

from services.database import (
    get_payment_context,
    get_supplier_by_id,
    save_payment_verification,
)
from utils.security import (
    hash_account_number,
    mask_account_number,
    normalize_account_number,
    normalize_ifsc,
    normalize_name,
    safe_log,
    sanitize_for_ai,
)

RISK_SCORE_DISCLAIMER = (
    "Application risk indicator (0-100), not a scientifically calibrated probability."
)
AUTHENTICITY_NOTE = (
    "Matching bank details do not prove that an invoice is authentic. "
    "PayeeGuard AI never executes payments."
)
HOLD_AND_VERIFY_RECOMMENDATION = (
    "Hold payment and independently verify the supplier details through a "
    "previously trusted contact channel."
)
MANUAL_REVIEW_RECOMMENDATION = (
    "Keep payment on hold pending manual verification against trusted supplier records."
)
STANDARD_PROCEED_NOTE = (
    "Registered bank details match. Confirm invoice authenticity, goods/services "
    "receipt, and internal approval before paying."
)


def _clamp_score(value: Any, default: float = 0.0, low: float = 0.0, high: float = 100.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    numeric = float(value)
    if not math.isfinite(numeric):
        return default
    return max(low, min(high, numeric))


def _run_deterministic_checks(
    registered_supplier: dict[str, Any] | None,
    payment_request: dict[str, Any],
    payment_context: dict[str, Any],
) -> dict[str, Any]:
    flags: list[str] = []
    score = 0.0
    score_floor = 0.0
    critical_mismatch = False
    account_mismatch = False
    ifsc_mismatch = False
    beneficiary_mismatch = False
    supplier_missing = False
    supplier_unverified = False

    if registered_supplier is None:
        supplier_missing = True
        flags.append("Supplier not found in trusted registry")
        score += 55
        score_floor = max(score_floor, 65)
    else:
        if not bool(registered_supplier.get("is_verified", False)):
            supplier_unverified = True
            flags.append("Supplier bank details are not yet verified")
            score += 45
            score_floor = max(score_floor, 60)

        reg_beneficiary = normalize_name(str(registered_supplier.get("beneficiary_name") or ""))
        sub_beneficiary = normalize_name(str(payment_request.get("beneficiaryName") or ""))
        if reg_beneficiary != sub_beneficiary:
            beneficiary_mismatch = True
            critical_mismatch = True
            flags.append("Beneficiary name mismatch")
            score += 35
            score_floor = max(score_floor, 60)

        reg_account = normalize_account_number(str(registered_supplier.get("account_number") or ""))
        sub_account = normalize_account_number(str(payment_request.get("accountNumber") or ""))
        if reg_account != sub_account:
            account_mismatch = True
            critical_mismatch = True
            flags.append("Bank account number mismatch")
            score += 60
            score_floor = max(score_floor, 75)

        reg_ifsc = normalize_ifsc(str(registered_supplier.get("ifsc") or ""))
        sub_ifsc = normalize_ifsc(str(payment_request.get("ifsc") or ""))
        if reg_ifsc != sub_ifsc:
            ifsc_mismatch = True
            critical_mismatch = True
            flags.append("IFSC code mismatch")
            score += 45
            score_floor = max(score_floor, 70)

        if account_mismatch and (ifsc_mismatch or beneficiary_mismatch):
            score_floor = max(score_floor, 90)

    if payment_context.get("isDuplicateInvoice"):
        flags.append("Duplicate invoice number detected for this supplier")
        score += 25
        score_floor = max(score_floor, 50)

    safe_history_count = int(payment_context.get("safeHistoryCount") or 0)
    avg_safe_amount = float(payment_context.get("averageSafeAmount") or 0.0)
    submitted_amount = float(payment_request.get("amount") or 0.0)
    if safe_history_count >= 3 and avg_safe_amount > 0 and submitted_amount > avg_safe_amount * 3.0:
        flags.append("Unusually high payment amount compared to supplier history")
        score += 15
        score_floor = max(score_floor, 40)

    return {
        "flags": flags,
        "baseScore": min(100.0, score),
        "scoreFloor": min(100.0, score_floor),
        "criticalMismatch": critical_mismatch,
        "accountMismatch": account_mismatch,
        "ifscMismatch": ifsc_mismatch,
        "beneficiaryMismatch": beneficiary_mismatch,
        "supplierMissing": supplier_missing,
        "supplierUnverified": supplier_unverified,
        "hasWarningFlags": len(flags) > 0,
    }


def _normalize_ai_result(raw_result: Any) -> dict[str, Any]:
    """Accept camelCase or snake_case keys from Member 3's risk_engine module."""
    if not isinstance(raw_result, dict):
        raise ValueError("AI risk engine returned a non-dict response.")

    explanation = (
        raw_result.get("aiExplanation")
        or raw_result.get("ai_explanation")
        or raw_result.get("explanation")
        or ""
    )
    if not isinstance(explanation, str):
        explanation = str(explanation)

    raw_indicators = (
        raw_result.get("contextualRiskIndicators")
        or raw_result.get("contextual_risk_indicators")
        or raw_result.get("riskIndicators")
        or raw_result.get("indicators")
        or []
    )
    if isinstance(raw_indicators, list):
        indicators = [str(item).strip() for item in raw_indicators if str(item).strip()]
    else:
        indicators = []

    raw_contribution = raw_result.get("riskContribution")
    if raw_contribution is None:
        raw_contribution = raw_result.get("risk_contribution")

    raw_ai_score = raw_result.get("aiRiskScore")
    if raw_ai_score is None:
        raw_ai_score = raw_result.get("ai_risk_score")
    if raw_ai_score is None:
        raw_ai_score = raw_result.get("riskScore")
    if raw_ai_score is None:
        raw_ai_score = raw_result.get("risk_score")

    recommendation = (
        raw_result.get("recommendedAction")
        or raw_result.get("recommended_action")
        or raw_result.get("recommendation")
        or ""
    )
    if not isinstance(recommendation, str):
        recommendation = str(recommendation)

    return {
        "aiExplanation": explanation.strip(),
        "contextualRiskIndicators": indicators,
        "riskContribution": (
            _clamp_score(raw_contribution, default=0.0, low=0.0, high=40.0)
            if raw_contribution is not None
            else None
        ),
        "aiRiskScore": (
            _clamp_score(raw_ai_score, default=0.0, low=0.0, high=100.0)
            if raw_ai_score is not None
            else None
        ),
        "recommendedAction": recommendation.strip(),
    }


async def _invoke_ai_risk_engine(
    registered_supplier: dict[str, Any] | None,
    payment_request: dict[str, Any],
    deterministic_flags: list[str],
    env: Any,
) -> tuple[str, dict[str, Any]]:
    """Safely invoke Member 3's src/services/risk_engine.py without duplicating AI logic."""
    try:
        from services.risk_engine import analyze_payment  # type: ignore[import-not-found]
    except ImportError:
        safe_log(
            "WARN",
            "AI risk_engine module is not installed yet; falling back to conservative hold status.",
        )
        return "unavailable", {
            "aiExplanation": (
                "AI risk analysis module is currently unavailable. "
                "Deterministic verification checks were applied."
            ),
            "contextualRiskIndicators": [],
            "riskContribution": None,
            "aiRiskScore": None,
            "recommendedAction": "",
        }

    payment_request_for_ai = {
        key: value for key, value in payment_request.items() if key != "paymentInstructions"
    }
    sanitized_supplier, sanitized_payment = sanitize_for_ai(
        registered_supplier,
        payment_request_for_ai,
    )

    try:
        raw_result = await analyze_payment(
            registered_supplier=sanitized_supplier,
            payment_request=sanitized_payment,
            deterministic_flags=list(deterministic_flags),
            env=env,
        )
        return "ok", _normalize_ai_result(raw_result)
    except Exception as exc:
        safe_log(
            "ERROR",
            "AI risk_engine invocation failed",
            supplierId=payment_request.get("supplierId"),
            errorType=type(exc).__name__,
        )
        return "error", {
            "aiExplanation": (
                "AI risk analysis encountered an error. "
                "Deterministic verification checks were applied conservatively."
            ),
            "contextualRiskIndicators": [],
            "riskContribution": None,
            "aiRiskScore": None,
            "recommendedAction": "",
        }


def _combine_assessment(
    deterministic: dict[str, Any],
    ai_status: str,
    ai_result: dict[str, Any],
) -> dict[str, Any]:
    """Merge deterministic findings with AI analysis while enforcing non-overrideable rules."""
    base_score = float(deterministic["baseScore"])
    score_floor = float(deterministic["scoreFloor"])
    combined_score = base_score

    if ai_result["riskContribution"] is not None:
        combined_score = base_score + float(ai_result["riskContribution"])
    elif ai_result["aiRiskScore"] is not None:
        ai_score = float(ai_result["aiRiskScore"])
        # AI can raise risk significantly, but deterministic baseline always holds floor.
        blended = (0.6 * base_score) + (0.4 * ai_score)
        combined_score = max(base_score, blended)

    # Critical mismatches and registry issues can never be lowered below their safety floor.
    final_score = int(round(max(score_floor, min(100.0, combined_score))))

    flags = list(deterministic["flags"])
    contextual_indicators = list(ai_result["contextualRiskIndicators"])

    critical_mismatch = bool(deterministic["criticalMismatch"])
    supplier_missing = bool(deterministic["supplierMissing"])
    supplier_unverified = bool(deterministic["supplierUnverified"])
    has_warning_flags = bool(deterministic["hasWarningFlags"])
    ai_ok = ai_status == "ok"

    # Determine final status conservatively.
    if critical_mismatch:
        if final_score >= 85 or (
            deterministic["accountMismatch"]
            and (deterministic["ifscMismatch"] or deterministic["beneficiaryMismatch"])
        ):
            status = "HIGH_RISK"
        else:
            status = "SUSPICIOUS"
        requires_verification = True
    elif supplier_missing or supplier_unverified:
        status = "HIGH_RISK" if final_score >= 85 else "PENDING_VERIFICATION"
        requires_verification = True
    elif final_score >= 85:
        status = "HIGH_RISK"
        requires_verification = True
    elif final_score >= 45 or has_warning_flags:
        status = "SUSPICIOUS" if final_score >= 45 else "PENDING_VERIFICATION"
        requires_verification = True
    elif not ai_ok:
        # Fail-safe: do not mark SAFE when AI contextual analysis did not run.
        status = "PENDING_VERIFICATION"
        requires_verification = True
    elif final_score >= 30 or len(contextual_indicators) > 0:
        status = "PENDING_VERIFICATION"
        requires_verification = True
    else:
        status = "SAFE"
        requires_verification = False

    # Enforce safe recommendation whenever verification is required (AI cannot override hold).
    ai_rec = ai_result["recommendedAction"]
    if critical_mismatch:
        recommendation = HOLD_AND_VERIFY_RECOMMENDATION
    elif supplier_missing or supplier_unverified:
        recommendation = MANUAL_REVIEW_RECOMMENDATION
    elif requires_verification:
        recommendation = HOLD_AND_VERIFY_RECOMMENDATION if status in {"SUSPICIOUS", "HIGH_RISK"} else MANUAL_REVIEW_RECOMMENDATION
    else:
        recommendation = ai_rec or STANDARD_PROCEED_NOTE

    ai_explanation = ai_result["aiExplanation"]
    if not ai_explanation:
        if critical_mismatch:
            ai_explanation = (
                "The payment request contains critical mismatches against the trusted "
                "supplier record."
            )
        elif has_warning_flags:
            ai_explanation = (
                "Warning indicators were detected during supplier payment verification."
            )
        else:
            ai_explanation = (
                "Submitted bank details match the registered supplier record. "
                "Always confirm invoice authenticity separately."
            )

    return {
        "status": status,
        "riskScore": final_score,
        "flags": flags,
        "contextualRiskIndicators": contextual_indicators,
        "aiExplanation": ai_explanation,
        "recommendation": recommendation,
        "requiresVerification": requires_verification,
        "aiModuleStatus": ai_status,
    }


async def verify_payment_request(env: Any, payment_request: dict[str, Any]) -> dict[str, Any]:
    """Execute the full 8-step payment verification workflow and store the audit record."""
    supplier_id = payment_request["supplierId"]
    invoice_number = payment_request["invoiceNumber"]

    # Step 2: Retrieve previously verified supplier bank details and context from MySQL.
    registered_supplier = await get_supplier_by_id(env, supplier_id)
    payment_context = await get_payment_context(env, supplier_id, invoice_number)

    # Steps 3 & 4: Deterministic comparisons and warning flags.
    deterministic = _run_deterministic_checks(
        registered_supplier,
        payment_request,
        payment_context,
    )

    # Step 5: Call Member 3's AI risk analysis module with minimized/sanitized inputs.
    ai_status, ai_result = await _invoke_ai_risk_engine(
        registered_supplier=registered_supplier,
        payment_request=payment_request,
        deterministic_flags=deterministic["flags"],
        env=env,
    )

    # Step 6: Combine deterministic findings and AI analysis with non-overrideable rules.
    assessment = _combine_assessment(deterministic, ai_status, ai_result)

    # Step 7: Store verification result in MySQL (masked account number + hash only).
    verification_id = f"PAY-{uuid.uuid4().hex[:12].upper()}"
    masked_account = mask_account_number(payment_request["accountNumber"])
    account_hash = hash_account_number(payment_request["accountNumber"])

    record = {
        "id": verification_id,
        "supplierId": supplier_id,
        "registeredSupplierId": registered_supplier["id"] if registered_supplier else None,
        "invoiceNumber": invoice_number,
        "amount": payment_request["amount"],
        "currency": payment_request["currency"],
        "submittedBeneficiaryName": payment_request["beneficiaryName"],
        "submittedAccountNumberMasked": masked_account,
        "submittedAccountHash": account_hash,
        "submittedIfsc": payment_request["ifsc"],
        "paymentInstructions": "",
        "status": assessment["status"],
        "riskScore": assessment["riskScore"],
        "flags": assessment["flags"],
        "contextualRiskIndicators": assessment["contextualRiskIndicators"],
        "aiExplanation": assessment["aiExplanation"],
        "recommendation": assessment["recommendation"],
        "requiresVerification": assessment["requiresVerification"],
        "aiModuleStatus": assessment["aiModuleStatus"],
        "verificationNote": AUTHENTICITY_NOTE,
    }

    stored_row = await save_payment_verification(env, record)

    safe_log(
        "INFO",
        "Payment verification completed",
        verificationId=verification_id,
        supplierId=supplier_id,
        status=assessment["status"],
        riskScore=assessment["riskScore"],
        requiresVerification=assessment["requiresVerification"],
        aiModuleStatus=assessment["aiModuleStatus"],
    )

    # Step 8: Return structured JSON response matching the API contract.
    created_at = stored_row.get("created_at") if stored_row else None
    return {
        "verificationId": verification_id,
        "supplierId": supplier_id,
        "invoiceNumber": invoice_number,
        "amount": float(payment_request["amount"]),
        "currency": payment_request["currency"],
        "beneficiaryName": payment_request["beneficiaryName"],
        "accountNumberMasked": masked_account,
        "ifsc": payment_request["ifsc"],
        "status": assessment["status"],
        "riskScore": assessment["riskScore"],
        "riskScoreDisclaimer": RISK_SCORE_DISCLAIMER,
        "flags": assessment["flags"],
        "contextualRiskIndicators": assessment["contextualRiskIndicators"],
        "aiExplanation": assessment["aiExplanation"],
        "recommendation": assessment["recommendation"],
        "requiresVerification": assessment["requiresVerification"],
        "aiModuleStatus": assessment["aiModuleStatus"],
        "verificationNote": AUTHENTICITY_NOTE,
        "createdAt": created_at.isoformat() if hasattr(created_at, "isoformat") else created_at,
    }
