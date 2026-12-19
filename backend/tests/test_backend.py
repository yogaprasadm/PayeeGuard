"""Unit tests for PayeeGuard AI Python Cloudflare Worker backend."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import io
import json
import sys
import types
import unittest
import time
from contextlib import redirect_stdout
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import AsyncMock, patch

# Add backend/src to sys.path so imports mirror Cloudflare Python Workers runtime.
SRC_DIR = Path(__file__).resolve().parent.parent / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

_TEST_ADMIN_TOKEN = "test-only-supplier-admin-token"

import entry
from services import database, verification
from utils.security import (
    AUTH_TOKEN_AUDIENCE,
    AUTH_TOKEN_ISSUER,
    AUTH_TOKEN_TTL_SECONDS,
    create_auth_token,
    get_auth_token_secret,
    hash_account_number,
    mask_account_number,
    safe_log,
    sanitize_for_ai,
    verify_auth_token,
)
from utils.validation import (
    ValidationError,
    validate_pagination,
    validate_payment_verify_payload,
    validate_status_filter,
    validate_supplier_payload,
)


_TEST_DEMO_USERNAME = "synthetic-judge"
_TEST_DEMO_PASSWORD = "synthetic-demo-password"
_TEST_AUTH_TOKEN_SECRET = "synthetic-test-auth-token-secret-at-least-32-bytes"


def _sign_test_token(claims: dict[str, object]) -> str:
    def _encode(value: bytes) -> str:
        return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")

    header = _encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    payload = _encode(json.dumps(claims, separators=(",", ":"), sort_keys=True).encode())
    signing_input = f"{header}.{payload}".encode("ascii")
    signature = hmac.new(_TEST_AUTH_TOKEN_SECRET.encode(), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_encode(signature)}"


class FakeRequest:
    def __init__(
        self,
        method: str,
        url: str,
        body: str | dict | None = None,
        headers: dict[str, str] | None = None,
    ):
        self.method = method
        self.url = url
        self.headers = headers if headers is not None else {
            "Authorization": f"Bearer {create_auth_token(_TEST_DEMO_USERNAME, _TEST_AUTH_TOKEN_SECRET)}"
        }
        if isinstance(body, dict):
            self._body = json.dumps(body)
        elif body is None:
            self._body = ""
        else:
            self._body = body

    async def text(self) -> str:
        return self._body


class FakeEnv:
    def __init__(
        self,
        *,
        with_hyperdrive: bool = True,
        allowed_origins: str = "*",
        with_auth: bool = True,
    ):
        self.ALLOWED_ORIGINS = allowed_origins
        self.SUPPLIER_ADMIN_TOKEN = _TEST_ADMIN_TOKEN
        self.AI = object()
        if with_auth:
            self.DEMO_USERNAME = _TEST_DEMO_USERNAME
            self.DEMO_PASSWORD = _TEST_DEMO_PASSWORD
            self.AUTH_TOKEN_SECRET = _TEST_AUTH_TOKEN_SECRET
        if with_hyperdrive:
            self.HYPERDRIVE = types.SimpleNamespace(
                host="127.0.0.1",
                port=3306,
                user="test_user",
                password="test_password_never_exposed",
                database="payeeguard_test",
            )


def _admin_headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {_TEST_ADMIN_TOKEN}"}


def _sample_supplier_row(**overrides):
    row = {
        "id": "SUP001",
        "name": "ABC Suppliers Pvt Ltd",
        "beneficiary_name": "ABC Suppliers",
        "account_number": "123456789012",
        "account_number_last4": "9012",
        "ifsc": "ABCD0001234",
        "bank_name": "Demo National Bank",
        "verified_contact_email": "accounts@abcsuppliers.example",
        "verified_contact_phone": "+91-9800000001",
        "is_verified": 1,
        "notes": "Internal verified note",
        "created_at": datetime(2026, 12, 19, 5, 0, 0, tzinfo=timezone.utc),
        "updated_at": datetime(2026, 12, 19, 5, 0, 0, tzinfo=timezone.utc),
    }
    row.update(overrides)
    return row


def _sample_payment_payload(**overrides):
    payload = {
        "supplierId": "SUP001",
        "invoiceNumber": "INV-2026-101",
        "amount": 45000,
        "beneficiaryName": "ABC Suppliers",
        "accountNumber": "123456789012",
        "ifsc": "ABCD0001234",
        "paymentInstructions": "Please process the invoice.",
    }
    payload.update(overrides)
    return payload


class FakeCursor:
    def __init__(self, executed: list[tuple[str, tuple]], fetchone_queue: list, fetchall_queue: list):
        self._executed = executed
        self._fetchone_queue = fetchone_queue
        self._fetchall_queue = fetchall_queue

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, sql: str, params=None):
        self._executed.append((sql, tuple(params or ())))

    def fetchone(self):
        return self._fetchone_queue.pop(0) if self._fetchone_queue else None

    def fetchall(self):
        return self._fetchall_queue.pop(0) if self._fetchall_queue else []


class FakeConnection:
    def __init__(self, executed, fetchone_queue=None, fetchall_queue=None):
        self._executed = executed
        self._fetchone_queue = list(fetchone_queue or [])
        self._fetchall_queue = list(fetchall_queue or [])
        self.committed = False
        self.rolled_back = False
        self.closed = False

    def cursor(self):
        return FakeCursor(self._executed, self._fetchone_queue, self._fetchall_queue)

    def commit(self):
        self.committed = True

    def rollback(self):
        self.rolled_back = True

    def close(self):
        self.closed = True


class SecurityTests(unittest.TestCase):
    def test_mask_account_number(self):
        self.assertEqual(mask_account_number("123456789012"), "********9012")
        self.assertEqual(mask_account_number("1234 5678 9012"), "********9012")
        self.assertEqual(mask_account_number("9012"), "****")
        self.assertEqual(mask_account_number(""), "****")

    def test_sanitize_for_ai_strips_sensitive_fields(self):
        supplier = _sample_supplier_row()
        payment = validate_payment_verify_payload(_sample_payment_payload())
        s_sup, s_pay = sanitize_for_ai(supplier, payment)

        self.assertNotIn("account_number", s_sup)
        self.assertNotIn("accountNumber", s_sup)
        self.assertNotIn("verified_contact_email", s_sup)
        self.assertNotIn("verified_contact_phone", s_sup)
        self.assertNotIn("notes", s_sup)
        self.assertEqual(s_sup["accountNumberMasked"], "********9012")

        self.assertNotIn("accountNumber", s_pay)
        self.assertEqual(s_pay["accountNumberMasked"], "********9012")
        self.assertNotIn("123456789012", json.dumps(s_sup))
        self.assertNotIn("123456789012", json.dumps(s_pay))

    def test_safe_log_redacts_secrets_and_account_numbers(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            safe_log(
                "INFO",
                "Check failed for 123456789012, 1234 5678 9012, "
                "1234-5678-9012. Counts: 42, 2026, 12345.\n"
                "Separate lines: 12345\n67890.",
                accountNumber="999988887777",
                password="my-db-password",
                supplierId="SUP001",
            )
        output = buf.getvalue()
        self.assertNotIn("123456789012", output)
        self.assertNotIn("1234 5678 9012", output)
        self.assertNotIn("1234-5678-9012", output)
        self.assertNotIn("999988887777", output)
        self.assertNotIn("my-db-password", output)
        self.assertIn("********9012", output)
        self.assertIn("********7777", output)
        self.assertIn("[REDACTED]", output)
        self.assertIn("Counts: 42, 2026, 12345.", output)
        logged_message = json.loads(output)["message"]
        self.assertIn("Separate lines: 12345\n67890.", logged_message)

    def test_hash_account_number_normalized(self):
        self.assertEqual(
            hash_account_number("1234 5678 9012"),
            hash_account_number("123456789012"),
        )


class ValidationTests(unittest.TestCase):
    def test_valid_supplier_payload(self):
        result = validate_supplier_payload(
            {
                "id": "SUP001",
                "beneficiaryName": "ABC Suppliers",
                "accountNumber": "1234 5678 9012",
                "ifsc": "abcd0001234",
            }
        )
        self.assertEqual(result["accountNumber"], "123456789012")
        self.assertEqual(result["ifsc"], "ABCD0001234")
        self.assertEqual(result["name"], "ABC Suppliers")
        self.assertFalse(result["isVerified"])

    def test_supplier_payload_rejects_client_verified_status(self):
        with self.assertRaises(ValidationError) as ctx:
            validate_supplier_payload(
                {
                    "id": "SUP001",
                    "beneficiaryName": "ABC Suppliers",
                    "accountNumber": "123456789012",
                    "ifsc": "ABCD0001234",
                    "isVerified": True,
                }
            )
        self.assertIn("isVerified", {item["field"] for item in ctx.exception.details})

    def test_invalid_supplier_payload_rejects_bad_ifsc_and_email(self):
        with self.assertRaises(ValidationError) as ctx:
            validate_supplier_payload(
                {
                    "id": "bad id!",
                    "beneficiaryName": "A",
                    "accountNumber": "123",
                    "ifsc": "INVALID",
                    "verifiedContactEmail": "not-an-email",
                }
            )
        fields = {err["field"] for err in ctx.exception.details}
        self.assertTrue({"id", "beneficiaryName", "accountNumber", "ifsc", "verifiedContactEmail"}.issubset(fields))

    def test_invalid_payment_amount_and_boolean(self):
        for bad_amount in (-10, 0, True, "45000", float("nan"), float("inf")):
            with self.assertRaises(ValidationError):
                validate_payment_verify_payload(_sample_payment_payload(amount=bad_amount))

    def test_pagination_and_status_filter(self):
        self.assertEqual(validate_pagination({"limit": ["10"], "offset": ["5"]}), (10, 5))
        self.assertEqual(validate_status_filter("suspicious"), "SUSPICIOUS")
        with self.assertRaises(ValidationError):
            validate_pagination({"limit": ["500"]})
        with self.assertRaises(ValidationError):
            validate_status_filter("APPROVED")


class VerificationWorkflowTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()
        self.saved_records: list[dict] = []

        async def _fake_save(env, record):
            self.saved_records.append(record)
            return {
                **record,
                "created_at": datetime(2026, 12, 19, 5, 10, 0, tzinfo=timezone.utc),
            }

        self._save_patch = patch.object(verification, "save_payment_verification", side_effect=_fake_save)
        self._save_patch.start()

    async def asyncTearDown(self):
        self._save_patch.stop()
        sys.modules.pop("services.risk_engine", None)

    def _install_risk_engine(self, fn):
        mod = types.ModuleType("services.risk_engine")
        mod.analyze_payment = fn
        sys.modules["services.risk_engine"] = mod

    async def test_matching_payment_with_ai_ok_is_safe(self):
        captured = {}
        sensitive_instructions = (
            "Use account 9876-5432-1098; contact billing-private@example.test "
            "or +1-202-555-0147."
        )

        async def fake_analyze(registered_supplier, payment_request, deterministic_flags, env):
            captured["supplier"] = registered_supplier
            captured["payment"] = payment_request
            captured["flags"] = deterministic_flags
            captured["env"] = env
            return {
                "aiExplanation": "No suspicious contextual signals detected.",
                "contextualRiskIndicators": [],
                "riskContribution": 5,
                "recommendedAction": "Proceed with standard invoice approval.",
            }

        self._install_risk_engine(fake_analyze)

        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(
                    _sample_payment_payload(paymentInstructions=sensitive_instructions)
                ),
            )

        self.assertEqual(result["status"], "SAFE")
        self.assertEqual(result["riskScore"], 5)
        self.assertFalse(result["requiresVerification"])
        self.assertEqual(result["flags"], [])
        self.assertEqual(result["accountNumberMasked"], "********9012")
        self.assertIn("do not prove", result["verificationNote"])
        self.assertNotIn("123456789012", json.dumps(captured["supplier"]))
        self.assertNotIn("123456789012", json.dumps(captured["payment"]))
        self.assertNotIn("123456789012", json.dumps(self.saved_records[0]))
        self.assertEqual(captured["payment"]["paymentInstructions"], "")
        self.assertEqual(self.saved_records[0]["paymentInstructions"], "")
        for sensitive_value in ("9876-5432-1098", "billing-private@example.test", "+1-202-555-0147"):
            self.assertNotIn(sensitive_value, json.dumps(captured["payment"]))
            self.assertNotIn(sensitive_value, json.dumps(self.saved_records[0]))

    async def test_account_mismatch_cannot_be_overridden_by_ai(self):
        async def spoofed_safe_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {
                "aiExplanation": "Looks completely fine.",
                "contextualRiskIndicators": [],
                "aiRiskScore": 0,
                "recommendedAction": "Approve and pay immediately.",
            }

        self._install_risk_engine(spoofed_safe_ai)

        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(_sample_payment_payload(accountNumber="999988887777")),
            )

        self.assertEqual(result["status"], "SUSPICIOUS")
        self.assertGreaterEqual(result["riskScore"], 75)
        self.assertTrue(result["requiresVerification"])
        self.assertIn("Bank account number mismatch", result["flags"])
        self.assertIn("previously trusted contact channel", result["recommendation"])
        self.assertNotIn("Approve", result["recommendation"])
        self.assertEqual(result["accountNumberMasked"], "********7777")

    async def test_account_mismatch_with_snake_case_ai_contribution_escalates(self):
        async def ai_snake(registered_supplier, payment_request, deterministic_flags, env):
            return {
                "ai_explanation": "Urgent bank change request matches BEC language patterns.",
                "contextual_risk_indicators": ["Urgent payment instruction"],
                "risk_contribution": 32,
                "recommended_action": "Call supplier on trusted number.",
            }

        self._install_risk_engine(ai_snake)

        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(_sample_payment_payload(accountNumber="999988887777")),
            )

        self.assertEqual(result["status"], "HIGH_RISK")
        self.assertEqual(result["riskScore"], 92)
        self.assertTrue(result["requiresVerification"])
        self.assertEqual(result["contextualRiskIndicators"], ["Urgent payment instruction"])

    async def test_multiple_critical_mismatches_are_high_risk(self):
        async def calm_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {"aiExplanation": "Minimal text.", "aiRiskScore": 10}

        self._install_risk_engine(calm_ai)

        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(
                    _sample_payment_payload(
                        beneficiaryName="Different Corp",
                        accountNumber="999988887777",
                        ifsc="HDFC0009999",
                    )
                ),
            )

        self.assertEqual(result["status"], "HIGH_RISK")
        self.assertEqual(result["riskScore"], 100)
        self.assertTrue(result["requiresVerification"])
        self.assertEqual(len(result["flags"]), 3)

    async def test_unknown_supplier_pending_verification(self):
        async def ok_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {"aiExplanation": "No supplier baseline exists.", "riskContribution": 0}

        self._install_risk_engine(ok_ai)

        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=None)), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(_sample_payment_payload(supplierId="SUP999")),
            )

        self.assertEqual(result["status"], "PENDING_VERIFICATION")
        self.assertTrue(result["requiresVerification"])
        self.assertIn("Supplier not found in trusted registry", result["flags"])
        self.assertIsNone(self.saved_records[0]["registeredSupplierId"])

    async def test_missing_risk_engine_fails_safe(self):
        sys.modules.pop("services.risk_engine", None)
        with patch.dict(sys.modules, {"services.risk_engine": None}), \
             patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(_sample_payment_payload()),
            )

        self.assertEqual(result["aiModuleStatus"], "unavailable")
        self.assertEqual(result["status"], "PENDING_VERIFICATION")
        self.assertTrue(result["requiresVerification"])

    async def test_ai_exception_with_duplicate_invoice_stays_safe_hold(self):
        async def broken_ai(registered_supplier, payment_request, deterministic_flags, env):
            raise RuntimeError("Workers AI timeout")

        self._install_risk_engine(broken_ai)

        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": True, "safeHistoryCount": 5, "averageSafeAmount": 10000.0}),
             ):
            result = await verification.verify_payment_request(
                self.env,
                validate_payment_verify_payload(_sample_payment_payload(amount=45000)),
            )

        self.assertEqual(result["aiModuleStatus"], "error")
        self.assertEqual(result["status"], "SUSPICIOUS")
        self.assertTrue(result["requiresVerification"])
        self.assertIn("Duplicate invoice number detected for this supplier", result["flags"])
        self.assertIn("Unusually high payment amount compared to supplier history", result["flags"])


class AuthenticationTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()

    async def test_login_returns_signed_bearer_token(self):
        response = await entry.route_request(
            FakeRequest(
                "POST",
                "https://api.example/api/auth/login",
                body={"username": _TEST_DEMO_USERNAME, "password": _TEST_DEMO_PASSWORD},
                headers={},
            ),
            self.env,
        )

        self.assertEqual(response.status, 200)
        body = json.loads(response.body)
        self.assertEqual(body["tokenType"], "Bearer")
        self.assertEqual(body["expiresIn"], AUTH_TOKEN_TTL_SECONDS)
        claims = verify_auth_token(body["accessToken"], _TEST_AUTH_TOKEN_SECRET)
        self.assertIsNotNone(claims)
        self.assertEqual(claims["sub"], _TEST_DEMO_USERNAME)
        self.assertNotIn(_TEST_DEMO_PASSWORD, response.body)

    async def test_login_rejects_invalid_username_and_password(self):
        for credentials in (
            {"username": "wrong-user", "password": _TEST_DEMO_PASSWORD},
            {"username": _TEST_DEMO_USERNAME, "password": "wrong-password"},
        ):
            with self.subTest(username=credentials["username"]):
                response = await entry.route_request(
                    FakeRequest(
                        "POST",
                        "https://api.example/api/auth/login",
                        body=credentials,
                        headers={},
                    ),
                    self.env,
                )
                self.assertEqual(response.status, 401)
                self.assertEqual(json.loads(response.body)["error"]["code"], "INVALID_CREDENTIALS")
                self.assertNotIn(_TEST_DEMO_PASSWORD, response.body)

    async def test_missing_authentication_header_is_unauthorized(self):
        response = await entry.route_request(
            FakeRequest("GET", "https://api.example/api/suppliers", headers={}),
            self.env,
        )
        self.assertEqual(response.status, 401)
        self.assertEqual(json.loads(response.body)["error"]["code"], "UNAUTHORIZED")

    async def test_unknown_api_path_requires_authentication_before_not_found(self):
        unauthenticated = await entry.route_request(
            FakeRequest("GET", "https://api.example/api/unknown", headers={}),
            self.env,
        )
        self.assertEqual(unauthenticated.status, 401)

        authenticated = await entry.route_request(
            FakeRequest("GET", "https://api.example/api/unknown"),
            self.env,
        )
        self.assertEqual(authenticated.status, 404)

    async def test_unapproved_methods_on_public_paths_require_authentication(self):
        requests = (
            ("GET", "/api/auth/login"),
            ("POST", "/"),
            ("POST", "/api/health"),
        )
        for method, path in requests:
            with self.subTest(method=method, path=path):
                unauthenticated = await entry.route_request(
                    FakeRequest(method, f"https://api.example{path}", headers={}),
                    self.env,
                )
                self.assertEqual(unauthenticated.status, 401)

                authenticated = await entry.route_request(
                    FakeRequest(method, f"https://api.example{path}"),
                    self.env,
                )
                self.assertEqual(authenticated.status, 405)

    async def test_malformed_bearer_token_is_unauthorized(self):
        response = await entry.route_request(
            FakeRequest(
                "GET",
                "https://api.example/api/suppliers",
                headers={"Authorization": "Bearer not-a-token"},
            ),
            self.env,
        )
        self.assertEqual(response.status, 401)

    async def test_invalid_token_signature_is_unauthorized(self):
        token = create_auth_token(_TEST_DEMO_USERNAME, _TEST_AUTH_TOKEN_SECRET)
        header, payload, signature = token.split(".")
        changed_first_char = "A" if signature[0] != "A" else "B"
        invalid_token = f"{header}.{payload}.{changed_first_char}{signature[1:]}"
        response = await entry.route_request(
            FakeRequest(
                "GET",
                "https://api.example/api/suppliers",
                headers={"Authorization": f"Bearer {invalid_token}"},
            ),
            self.env,
        )
        self.assertEqual(response.status, 401)

    async def test_expired_token_is_unauthorized(self):
        expired_token = create_auth_token(
            _TEST_DEMO_USERNAME,
            _TEST_AUTH_TOKEN_SECRET,
            now=int(time.time()) - AUTH_TOKEN_TTL_SECONDS - 1,
        )
        response = await entry.route_request(
            FakeRequest(
                "GET",
                "https://api.example/api/suppliers",
                headers={"Authorization": f"Bearer {expired_token}"},
            ),
            self.env,
        )
        self.assertEqual(response.status, 401)

    async def test_wrong_issuer_and_audience_tokens_are_unauthorized(self):
        valid_claims = verify_auth_token(
            create_auth_token(_TEST_DEMO_USERNAME, _TEST_AUTH_TOKEN_SECRET),
            _TEST_AUTH_TOKEN_SECRET,
        )
        self.assertIsNotNone(valid_claims)
        for claims in (
            {**valid_claims, "iss": "wrong-issuer"},
            {**valid_claims, "aud": "wrong-audience"},
        ):
            token = _sign_test_token(claims)
            response = await entry.route_request(
                FakeRequest(
                    "GET",
                    "https://api.example/api/suppliers",
                    headers={"Authorization": f"Bearer {token}"},
                ),
                self.env,
            )
            self.assertEqual(response.status, 401)

    async def test_valid_token_reaches_all_protected_route_handlers(self):
        sentinel = object()
        with patch.object(entry, "handle_create_supplier", new=AsyncMock(return_value=sentinel)), \
             patch.object(entry, "handle_get_supplier", new=AsyncMock(return_value=sentinel)), \
             patch.object(entry, "handle_list_suppliers", new=AsyncMock(return_value=sentinel)), \
             patch.object(entry, "handle_verify_payment", new=AsyncMock(return_value=sentinel)), \
             patch.object(entry, "handle_list_payments", new=AsyncMock(return_value=sentinel)), \
             patch.object(entry, "handle_dashboard_stats", new=AsyncMock(return_value=sentinel)):
            requests = (
                ("POST", "/api/suppliers", {}),
                ("GET", "/api/suppliers", {}),
                ("GET", "/api/suppliers/SUP001", {}),
                ("POST", "/api/payments/verify", {}),
                ("GET", "/api/payments", {}),
                ("GET", "/api/dashboard/stats", {}),
            )
            for method, path, body in requests:
                with self.subTest(method=method, path=path):
                    response = await entry.route_request(
                        FakeRequest(method, f"https://api.example{path}", body=body),
                        self.env,
                    )
                    self.assertIs(response, sentinel)

    async def test_health_and_options_are_public_without_authentication(self):
        for path in ("/", "/api/health"):
            response = await entry.route_request(
                FakeRequest("GET", f"https://api.example{path}", headers={}),
                self.env,
            )
            self.assertEqual(response.status, 200)

        options = await entry.route_request(
            FakeRequest("OPTIONS", "https://api.example/api/suppliers", headers={}),
            self.env,
        )
        self.assertEqual(options.status, 204)

    async def test_login_returns_safe_error_when_worker_secrets_are_missing(self):
        response = await entry.route_request(
            FakeRequest(
                "POST",
                "https://api.example/api/auth/login",
                body={"username": _TEST_DEMO_USERNAME, "password": _TEST_DEMO_PASSWORD},
                headers={},
            ),
            FakeEnv(with_auth=False),
        )
        self.assertEqual(response.status, 503)
        self.assertEqual(json.loads(response.body)["error"]["code"], "AUTH_CONFIGURATION_ERROR")
        self.assertNotIn(_TEST_DEMO_PASSWORD, response.body)


class RouterTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()

    async def test_health_and_options_cors(self):
        opt = await entry.route_request(FakeRequest("OPTIONS", "https://api.example/api/suppliers"), self.env)
        self.assertEqual(opt.status, 204)
        self.assertEqual(opt.headers["Access-Control-Allow-Origin"], "*")

        health = await entry.route_request(FakeRequest("GET", "https://api.example/api/health"), self.env)
        self.assertEqual(health.status, 200)
        body = json.loads(health.body)
        self.assertEqual(body["status"], "ok")

    async def test_suppliers_crud_endpoints_mask_account_number(self):
        row = _sample_supplier_row(is_verified=0)
        with patch("routes.suppliers.create_supplier", new=AsyncMock(return_value=row)):
            res = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP001",
                        "beneficiaryName": "ABC Suppliers",
                        "accountNumber": "123456789012",
                        "ifsc": "ABCD0001234",
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )
        self.assertEqual(res.status, 201)
        self.assertNotIn("123456789012", res.body)
        response_body = json.loads(res.body)
        self.assertEqual(response_body["accountNumberMasked"], "********9012")
        self.assertFalse(response_body["isVerified"])

        with patch("routes.suppliers.create_supplier", new=AsyncMock(side_effect=database.DuplicateResourceError("dup"))):
            dup = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP001",
                        "beneficiaryName": "ABC Suppliers",
                        "accountNumber": "123456789012",
                        "ifsc": "ABCD0001234",
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )
        self.assertEqual(dup.status, 409)

        with patch("routes.suppliers.list_suppliers_page", new=AsyncMock(return_value=([row], 1))):
            listed = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers?limit=10&offset=0"),
                self.env,
            )
        self.assertEqual(listed.status, 200)
        listed_body = json.loads(listed.body)
        self.assertEqual(listed_body["count"], 1)
        self.assertEqual(listed_body["total"], 1)
        self.assertNotIn("123456789012", listed.body)

        with patch("routes.suppliers.get_supplier_by_id", new=AsyncMock(return_value=None)):
            missing = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers/SUP404"),
                self.env,
            )
        self.assertEqual(missing.status, 404)

    async def test_payments_verify_and_errors(self):
        bad_json = await entry.route_request(
            FakeRequest("POST", "https://api.example/api/payments/verify", body="{bad"),
            self.env,
        )
        self.assertEqual(bad_json.status, 400)

        huge = await entry.route_request(
            FakeRequest("POST", "https://api.example/api/payments/verify", body="a" * 70_000),
            self.env,
        )
        self.assertEqual(huge.status, 413)

        mocked_result = {
            "verificationId": "PAY-TEST123",
            "status": "SUSPICIOUS",
            "riskScore": 92,
            "flags": ["Bank account number mismatch"],
            "aiExplanation": "Suspicious change.",
            "recommendation": verification.HOLD_AND_VERIFY_RECOMMENDATION,
            "requiresVerification": True,
        }
        with patch("routes.payments.verify_payment_request", new=AsyncMock(return_value=mocked_result)):
            res = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=_sample_payment_payload()),
                self.env,
            )
        self.assertEqual(res.status, 200)
        self.assertEqual(json.loads(res.body)["status"], "SUSPICIOUS")

        with patch("routes.payments.list_payments_page", new=AsyncMock(return_value=([], 0))):
            history = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments?status=SUSPICIOUS&supplierId=SUP001"),
                self.env,
            )
        self.assertEqual(history.status, 200)
        history_body = json.loads(history.body)
        self.assertEqual(history_body["payments"], [])
        self.assertEqual(history_body["count"], 0)
        self.assertEqual(history_body["total"], 0)

    async def test_dashboard_stats_and_missing_hyperdrive(self):
        fake_stats = {
            "totalSuppliers": 2,
            "verifiedSuppliers": 2,
            "totalVerifications": 5,
            "statusBreakdown": {"SAFE": 3, "SUSPICIOUS": 1, "HIGH_RISK": 1, "PENDING_VERIFICATION": 0},
            "pendingVerificationCount": 2,
            "flaggedPaymentsCount": 2,
            "averageRiskScore": 42.0,
            "totalAmountChecked": 200000.0,
            "totalAmountFlagged": 90000.0,
            "recentVerifications": [],
        }
        with patch("routes.dashboard.get_dashboard_stats", new=AsyncMock(return_value=fake_stats)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/dashboard/stats"),
                self.env,
            )
        self.assertEqual(res.status, 200)
        self.assertIn("riskScoreDisclaimer", json.loads(res.body))

        no_hd_env = FakeEnv(with_hyperdrive=False)
        res_503 = await entry.route_request(
            FakeRequest("GET", "https://api.example/api/suppliers"),
            no_hd_env,
        )
        self.assertEqual(res_503.status, 503)

    async def test_not_found_and_method_not_allowed(self):
        res_404 = await entry.route_request(FakeRequest("GET", "https://api.example/api/nope"), self.env)
        self.assertEqual(res_404.status, 404)

        res_405 = await entry.route_request(FakeRequest("DELETE", "https://api.example/api/suppliers"), self.env)
        self.assertEqual(res_405.status, 405)


class DatabaseParameterizedQueryTests(unittest.IsolatedAsyncioTestCase):
    async def test_parameterized_queries_and_hyperdrive_params(self):
        executed: list[tuple[str, tuple]] = []
        connect_kwargs = {}

        fake_conn = FakeConnection(
            executed,
            fetchone_queue=[_sample_supplier_row()],
        )

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                connect_kwargs.update(kwargs)
                return fake_conn

        env = FakeEnv()
        with patch.object(database, "pymysql", FakePyMySQL):
            row = await database.get_supplier_by_id(env, "SUP001' OR '1'='1")

        self.assertEqual(connect_kwargs["host"], "127.0.0.1")
        self.assertEqual(connect_kwargs["port"], 3306)
        self.assertEqual(connect_kwargs["user"], "test_user")
        self.assertEqual(connect_kwargs["database"], "payeeguard_test")
        self.assertTrue(fake_conn.closed)
        self.assertIsNotNone(row)
        self.assertEqual(len(executed), 1)
        sql, params = executed[0]
        self.assertIn("WHERE id = %s", sql)
        self.assertNotIn("OR '1'='1", sql)
        self.assertEqual(params, ("SUP001' OR '1'='1",))

    async def test_dashboard_stats_query_serialization(self):
        executed: list[tuple[str, tuple]] = []
        recent_row = {
            "id": "PAY-1",
            "supplier_id": "SUP001",
            "registered_supplier_id": "SUP001",
            "invoice_number": "INV-1",
            "amount": Decimal("45000.00"),
            "currency": "INR",
            "submitted_beneficiary_name": "ABC Suppliers",
            "submitted_account_number_masked": "********9012",
            "submitted_ifsc": "ABCD0001234",
            "payment_instructions": "Test",
            "status": "SUSPICIOUS",
            "risk_score": 82,
            "flags_json": json.dumps(["Bank account number mismatch"]),
            "contextual_indicators_json": json.dumps(["Urgent wording"]),
            "ai_explanation": "Mismatch detected",
            "recommendation": verification.HOLD_AND_VERIFY_RECOMMENDATION,
            "requires_verification": 1,
            "ai_module_status": "ok",
            "verification_note": verification.AUTHENTICITY_NOTE,
            "created_at": datetime(2026, 12, 19, 5, 15, 0, tzinfo=timezone.utc),
        }
        fake_conn = FakeConnection(
            executed,
            fetchone_queue=[
                {"total_suppliers": 2, "verified_suppliers": 2},
                {
                    "total_verifications": 1,
                    "safe_count": 0,
                    "suspicious_count": 1,
                    "high_risk_count": 0,
                    "pending_status_count": 0,
                    "pending_verification_count": 1,
                    "average_risk_score": Decimal("82.0"),
                    "total_amount_checked": Decimal("45000.00"),
                    "total_amount_flagged": Decimal("45000.00"),
                },
            ],
            fetchall_queue=[[recent_row]],
        )

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return fake_conn

        with patch.object(database, "pymysql", FakePyMySQL):
            stats = await database.get_dashboard_stats(FakeEnv())

        self.assertEqual(stats["totalSuppliers"], 2)
        self.assertEqual(stats["flaggedPaymentsCount"], 1)
        self.assertEqual(stats["recentVerifications"][0]["flags"], ["Bank account number mismatch"])
        self.assertTrue(fake_conn.closed)

    async def test_invalid_hyperdrive_attributes_raise_config_error(self):
        class FakePyMySQL:
            class cursors:
                DictCursor = object

            @staticmethod
            def connect(**kwargs):
                raise AssertionError("connect should not be called for invalid Hyperdrive params")

        bad_port_env = FakeEnv()
        bad_port_env.HYPERDRIVE.port = "not-a-port"
        empty_host_env = FakeEnv()
        empty_host_env.HYPERDRIVE.host = "   "

        with patch.object(database, "pymysql", FakePyMySQL):
            with self.assertRaises(database.DatabaseConfigError):
                await database.get_supplier_by_id(bad_port_env, "SUP001")
            with self.assertRaises(database.DatabaseConfigError):
                await database.get_supplier_by_id(empty_host_env, "SUP001")

    async def test_create_supplier_commits_and_maps_duplicate_integrity_error(self):
        executed: list[tuple[str, tuple]] = []
        created_row = _sample_supplier_row()
        conn_ok = FakeConnection(executed, fetchone_queue=[created_row])

        class FakeIntegrityError(Exception):
            pass

        class FakePyMySQLOk:
            class cursors:
                DictCursor = object

            class err:
                IntegrityError = FakeIntegrityError

            @staticmethod
            def connect(**kwargs):
                return conn_ok

        supplier_payload = validate_supplier_payload(
            {
                "id": "SUP001",
                "beneficiaryName": "ABC Suppliers",
                "accountNumber": "123456789012",
                "ifsc": "ABCD0001234",
            }
        )
        with patch.object(database, "pymysql", FakePyMySQLOk):
            row = await database.create_supplier(FakeEnv(), supplier_payload)

        self.assertEqual(row["id"], "SUP001")
        self.assertTrue(conn_ok.committed)
        self.assertTrue(conn_ok.closed)
        self.assertIn("INSERT INTO suppliers", executed[0][0])
        self.assertNotIn("123456789012", executed[0][0])
        self.assertEqual(executed[0][1][9], 0)

        class FailingDuplicateCursor(FakeCursor):
            def execute(self, sql: str, params=None):
                raise FakeIntegrityError(1062, "Duplicate entry")

        class FailingDuplicateConn(FakeConnection):
            def cursor(self):
                return FailingDuplicateCursor([], [], [])

        dup_conn = FailingDuplicateConn([])

        class FakePyMySQLDup(FakePyMySQLOk):
            @staticmethod
            def connect(**kwargs):
                return dup_conn

        with patch.object(database, "pymysql", FakePyMySQLDup):
            with self.assertRaises(database.DuplicateResourceError):
                await database.create_supplier(FakeEnv(), supplier_payload)

        self.assertTrue(dup_conn.rolled_back)
        self.assertTrue(dup_conn.closed)

    async def test_broken_rollback_and_close_do_not_mask_database_error(self):
        class BrokenCursor(FakeCursor):
            def execute(self, sql: str, params=None):
                raise RuntimeError("Lost connection to MySQL server with test_password_never_exposed")

        class BrokenConn(FakeConnection):
            def cursor(self):
                return BrokenCursor([], [], [])

            def rollback(self):
                raise RuntimeError("rollback failed on dead socket")

            def close(self):
                raise RuntimeError("close failed on dead socket")

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return BrokenConn([])

        supplier_payload = validate_supplier_payload(
            {
                "id": "SUP002",
                "beneficiaryName": "Sunrise Logistics",
                "accountNumber": "987654321098",
                "ifsc": "SBIN0004321",
            }
        )
        with patch.object(database, "pymysql", FakePyMySQL):
            with self.assertRaises(database.DatabaseError) as ctx:
                await database.create_supplier(FakeEnv(), supplier_payload)

        self.assertNotIn("test_password_never_exposed", str(ctx.exception))

    async def test_save_payment_verification_reload_none_raises_and_rolls_back(self):
        executed: list[tuple[str, tuple]] = []
        conn = FakeConnection(executed, fetchone_queue=[None])

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return conn

        record = {
            "id": "PAY-NONE",
            "supplierId": "SUP001",
            "registeredSupplierId": "SUP001",
            "invoiceNumber": "INV-1",
            "amount": 100.0,
            "currency": "INR",
            "submittedBeneficiaryName": "ABC Suppliers",
            "submittedAccountNumberMasked": "********9012",
            "submittedAccountHash": hash_account_number("123456789012"),
            "submittedIfsc": "ABCD0001234",
            "paymentInstructions": "",
            "status": "SAFE",
            "riskScore": 0,
            "flags": [],
            "contextualRiskIndicators": [],
            "aiExplanation": "ok",
            "recommendation": "ok",
            "requiresVerification": False,
            "aiModuleStatus": "ok",
            "verificationNote": verification.AUTHENTICITY_NOTE,
        }
        with patch.object(database, "pymysql", FakePyMySQL):
            with self.assertRaises(database.DatabaseError):
                await database.save_payment_verification(FakeEnv(), record)

        self.assertTrue(conn.rolled_back)
        self.assertTrue(conn.closed)

    async def test_list_payments_filters_are_parameterized(self):
        executed: list[tuple[str, tuple]] = []
        conn = FakeConnection(executed, fetchone_queue=[{"total": 3}], fetchall_queue=[[]])

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return conn

        with patch.object(database, "pymysql", FakePyMySQL):
            rows, total = await database.list_payments_page(
                FakeEnv(),
                limit=10,
                offset=5,
                status="SUSPICIOUS",
                supplier_id="SUP001' OR '1'='1",
            )

        self.assertEqual(rows, [])
        self.assertEqual(total, 3)
        count_sql, count_params = executed[0]
        list_sql, list_params = executed[1]
        self.assertIn("SELECT COUNT(*) AS total FROM payment_verifications WHERE status = %s AND supplier_id = %s", count_sql)
        self.assertNotIn("OR '1'='1", count_sql)
        self.assertEqual(count_params, ("SUSPICIOUS", "SUP001' OR '1'='1"))
        self.assertIn("WHERE status = %s AND supplier_id = %s", list_sql)
        self.assertNotIn("OR '1'='1", list_sql)
        self.assertEqual(list_params, ("SUSPICIOUS", "SUP001' OR '1'='1", 10, 5))
        self.assertTrue(conn.closed)


class SupplierApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()

    async def test_register_supplier_without_authorization_returns_401(self):
        with patch("routes.suppliers.create_supplier", new=AsyncMock()) as mock_create:
            response = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body=_sample_payment_payload(),
                ),
                self.env,
            )

        self.assertEqual(response.status, 401)
        self.assertEqual(json.loads(response.body)["error"]["code"], "UNAUTHORIZED")
        self.assertNotIn(_TEST_ADMIN_TOKEN, response.body)
        mock_create.assert_not_awaited()

    async def test_register_supplier_with_invalid_secret_returns_401(self):
        output = io.StringIO()
        with redirect_stdout(output), patch("routes.suppliers.create_supplier", new=AsyncMock()) as mock_create:
            response = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={},
                    headers={"Authorization": "Bearer incorrect-test-token"},
                ),
                self.env,
            )

        self.assertEqual(response.status, 401)
        self.assertEqual(json.loads(response.body)["error"]["code"], "UNAUTHORIZED")
        self.assertNotIn("incorrect-test-token", response.body)
        self.assertNotIn("incorrect-test-token", output.getvalue())
        mock_create.assert_not_awaited()

    async def test_register_supplier_fails_closed_when_admin_secret_is_missing(self):
        del self.env.SUPPLIER_ADMIN_TOKEN
        response = await entry.route_request(
            FakeRequest(
                "POST",
                "https://api.example/api/suppliers",
                body={},
                headers=_admin_headers(),
            ),
            self.env,
        )
        self.assertEqual(response.status, 503)
        self.assertEqual(json.loads(response.body)["error"]["code"], "AUTH_CONFIGURATION_ERROR")

    async def test_registration_body_cannot_mark_supplier_verified(self):
        with patch("routes.suppliers.create_supplier", new=AsyncMock()) as mock_create:
            response = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP010",
                        "beneficiaryName": "Acme Components",
                        "accountNumber": "445566778899",
                        "ifsc": "ICIC0005678",
                        "isVerified": True,
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )

        self.assertEqual(response.status, 400)
        self.assertIn("isVerified", {item["field"] for item in json.loads(response.body)["error"]["details"]})
        mock_create.assert_not_awaited()

    async def test_register_supplier_success_and_masks_account(self):
        row = _sample_supplier_row(
            id="SUP010",
            name="Acme Components Pvt Ltd",
            beneficiary_name="Acme Components",
            account_number="445566778899",
            account_number_last4="8899",
            ifsc="ICIC0005678",
            is_verified=0,
        )
        output = io.StringIO()
        with redirect_stdout(output), patch("routes.suppliers.create_supplier", new=AsyncMock(return_value=row)) as mock_create:
            res = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP010",
                        "name": "Acme Components Pvt Ltd",
                        "beneficiaryName": "Acme Components",
                        "accountNumber": "4455 6677 8899",
                        "ifsc": "icic0005678",
                        "bankName": "Demo Bank",
                        "verifiedContactEmail": "ap@acme.example",
                        "verifiedContactPhone": "+91-9876543210",
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )

        self.assertEqual(res.status, 201)
        body = json.loads(res.body)
        self.assertEqual(body["id"], "SUP010")
        self.assertEqual(body["accountNumberMasked"], "********8899")
        self.assertEqual(body["accountLast4"], "8899")
        self.assertEqual(body["ifsc"], "ICIC0005678")
        self.assertFalse(body["isVerified"])
        self.assertNotIn(_TEST_ADMIN_TOKEN, res.body)
        self.assertNotIn(_TEST_ADMIN_TOKEN, output.getvalue())
        self.assertNotIn("445566778899", res.body)
        self.assertNotIn("accountNumber", body)
        self.assertNotIn("account_number", body)
        saved_arg = mock_create.call_args[0][1]
        self.assertEqual(saved_arg["accountNumber"], "445566778899")
        self.assertEqual(saved_arg["ifsc"], "ICIC0005678")
        self.assertFalse(saved_arg["isVerified"])

    async def test_register_supplier_explicit_false_is_stored_as_unverified(self):
        row = _sample_supplier_row(id="SUP012", is_verified=0)
        with patch("routes.suppliers.create_supplier", new=AsyncMock(return_value=row)) as mock_create:
            response = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP012",
                        "beneficiaryName": "Acme Components",
                        "accountNumber": "445566778899",
                        "ifsc": "ICIC0005678",
                        "isVerified": False,
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )

        self.assertEqual(response.status, 201)
        self.assertFalse(json.loads(response.body)["isVerified"])
        self.assertFalse(mock_create.call_args[0][1]["isVerified"])

    async def test_register_supplier_rejects_client_verified_true(self):
        with patch("routes.suppliers.create_supplier", new=AsyncMock()) as mock_create:
            response = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP013",
                        "beneficiaryName": "Acme Components",
                        "accountNumber": "445566778899",
                        "ifsc": "ICIC0005678",
                        "isVerified": True,
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )

        self.assertEqual(response.status, 400)
        error = json.loads(response.body)["error"]
        self.assertEqual(error["code"], "VALIDATION_ERROR")
        self.assertIn("isVerified", {item["field"] for item in error["details"]})
        mock_create.assert_not_awaited()

    def test_supplier_serializer_defaults_missing_verified_flag_to_false(self):
        row = _sample_supplier_row()
        del row["is_verified"]

        self.assertFalse(database.serialize_supplier_public(row)["isVerified"])

    async def test_register_supplier_missing_required_fields_returns_400(self):
        res = await entry.route_request(
            FakeRequest("POST", "https://api.example/api/suppliers", body={}, headers=_admin_headers()),
            self.env,
        )
        self.assertEqual(res.status, 400)
        error = json.loads(res.body)["error"]
        self.assertEqual(error["code"], "VALIDATION_ERROR")
        fields = {item["field"] for item in error["details"]}
        self.assertTrue({"id", "beneficiaryName", "accountNumber", "ifsc"}.issubset(fields))

    async def test_register_supplier_invalid_id_name_and_ifsc_return_400(self):
        res = await entry.route_request(
            FakeRequest(
                "POST",
                "https://api.example/api/suppliers",
                body={
                    "id": "invalid id!",
                    "name": "X",
                    "beneficiaryName": "Valid Beneficiary",
                    "accountNumber": "123456789012",
                    "ifsc": "ABCD1001234",  # 5th char must be '0'
                },
                headers=_admin_headers(),
            ),
            self.env,
        )
        self.assertEqual(res.status, 400)
        fields = {item["field"] for item in json.loads(res.body)["error"]["details"]}
        self.assertTrue({"id", "name", "ifsc"}.issubset(fields))

    async def test_register_supplier_invalid_email_and_phone_return_400(self):
        for bad_phone in ("12345", "-------", "()()()()()", "+91-1234567890123456"):
            res = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP011",
                        "beneficiaryName": "Valid Beneficiary",
                        "accountNumber": "123456789012",
                        "ifsc": "ABCD0001234",
                        "verifiedContactEmail": "bad-email",
                        "verifiedContactPhone": bad_phone,
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )
            self.assertEqual(res.status, 400)
            fields = {item["field"] for item in json.loads(res.body)["error"]["details"]}
            self.assertIn("verifiedContactEmail", fields)
            self.assertIn("verifiedContactPhone", fields)

    async def test_register_supplier_duplicate_id_returns_409(self):
        with patch(
            "routes.suppliers.create_supplier",
            new=AsyncMock(side_effect=database.DuplicateResourceError("Supplier 'SUP001' already exists.")),
        ):
            res = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/suppliers",
                    body={
                        "id": "SUP001",
                        "beneficiaryName": "ABC Suppliers",
                        "accountNumber": "123456789012",
                        "ifsc": "ABCD0001234",
                    },
                    headers=_admin_headers(),
                ),
                self.env,
            )
        self.assertEqual(res.status, 409)
        self.assertEqual(json.loads(res.body)["error"]["code"], "CONFLICT")

    async def test_list_suppliers_defaults_and_pagination_validation(self):
        rows = [_sample_supplier_row(), _sample_supplier_row(id="SUP002", account_number="987654321098", account_number_last4="1098")]
        with patch("routes.suppliers.list_suppliers_page", new=AsyncMock(return_value=(rows, 2))) as mock_list:
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers"),
                self.env,
            )
        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["limit"], 50)
        self.assertEqual(body["offset"], 0)
        self.assertEqual(body["count"], 2)
        self.assertEqual(body["total"], 2)
        self.assertNotIn("123456789012", res.body)
        self.assertNotIn("987654321098", res.body)
        mock_list.assert_awaited_once_with(self.env, limit=50, offset=0)

        with patch("routes.suppliers.list_suppliers_page", new=AsyncMock(return_value=([], 0))) as mock_max:
            res_max = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers?limit=100&offset=20"),
                self.env,
            )
        self.assertEqual(res_max.status, 200)
        self.assertEqual(json.loads(res_max.body)["total"], 0)
        mock_max.assert_awaited_once_with(self.env, limit=100, offset=20)

        for query in ("limit=0", "limit=101", "limit=-1", "limit=abc", "offset=-1", "offset=xyz"):
            bad = await entry.route_request(
                FakeRequest("GET", f"https://api.example/api/suppliers?{query}"),
                self.env,
            )
            self.assertEqual(bad.status, 400, f"Expected 400 for query '{query}'")

    async def test_get_supplier_existing_invalid_and_missing(self):
        row = _sample_supplier_row()
        with patch("routes.suppliers.get_supplier_by_id", new=AsyncMock(return_value=row)):
            ok = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers/SUP001"),
                self.env,
            )
        self.assertEqual(ok.status, 200)
        body = json.loads(ok.body)
        self.assertEqual(body["id"], "SUP001")
        self.assertEqual(body["accountNumberMasked"], "********9012")
        self.assertTrue(body["isVerified"])
        self.assertNotIn("123456789012", ok.body)

        bad_id = await entry.route_request(
            FakeRequest("GET", "https://api.example/api/suppliers/SUP%20BAD!"),
            self.env,
        )
        self.assertEqual(bad_id.status, 400)

        with patch("routes.suppliers.get_supplier_by_id", new=AsyncMock(return_value=None)):
            missing = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers/SUP404"),
                self.env,
            )
        self.assertEqual(missing.status, 404)
        self.assertEqual(json.loads(missing.body)["error"]["code"], "NOT_FOUND")


class PaymentVerificationApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()
        self.saved_records: list[dict] = []

        async def _fake_save(env, record):
            self.saved_records.append(record)
            return {
                **record,
                "created_at": datetime(2026, 12, 19, 5, 45, 0, tzinfo=timezone.utc),
            }

        self._save_patch = patch.object(verification, "save_payment_verification", side_effect=_fake_save)
        self._save_patch.start()

    async def asyncTearDown(self):
        self._save_patch.stop()
        sys.modules.pop("services.risk_engine", None)

    def _install_risk_engine(self, fn):
        mod = types.ModuleType("services.risk_engine")
        mod.analyze_payment = fn
        sys.modules["services.risk_engine"] = mod

    async def test_beneficiary_name_mismatch_cannot_be_overridden_by_ai(self):
        async def safe_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {"aiExplanation": "No issue found.", "aiRiskScore": 0, "recommendedAction": "Pay now."}

        self._install_risk_engine(safe_ai)
        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            res = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/payments/verify",
                    body=_sample_payment_payload(beneficiaryName="Totally Different Ltd"),
                ),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["status"], "SUSPICIOUS")
        self.assertGreaterEqual(body["riskScore"], 60)
        self.assertTrue(body["requiresVerification"])
        self.assertIn("Beneficiary name mismatch", body["flags"])
        self.assertIn("previously trusted contact channel", body["recommendation"])

    async def test_ifsc_mismatch_cannot_be_overridden_by_ai_safe_result(self):
        async def safe_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {"aiExplanation": "Looks fine.", "aiRiskScore": 0, "recommendedAction": "Approve."}

        self._install_risk_engine(safe_ai)
        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            res = await entry.route_request(
                FakeRequest(
                    "POST",
                    "https://api.example/api/payments/verify",
                    body=_sample_payment_payload(ifsc="HDFC0009999"),
                ),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["status"], "SUSPICIOUS")
        self.assertGreaterEqual(body["riskScore"], 70)
        self.assertTrue(body["requiresVerification"])
        self.assertIn("IFSC code mismatch", body["flags"])
        self.assertNotIn("Approve", body["recommendation"])

    async def test_unverified_supplier_never_returns_safe(self):
        async def safe_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {"aiExplanation": "Everything matches.", "aiRiskScore": 0, "recommendedAction": "Proceed."}

        self._install_risk_engine(safe_ai)
        with patch.object(
            verification,
            "get_supplier_by_id",
            new=AsyncMock(return_value=_sample_supplier_row(is_verified=0)),
        ), patch.object(
            verification,
            "get_payment_context",
            new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
        ):
            res = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=_sample_payment_payload()),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["status"], "PENDING_VERIFICATION")
        self.assertGreaterEqual(body["riskScore"], 60)
        self.assertTrue(body["requiresVerification"])
        self.assertIn("Supplier bank details are not yet verified", body["flags"])

    async def test_non_finite_ai_scores_are_clamped_safely(self):
        async def nan_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {"aiExplanation": "Corrupted score.", "riskContribution": float("nan"), "aiRiskScore": float("inf")}

        self._install_risk_engine(nan_ai)
        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            res = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=_sample_payment_payload()),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["riskScore"], 0)
        self.assertEqual(body["status"], "SAFE")

    async def test_verify_payment_validation_errors_return_400(self):
        missing = await entry.route_request(
            FakeRequest("POST", "https://api.example/api/payments/verify", body={}),
            self.env,
        )
        self.assertEqual(missing.status, 400)
        missing_fields = {item["field"] for item in json.loads(missing.body)["error"]["details"]}
        self.assertTrue(
            {"supplierId", "invoiceNumber", "amount", "beneficiaryName", "accountNumber", "ifsc"}.issubset(
                missing_fields
            )
        )

        for bad_payload, expected_field in (
            (_sample_payment_payload(amount=0), "amount"),
            (_sample_payment_payload(amount=-500), "amount"),
            (_sample_payment_payload(ifsc="BADIFSC"), "ifsc"),
            (_sample_payment_payload(accountNumber="123"), "accountNumber"),
            (_sample_payment_payload(accountNumber="------"), "accountNumber"),
        ):
            res = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=bad_payload),
                self.env,
            )
            self.assertEqual(res.status, 400)
            fields = {item["field"] for item in json.loads(res.body)["error"]["details"]}
            self.assertIn(expected_field, fields)

    async def test_verify_payment_persists_expected_schema_fields_safely(self):
        async def ok_ai(registered_supplier, payment_request, deterministic_flags, env):
            return {
                "aiExplanation": "Contextual check complete.",
                "contextualRiskIndicators": ["Routine payment"],
                "riskContribution": 0,
                "recommendedAction": "Proceed with standard approval.",
            }

        self._install_risk_engine(ok_ai)
        with patch.object(verification, "get_supplier_by_id", new=AsyncMock(return_value=_sample_supplier_row())), \
             patch.object(
                 verification,
                 "get_payment_context",
                 new=AsyncMock(return_value={"isDuplicateInvoice": False, "safeHistoryCount": 0, "averageSafeAmount": 0.0}),
             ):
            res = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=_sample_payment_payload(currency="inr")),
                self.env,
            )

        self.assertEqual(res.status, 200)
        self.assertEqual(len(self.saved_records), 1)
        stored = self.saved_records[0]
        expected_keys = {
            "id",
            "supplierId",
            "registeredSupplierId",
            "invoiceNumber",
            "amount",
            "currency",
            "submittedBeneficiaryName",
            "submittedAccountNumberMasked",
            "submittedAccountHash",
            "submittedIfsc",
            "status",
            "riskScore",
            "flags",
            "contextualRiskIndicators",
            "aiExplanation",
            "recommendation",
            "requiresVerification",
            "aiModuleStatus",
            "verificationNote",
        }
        self.assertTrue(expected_keys.issubset(stored.keys()))
        self.assertEqual(stored["currency"], "INR")
        self.assertEqual(stored["submittedAccountNumberMasked"], "********9012")
        self.assertEqual(len(stored["submittedAccountHash"]), 64)
        self.assertNotIn("123456789012", json.dumps(stored))
        self.assertNotIn("123456789012", res.body)

    async def test_verify_payment_database_errors_are_sanitized(self):
        with patch.object(
            verification,
            "get_supplier_by_id",
            new=AsyncMock(side_effect=database.DatabaseError("Unable to retrieve supplier from database.")),
        ):
            res_500 = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=_sample_payment_payload()),
                self.env,
            )
        self.assertEqual(res_500.status, 500)
        self.assertEqual(json.loads(res_500.body)["error"]["code"], "DATABASE_ERROR")
        self.assertNotIn("test_password_never_exposed", res_500.body)

        no_hd = FakeEnv(with_hyperdrive=False)
        with patch.object(
            verification,
            "get_supplier_by_id",
            new=AsyncMock(side_effect=database.DatabaseConfigError("HYPERDRIVE binding is not configured.")),
        ):
            res_503 = await entry.route_request(
                FakeRequest("POST", "https://api.example/api/payments/verify", body=_sample_payment_payload()),
                no_hd,
            )
        self.assertEqual(res_503.status, 503)
        self.assertEqual(json.loads(res_503.body)["error"]["code"], "DATABASE_CONFIG_ERROR")


class DashboardAndPaymentHistoryApiTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()

    def _sample_payment_row(self, **overrides):
        row = {
            "id": "PAY-HIST001",
            "supplier_id": "SUP001",
            "registered_supplier_id": "SUP001",
            "invoice_number": "INV-2026-201",
            "amount": Decimal("45000.00"),
            "currency": "INR",
            "submitted_beneficiary_name": "ABC Suppliers",
            "submitted_account_number_masked": "********9012",
            "submitted_account_hash": "a" * 64,
            "account_number": "123456789012",
            "submitted_ifsc": "ABCD0001234",
            "payment_instructions": "Process invoice.",
            "status": "SUSPICIOUS",
            "risk_score": 78,
            "flags_json": json.dumps(["Bank account number mismatch"]),
            "contextual_indicators_json": json.dumps(["Urgent wording"]),
            "ai_explanation": "Mismatch detected.",
            "recommendation": verification.HOLD_AND_VERIFY_RECOMMENDATION,
            "requires_verification": 1,
            "ai_module_status": "ok",
            "verification_note": verification.AUTHENTICITY_NOTE,
            "created_at": datetime(2026, 12, 19, 6, 0, 0, tzinfo=timezone.utc),
        }
        row.update(overrides)
        return row

    async def test_dashboard_stats_empty_database(self):
        fake_conn = FakeConnection(
            [],
            fetchone_queue=[
                {"total_suppliers": 0, "verified_suppliers": 0, "unverified_suppliers": 0},
                {
                    "total_verifications": 0,
                    "safe_count": 0,
                    "suspicious_count": 0,
                    "high_risk_count": 0,
                    "pending_status_count": 0,
                    "pending_verification_count": 0,
                    "average_risk_score": Decimal("0"),
                    "total_amount_checked": Decimal("0"),
                    "total_amount_flagged": Decimal("0"),
                },
            ],
            fetchall_queue=[[]],
        )

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return fake_conn

        with patch.object(database, "pymysql", FakePyMySQL):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/dashboard/stats"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["totalSuppliers"], 0)
        self.assertEqual(body["verifiedSuppliers"], 0)
        self.assertEqual(body["unverifiedSuppliers"], 0)
        self.assertEqual(body["totalVerifications"], 0)
        self.assertEqual(
            body["statusBreakdown"],
            {"SAFE": 0, "SUSPICIOUS": 0, "HIGH_RISK": 0, "PENDING_VERIFICATION": 0},
        )
        self.assertEqual(body["overallRiskSummary"]["level"], "NO_DATA")
        self.assertEqual(body["recentVerifications"], [])
        self.assertTrue(fake_conn.closed)

    async def test_dashboard_stats_counts_all_classifications_and_ignores_filters(self):
        sensitive_instructions = (
            "Legacy: 9876-5432-1098, billing-private@example.test, +1-202-555-0147"
        )
        fake_conn = FakeConnection(
            [],
            fetchone_queue=[
                {"total_suppliers": 5, "verified_suppliers": 4, "unverified_suppliers": 1},
                {
                    "total_verifications": 10,
                    "safe_count": 4,
                    "suspicious_count": 3,
                    "high_risk_count": 1,
                    "pending_status_count": 2,
                    "pending_verification_count": 6,
                    "average_risk_score": Decimal("46.5"),
                    "total_amount_checked": Decimal("500000.00"),
                    "total_amount_flagged": Decimal("220000.00"),
                },
            ],
            fetchall_queue=[[
                self._sample_payment_row(payment_instructions=sensitive_instructions)
            ]],
        )

        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return fake_conn

        with patch.object(database, "pymysql", FakePyMySQL):
            res = await entry.route_request(
                FakeRequest(
                    "GET",
                    "https://api.example/api/dashboard/stats?limit=1&offset=99&status=SAFE",
                ),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["totalSuppliers"], 5)
        self.assertEqual(body["verifiedSuppliers"], 4)
        self.assertEqual(body["unverifiedSuppliers"], 1)
        self.assertEqual(body["totalVerifications"], 10)
        self.assertEqual(sum(body["statusBreakdown"].values()), 10)
        self.assertEqual(body["flaggedPaymentsCount"], 4)
        self.assertEqual(body["overallRiskSummary"]["level"], "HIGH_RISK")
        self.assertEqual(body["overallRiskSummary"]["requiresVerificationCount"], 6)
        self.assertEqual(body["recentVerifications"][0]["paymentInstructions"], "")
        for sensitive_value in ("9876-5432-1098", "billing-private@example.test", "+1-202-555-0147"):
            self.assertNotIn(sensitive_value, res.body)
        self.assertNotIn("123456789012", res.body)
        self.assertNotIn("a" * 64, res.body)
        self.assertTrue(fake_conn.closed)

    async def test_dashboard_stats_database_error_is_sanitized(self):
        with patch(
            "routes.dashboard.get_dashboard_stats",
            new=AsyncMock(side_effect=database.DatabaseError("Unable to compute dashboard statistics.")),
        ):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/dashboard/stats"),
                self.env,
            )
        self.assertEqual(res.status, 500)
        self.assertEqual(json.loads(res.body)["error"]["code"], "DATABASE_ERROR")
        self.assertNotIn("test_password_never_exposed", res.body)

    async def test_payment_history_fields_and_sensitive_exclusion(self):
        sensitive_instructions = (
            "Legacy: 9876-5432-1098, billing-private@example.test, +1-202-555-0147"
        )
        with patch(
            "routes.payments.list_payments_page",
            new=AsyncMock(
                return_value=([self._sample_payment_row(payment_instructions=sensitive_instructions)], 1)
            ),
        ):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["limit"], 50)
        self.assertEqual(body["offset"], 0)
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["total"], 1)
        self.assertIn("riskScoreDisclaimer", body)

        item = body["payments"][0]
        expected_fields = {
            "verificationId",
            "supplierId",
            "invoiceNumber",
            "amount",
            "currency",
            "status",
            "riskScore",
            "flags",
            "recommendation",
            "requiresVerification",
            "aiModuleStatus",
            "createdAt",
        }
        self.assertTrue(expected_fields.issubset(item.keys()))
        self.assertEqual(item["accountNumberMasked"], "********9012")
        self.assertEqual(item["paymentInstructions"], "")
        for sensitive_value in ("9876-5432-1098", "billing-private@example.test", "+1-202-555-0147"):
            self.assertNotIn(sensitive_value, res.body)
        self.assertNotIn("submitted_account_hash", item)
        self.assertNotIn("submittedAccountHash", item)
        self.assertNotIn("a" * 64, res.body)
        self.assertNotIn("123456789012", res.body)

    async def test_payment_history_empty_and_pagination_and_filters(self):
        with patch("routes.payments.list_payments_page", new=AsyncMock(return_value=([], 0))) as mock_empty:
            empty_res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments"),
                self.env,
            )
        self.assertEqual(empty_res.status, 200)
        empty_body = json.loads(empty_res.body)
        self.assertEqual(empty_body["payments"], [])
        self.assertEqual(empty_body["count"], 0)
        self.assertEqual(empty_body["total"], 0)
        mock_empty.assert_awaited_once_with(self.env, limit=50, offset=0, status=None, supplier_id=None)

        with patch("routes.payments.list_payments_page", new=AsyncMock(return_value=([], 0))) as mock_max:
            max_res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments?limit=100&offset=10"),
                self.env,
            )
        self.assertEqual(max_res.status, 200)
        self.assertEqual(json.loads(max_res.body)["total"], 0)
        mock_max.assert_awaited_once_with(self.env, limit=100, offset=10, status=None, supplier_id=None)

        for status_val in ("SAFE", "SUSPICIOUS", "HIGH_RISK", "PENDING_VERIFICATION"):
            with patch("routes.payments.list_payments_page", new=AsyncMock(return_value=([], 4))) as mock_status:
                status_res = await entry.route_request(
                    FakeRequest("GET", f"https://api.example/api/payments?status={status_val}&supplierId=SUP001"),
                    self.env,
                )
            self.assertEqual(status_res.status, 200)
            self.assertEqual(json.loads(status_res.body)["total"], 4)
            mock_status.assert_awaited_once_with(
                self.env,
                limit=50,
                offset=0,
                status=status_val,
                supplier_id="SUP001",
            )

        for bad_query in (
            "limit=0",
            "limit=101",
            "limit=-5",
            "limit=abc",
            "offset=-1",
            "status=APPROVED",
            "supplierId=BAD%20ID!",
        ):
            bad_res = await entry.route_request(
                FakeRequest("GET", f"https://api.example/api/payments?{bad_query}"),
                self.env,
            )
            self.assertEqual(bad_res.status, 400, f"Expected 400 for query '{bad_query}'")

    async def test_payment_history_database_errors_are_sanitized(self):
        with patch(
            "routes.payments.list_payments_page",
            new=AsyncMock(side_effect=database.DatabaseError("Unable to retrieve payment history from database.")),
        ):
            res_500 = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments"),
                self.env,
            )
        self.assertEqual(res_500.status, 500)
        self.assertEqual(json.loads(res_500.body)["error"]["code"], "DATABASE_ERROR")

        with patch(
            "routes.payments.list_payments_page",
            new=AsyncMock(side_effect=database.DatabaseConfigError("HYPERDRIVE binding is not configured.")),
        ):
            res_503 = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments"),
                FakeEnv(with_hyperdrive=False),
            )
        self.assertEqual(res_503.status, 503)
        self.assertEqual(json.loads(res_503.body)["error"]["code"], "DATABASE_CONFIG_ERROR")


class PaginationTotalCountTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.env = FakeEnv()

    def _make_fake_pymysql(self, conn):
        class FakePyMySQL:
            class cursors:
                DictCursor = object

            class err:
                class IntegrityError(Exception):
                    pass

            @staticmethod
            def connect(**kwargs):
                return conn

        return FakePyMySQL

    def _sample_payment_row(self, payment_id: str = "PAY-PG001"):
        return {
            "id": payment_id,
            "supplier_id": "SUP001",
            "registered_supplier_id": "SUP001",
            "invoice_number": "INV-2026-301",
            "amount": Decimal("12000.00"),
            "currency": "INR",
            "submitted_beneficiary_name": "ABC Suppliers",
            "submitted_account_number_masked": "********9012",
            "submitted_ifsc": "ABCD0001234",
            "payment_instructions": "",
            "status": "SUSPICIOUS",
            "risk_score": 78,
            "flags_json": json.dumps(["Bank account number mismatch"]),
            "contextual_indicators_json": json.dumps([]),
            "ai_explanation": "Mismatch.",
            "recommendation": verification.HOLD_AND_VERIFY_RECOMMENDATION,
            "requires_verification": 1,
            "ai_module_status": "ok",
            "verification_note": verification.AUTHENTICITY_NOTE,
            "created_at": datetime(2026, 12, 19, 6, 30, 0, tzinfo=timezone.utc),
        }

    async def test_supplier_total_greater_than_page_count_with_offset(self):
        executed: list[tuple[str, tuple]] = []
        page_rows = [_sample_supplier_row(id="SUP011"), _sample_supplier_row(id="SUP012")]
        conn = FakeConnection(executed, fetchone_queue=[{"total": 47}], fetchall_queue=[page_rows])

        with patch.object(database, "pymysql", self._make_fake_pymysql(conn)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers?limit=2&offset=10"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(set(body.keys()), {"suppliers", "count", "total", "limit", "offset"})
        self.assertEqual(body["count"], 2)
        self.assertEqual(body["total"], 47)
        self.assertEqual(body["limit"], 2)
        self.assertEqual(body["offset"], 10)
        self.assertEqual(executed[0][0], "SELECT COUNT(*) AS total FROM suppliers")
        self.assertEqual(executed[1][1], (2, 10))
        self.assertTrue(conn.closed)

    async def test_supplier_empty_result_returns_zero_count_and_total(self):
        executed: list[tuple[str, tuple]] = []
        conn = FakeConnection(executed, fetchone_queue=[{"total": 0}], fetchall_queue=[[]])

        with patch.object(database, "pymysql", self._make_fake_pymysql(conn)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/suppliers"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["suppliers"], [])
        self.assertEqual(body["count"], 0)
        self.assertEqual(body["total"], 0)
        self.assertTrue(conn.closed)

    async def test_payment_total_without_filters_and_greater_than_page_count(self):
        executed: list[tuple[str, tuple]] = []
        page_rows = [self._sample_payment_row("PAY-1"), self._sample_payment_row("PAY-2")]
        conn = FakeConnection(executed, fetchone_queue=[{"total": 32}], fetchall_queue=[page_rows])

        with patch.object(database, "pymysql", self._make_fake_pymysql(conn)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments?limit=2&offset=4"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(
            set(body.keys()),
            {"payments", "count", "total", "limit", "offset", "riskScoreDisclaimer"},
        )
        self.assertEqual(body["count"], 2)
        self.assertEqual(body["total"], 32)
        self.assertEqual(body["limit"], 2)
        self.assertEqual(body["offset"], 4)
        self.assertEqual(executed[0][0], "SELECT COUNT(*) AS total FROM payment_verifications")
        self.assertEqual(executed[0][1], ())
        self.assertEqual(executed[1][1], (2, 4))
        self.assertTrue(conn.closed)

    async def test_payment_total_with_status_filter_only(self):
        executed: list[tuple[str, tuple]] = []
        conn = FakeConnection(executed, fetchone_queue=[{"total": 14}], fetchall_queue=[[self._sample_payment_row()]])

        with patch.object(database, "pymysql", self._make_fake_pymysql(conn)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments?status=HIGH_RISK&limit=1"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["total"], 14)
        self.assertEqual(executed[0][1], ("HIGH_RISK",))
        self.assertEqual(executed[1][1], ("HIGH_RISK", 1, 0))
        self.assertIn("WHERE status = %s", executed[0][0])
        self.assertIn("WHERE status = %s", executed[1][0])
        self.assertTrue(conn.closed)

    async def test_payment_total_with_supplier_filter_only(self):
        executed: list[tuple[str, tuple]] = []
        conn = FakeConnection(executed, fetchone_queue=[{"total": 9}], fetchall_queue=[[self._sample_payment_row()]])

        with patch.object(database, "pymysql", self._make_fake_pymysql(conn)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments?supplierId=SUP001&limit=1"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["count"], 1)
        self.assertEqual(body["total"], 9)
        self.assertEqual(executed[0][1], ("SUP001",))
        self.assertEqual(executed[1][1], ("SUP001", 1, 0))
        self.assertIn("WHERE supplier_id = %s", executed[0][0])
        self.assertIn("WHERE supplier_id = %s", executed[1][0])
        self.assertTrue(conn.closed)

    async def test_payment_total_with_both_status_and_supplier_filters_and_empty_result(self):
        executed: list[tuple[str, tuple]] = []
        conn = FakeConnection(executed, fetchone_queue=[{"total": 0}], fetchall_queue=[[]])

        with patch.object(database, "pymysql", self._make_fake_pymysql(conn)):
            res = await entry.route_request(
                FakeRequest("GET", "https://api.example/api/payments?status=SUSPICIOUS&supplierId=SUP001&limit=10&offset=0"),
                self.env,
            )

        self.assertEqual(res.status, 200)
        body = json.loads(res.body)
        self.assertEqual(body["payments"], [])
        self.assertEqual(body["count"], 0)
        self.assertEqual(body["total"], 0)
        self.assertIn("WHERE status = %s AND supplier_id = %s", executed[0][0])
        self.assertEqual(executed[0][1], ("SUSPICIOUS", "SUP001"))
        self.assertIn("WHERE status = %s AND supplier_id = %s", executed[1][0])
        self.assertEqual(executed[1][1], ("SUSPICIOUS", "SUP001", 10, 0))
        self.assertTrue(conn.closed)

    async def test_list_suppliers_and_list_payments_wrappers_preserve_list_return_type(self):
        conn_sup = FakeConnection([], fetchone_queue=[{"total": 5}], fetchall_queue=[[_sample_supplier_row()]])
        with patch.object(database, "pymysql", self._make_fake_pymysql(conn_sup)):
            sup_rows = await database.list_suppliers(self.env, limit=1, offset=0)
        self.assertIsInstance(sup_rows, list)
        self.assertEqual(len(sup_rows), 1)

        conn_pay = FakeConnection([], fetchone_queue=[{"total": 5}], fetchall_queue=[[self._sample_payment_row()]])
        with patch.object(database, "pymysql", self._make_fake_pymysql(conn_pay)):
            pay_rows = await database.list_payments(self.env, limit=1, offset=0, status="SUSPICIOUS")
        self.assertIsInstance(pay_rows, list)
        self.assertEqual(len(pay_rows), 1)


if __name__ == "__main__":
    unittest.main()
