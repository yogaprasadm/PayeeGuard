"""MySQL data access layer using Cloudflare Hyperdrive and PyMySQL.

Security invariants:
- Connection credentials are read exclusively from the env.HYPERDRIVE binding.
- Every SQL statement uses parameterized (%s) placeholders.
- Complete bank account numbers are never logged or returned by public serializers.
- Synchronous PyMySQL calls are serialized via asyncio.Lock() to prevent interleaved
  access on an isolate; note that asyncio.Lock does NOT make blocking calls non-blocking.
  For high-concurrency production workloads, migrate internals to aiomysql.
"""

from __future__ import annotations

import asyncio
import json
from typing import Any

from utils.security import get_account_last4, mask_account_number, safe_log

try:
    import pymysql
    import pymysql.cursors
except ImportError:  # pragma: no cover - allows unit testing without pymysql installed
    pymysql = None  # type: ignore[assignment]

_db_lock = asyncio.Lock()


class DatabaseConfigError(Exception):
    """Raised when the Hyperdrive binding or required DB driver is missing."""


class DatabaseError(Exception):
    """Raised when a MySQL operation fails."""


class DuplicateResourceError(Exception):
    """Raised when inserting a record that violates a unique constraint."""


def _get_hyperdrive_params(env: Any) -> dict[str, Any]:
    if env is None or not hasattr(env, "HYPERDRIVE") or env.HYPERDRIVE is None:
        raise DatabaseConfigError(
            "HYPERDRIVE binding is not configured. Attach a Hyperdrive MySQL binding in wrangler.jsonc."
        )
    if pymysql is None:
        raise DatabaseConfigError(
            "PyMySQL driver is not available. Ensure pymysql is listed in pyproject.toml."
        )
    hd = env.HYPERDRIVE
    try:
        host = str(hd.host or "").strip()
        port = int(hd.port)
        user = str(hd.user or "").strip()
        password = "" if hd.password is None else str(hd.password)
        database = str(hd.database or "").strip()
    except (AttributeError, TypeError, ValueError) as exc:
        raise DatabaseConfigError(
            "HYPERDRIVE binding is missing valid connection attributes (host, port, user, password, database)."
        ) from exc

    if not host or not user or not database or port <= 0 or port > 65535:
        raise DatabaseConfigError(
            "HYPERDRIVE binding contains empty or invalid connection parameters."
        )

    return {
        "host": host,
        "port": port,
        "user": user,
        "password": password,
        "database": database,
    }


def _safe_rollback(conn: Any) -> None:
    try:
        conn.rollback()
    except Exception:
        pass


def _safe_close(conn: Any) -> None:
    try:
        conn.close()
    except Exception:
        pass


def _connect(env: Any):
    params = _get_hyperdrive_params(env)
    return pymysql.connect(
        host=params["host"],
        port=params["port"],
        user=params["user"],
        password=params["password"],
        database=params["database"],
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        connect_timeout=10,
        read_timeout=15,
        write_timeout=15,
        # Hyperdrive handles TLS to the database origin; PyMySQL's default
        # preferred TLS mode is incompatible with the Workers socket adapter.
        ssl_disabled=True,
        autocommit=False,
    )


def _decode_json_list(raw: Any) -> list[str]:
    if raw is None:
        return []
    if isinstance(raw, list):
        return [str(item) for item in raw]
    if isinstance(raw, (bytes, bytearray)):
        raw = raw.decode("utf-8", errors="replace")
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                return [str(item) for item in parsed]
        except json.JSONDecodeError:
            return []
    return []


def _to_iso(value: Any) -> str | None:
    if value is None:
        return None
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value)


def serialize_supplier_public(row: dict[str, Any]) -> dict[str, Any]:
    """Convert a DB supplier row into a safe API object (account number always masked)."""
    raw_account = row.get("account_number")
    last4 = row.get("account_number_last4") or (get_account_last4(raw_account) if raw_account else "****")
    masked = mask_account_number(raw_account) if raw_account else f"****{last4}"
    return {
        "id": row["id"],
        "name": row["name"],
        "beneficiaryName": row["beneficiary_name"],
        "accountNumberMasked": masked,
        "accountLast4": last4,
        "ifsc": row["ifsc"],
        "bankName": row.get("bank_name"),
        "verifiedContactEmail": row.get("verified_contact_email"),
        "verifiedContactPhone": row.get("verified_contact_phone"),
        "isVerified": bool(row.get("is_verified", False)),
        "notes": row.get("notes"),
        "createdAt": _to_iso(row.get("created_at")),
        "updatedAt": _to_iso(row.get("updated_at")),
    }


def serialize_payment_public(row: dict[str, Any]) -> dict[str, Any]:
    """Convert a DB payment_verifications row into a safe API object."""
    return {
        "verificationId": row["id"],
        "supplierId": row["supplier_id"],
        "registeredSupplierId": row.get("registered_supplier_id"),
        "invoiceNumber": row["invoice_number"],
        "amount": float(row["amount"]),
        "currency": row.get("currency", "INR"),
        "beneficiaryName": row["submitted_beneficiary_name"],
        "accountNumberMasked": row["submitted_account_number_masked"],
        "ifsc": row["submitted_ifsc"],
        "paymentInstructions": "",
        "status": row["status"],
        "riskScore": int(row["risk_score"]),
        "flags": _decode_json_list(row.get("flags_json")),
        "contextualRiskIndicators": _decode_json_list(row.get("contextual_indicators_json")),
        "aiExplanation": row.get("ai_explanation") or "",
        "recommendation": row["recommendation"],
        "requiresVerification": bool(row.get("requires_verification", False)),
        "aiModuleStatus": row.get("ai_module_status") or "ok",
        "verificationNote": row.get("verification_note") or "",
        "createdAt": _to_iso(row.get("created_at")),
    }


async def create_supplier(env: Any, supplier: dict[str, Any]) -> dict[str, Any]:
    """Insert a new unverified supplier and return the created DB row."""
    last4 = get_account_last4(supplier["accountNumber"])
    sql = """
        INSERT INTO suppliers (
            id,
            name,
            beneficiary_name,
            account_number,
            account_number_last4,
            ifsc,
            bank_name,
            verified_contact_email,
            verified_contact_phone,
            is_verified,
            notes
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
    """
    params = (
        supplier["id"],
        supplier["name"],
        supplier["beneficiaryName"],
        supplier["accountNumber"],
        last4,
        supplier["ifsc"],
        supplier["bankName"],
        supplier["verifiedContactEmail"],
        supplier["verifiedContactPhone"],
        0,  # Supplier registration never grants verified/trusted status.
        supplier["notes"],
    )

    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(sql, params)
                cursor.execute(
                    """
                    SELECT id, name, beneficiary_name, account_number, account_number_last4,
                           ifsc, bank_name, verified_contact_email, verified_contact_phone,
                           is_verified, notes, created_at, updated_at
                    FROM suppliers
                    WHERE id = %s
                    """,
                    (supplier["id"],),
                )
                row = cursor.fetchone()
            conn.commit()
            if row is None:
                raise DatabaseError("Supplier record could not be reloaded after insert.")
            return row
        except DatabaseError:
            _safe_rollback(conn)
            raise
        except Exception as exc:
            _safe_rollback(conn)
            if pymysql is not None and isinstance(exc, pymysql.err.IntegrityError):
                code = exc.args[0] if exc.args else None
                if code == 1062:
                    raise DuplicateResourceError(
                        f"Supplier with id '{supplier['id']}' already exists."
                    ) from exc
            safe_log("ERROR", "Failed to create supplier", supplierId=supplier["id"], errorType=type(exc).__name__)
            raise DatabaseError("Unable to register supplier in database.") from exc
        finally:
            _safe_close(conn)


async def list_suppliers_page(
    env: Any,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[dict[str, Any]], int]:
    """Retrieve a page of registered suppliers and the total supplier count in one connection."""
    count_sql = "SELECT COUNT(*) AS total FROM suppliers"
    sql = """
        SELECT id, name, beneficiary_name, account_number, account_number_last4,
               ifsc, bank_name, verified_contact_email, verified_contact_phone,
               is_verified, notes, created_at, updated_at
        FROM suppliers
        ORDER BY created_at DESC, id ASC
        LIMIT %s OFFSET %s
    """
    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(count_sql)
                total_row = cursor.fetchone() or {}
                cursor.execute(sql, (int(limit), int(offset)))
                rows = list(cursor.fetchall() or [])
                return rows, int(total_row.get("total") or 0)
        except Exception as exc:
            safe_log("ERROR", "Failed to list suppliers", errorType=type(exc).__name__)
            raise DatabaseError("Unable to retrieve suppliers from database.") from exc
        finally:
            _safe_close(conn)


async def list_suppliers(env: Any, limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
    """Retrieve paginated registered suppliers."""
    rows, _ = await list_suppliers_page(env, limit=limit, offset=offset)
    return rows


async def get_supplier_by_id(env: Any, supplier_id: str) -> dict[str, Any] | None:
    """Retrieve a single supplier by ID (internal row includes account_number for verification only)."""
    sql = """
        SELECT id, name, beneficiary_name, account_number, account_number_last4,
               ifsc, bank_name, verified_contact_email, verified_contact_phone,
               is_verified, notes, created_at, updated_at
        FROM suppliers
        WHERE id = %s
    """
    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(sql, (supplier_id,))
                return cursor.fetchone()
        except Exception as exc:
            safe_log("ERROR", "Failed to fetch supplier", supplierId=supplier_id, errorType=type(exc).__name__)
            raise DatabaseError("Unable to retrieve supplier from database.") from exc
        finally:
            _safe_close(conn)


async def get_payment_context(
    env: Any,
    supplier_id: str,
    invoice_number: str,
) -> dict[str, Any]:
    """Fetch duplicate-invoice flag and historical baseline amount for a supplier."""
    dup_sql = """
        SELECT COUNT(*) AS cnt
        FROM payment_verifications
        WHERE supplier_id = %s AND invoice_number = %s
    """
    baseline_sql = """
        SELECT COUNT(*) AS total_count, COALESCE(AVG(amount), 0) AS avg_amount
        FROM payment_verifications
        WHERE supplier_id = %s AND status = 'SAFE'
    """
    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(dup_sql, (supplier_id, invoice_number))
                dup_row = cursor.fetchone() or {}
                cursor.execute(baseline_sql, (supplier_id,))
                base_row = cursor.fetchone() or {}
                return {
                    "isDuplicateInvoice": int(dup_row.get("cnt") or 0) > 0,
                    "safeHistoryCount": int(base_row.get("total_count") or 0),
                    "averageSafeAmount": float(base_row.get("avg_amount") or 0.0),
                }
        except Exception as exc:
            safe_log(
                "ERROR",
                "Failed to fetch payment context",
                supplierId=supplier_id,
                errorType=type(exc).__name__,
            )
            raise DatabaseError("Unable to inspect payment history in database.") from exc
        finally:
            _safe_close(conn)


async def save_payment_verification(env: Any, record: dict[str, Any]) -> dict[str, Any]:
    """Persist a payment verification audit record and return the stored row."""
    sql = """
        INSERT INTO payment_verifications (
            id,
            supplier_id,
            registered_supplier_id,
            invoice_number,
            amount,
            currency,
            submitted_beneficiary_name,
            submitted_account_number_masked,
            submitted_account_hash,
            submitted_ifsc,
            payment_instructions,
            status,
            risk_score,
            flags_json,
            contextual_indicators_json,
            ai_explanation,
            recommendation,
            requires_verification,
            ai_module_status,
            verification_note
        ) VALUES (
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s
        )
    """
    params = (
        record["id"],
        record["supplierId"],
        record["registeredSupplierId"],
        record["invoiceNumber"],
        record["amount"],
        record["currency"],
        record["submittedBeneficiaryName"],
        record["submittedAccountNumberMasked"],
        record["submittedAccountHash"],
        record["submittedIfsc"],
        record["paymentInstructions"],
        record["status"],
        int(record["riskScore"]),
        json.dumps(record["flags"]),
        json.dumps(record["contextualRiskIndicators"]),
        record["aiExplanation"],
        record["recommendation"],
        1 if record["requiresVerification"] else 0,
        record["aiModuleStatus"],
        record["verificationNote"],
    )

    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(sql, params)
                cursor.execute(
                    """
                    SELECT id, supplier_id, registered_supplier_id, invoice_number, amount, currency,
                           submitted_beneficiary_name, submitted_account_number_masked,
                           submitted_ifsc, payment_instructions, status, risk_score,
                           flags_json, contextual_indicators_json, ai_explanation,
                           recommendation, requires_verification, ai_module_status,
                           verification_note, created_at
                    FROM payment_verifications
                    WHERE id = %s
                    """,
                    (record["id"],),
                )
                row = cursor.fetchone()
            conn.commit()
            if row is None:
                raise DatabaseError("Payment verification record could not be reloaded after insert.")
            return row
        except DatabaseError:
            _safe_rollback(conn)
            raise
        except Exception as exc:
            _safe_rollback(conn)
            safe_log(
                "ERROR",
                "Failed to save payment verification",
                verificationId=record["id"],
                supplierId=record["supplierId"],
                errorType=type(exc).__name__,
            )
            raise DatabaseError("Unable to store payment verification result.") from exc
        finally:
            _safe_close(conn)


def _build_payment_filter_clause(
    status: str | None = None,
    supplier_id: str | None = None,
) -> tuple[str, list[Any]]:
    """Build parameterized WHERE clause shared by payment list and COUNT queries."""
    where_clauses: list[str] = []
    params: list[Any] = []

    if status:
        where_clauses.append("status = %s")
        params.append(status)
    if supplier_id:
        where_clauses.append("supplier_id = %s")
        params.append(supplier_id)

    where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
    return where_sql, params


async def list_payments_page(
    env: Any,
    limit: int = 50,
    offset: int = 0,
    status: str | None = None,
    supplier_id: str | None = None,
) -> tuple[list[dict[str, Any]], int]:
    """Retrieve a filtered page of payment verifications and the matching total count in one connection."""
    where_sql, filter_params = _build_payment_filter_clause(
        status=status,
        supplier_id=supplier_id,
    )
    count_sql = f"SELECT COUNT(*) AS total FROM payment_verifications {where_sql}".strip()
    sql = f"""
        SELECT id, supplier_id, registered_supplier_id, invoice_number, amount, currency,
               submitted_beneficiary_name, submitted_account_number_masked,
               submitted_ifsc, payment_instructions, status, risk_score,
               flags_json, contextual_indicators_json, ai_explanation,
               recommendation, requires_verification, ai_module_status,
               verification_note, created_at
        FROM payment_verifications
        {where_sql}
        ORDER BY created_at DESC, id DESC
        LIMIT %s OFFSET %s
    """
    list_params = tuple(filter_params + [int(limit), int(offset)])

    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(count_sql, tuple(filter_params))
                total_row = cursor.fetchone() or {}
                cursor.execute(sql, list_params)
                rows = list(cursor.fetchall() or [])
                return rows, int(total_row.get("total") or 0)
        except Exception as exc:
            safe_log("ERROR", "Failed to list payment verifications", errorType=type(exc).__name__)
            raise DatabaseError("Unable to retrieve payment history from database.") from exc
        finally:
            _safe_close(conn)


async def list_payments(
    env: Any,
    limit: int = 50,
    offset: int = 0,
    status: str | None = None,
    supplier_id: str | None = None,
) -> list[dict[str, Any]]:
    """Retrieve payment verification history with optional status and supplier filters."""
    rows, _ = await list_payments_page(
        env,
        limit=limit,
        offset=offset,
        status=status,
        supplier_id=supplier_id,
    )
    return rows


async def get_dashboard_stats(env: Any) -> dict[str, Any]:
    """Compute aggregated supplier and payment verification statistics."""
    supplier_sql = """
        SELECT
            COUNT(*) AS total_suppliers,
            COALESCE(SUM(CASE WHEN is_verified = 1 THEN 1 ELSE 0 END), 0) AS verified_suppliers,
            COALESCE(SUM(CASE WHEN is_verified = 0 THEN 1 ELSE 0 END), 0) AS unverified_suppliers
        FROM suppliers
    """
    payment_sql = """
        SELECT
            COUNT(*) AS total_verifications,
            COALESCE(SUM(CASE WHEN status = 'SAFE' THEN 1 ELSE 0 END), 0) AS safe_count,
            COALESCE(SUM(CASE WHEN status = 'SUSPICIOUS' THEN 1 ELSE 0 END), 0) AS suspicious_count,
            COALESCE(SUM(CASE WHEN status = 'HIGH_RISK' THEN 1 ELSE 0 END), 0) AS high_risk_count,
            COALESCE(SUM(CASE WHEN status = 'PENDING_VERIFICATION' THEN 1 ELSE 0 END), 0) AS pending_status_count,
            COALESCE(SUM(CASE WHEN requires_verification = 1 THEN 1 ELSE 0 END), 0) AS pending_verification_count,
            COALESCE(AVG(risk_score), 0) AS average_risk_score,
            COALESCE(SUM(amount), 0) AS total_amount_checked,
            COALESCE(SUM(CASE WHEN status IN ('SUSPICIOUS', 'HIGH_RISK') THEN amount ELSE 0 END), 0) AS total_amount_flagged
        FROM payment_verifications
    """
    recent_sql = """
        SELECT id, supplier_id, registered_supplier_id, invoice_number, amount, currency,
               submitted_beneficiary_name, submitted_account_number_masked,
               submitted_ifsc, payment_instructions, status, risk_score,
               flags_json, contextual_indicators_json, ai_explanation,
               recommendation, requires_verification, ai_module_status,
               verification_note, created_at
        FROM payment_verifications
        ORDER BY created_at DESC, id DESC
        LIMIT 5
    """

    async with _db_lock:
        conn = _connect(env)
        try:
            with conn.cursor() as cursor:
                cursor.execute(supplier_sql)
                sup = cursor.fetchone() or {}
                cursor.execute(payment_sql)
                pay = cursor.fetchone() or {}
                cursor.execute(recent_sql)
                recent_rows = list(cursor.fetchall() or [])
        except Exception as exc:
            safe_log("ERROR", "Failed to compute dashboard stats", errorType=type(exc).__name__)
            raise DatabaseError("Unable to compute dashboard statistics.") from exc
        finally:
            _safe_close(conn)

    total_suppliers = int(sup.get("total_suppliers") or 0)
    verified_suppliers = int(sup.get("verified_suppliers") or 0)
    unverified_suppliers = int(sup.get("unverified_suppliers") or 0)
    total_verifications = int(pay.get("total_verifications") or 0)
    safe_count = int(pay.get("safe_count") or 0)
    suspicious = int(pay.get("suspicious_count") or 0)
    high_risk = int(pay.get("high_risk_count") or 0)
    pending_status = int(pay.get("pending_status_count") or 0)
    pending_verification_count = int(pay.get("pending_verification_count") or 0)
    average_risk_score = round(float(pay.get("average_risk_score") or 0.0), 1)
    flagged_payments_count = suspicious + high_risk

    if total_verifications == 0:
        overall_risk_level = "NO_DATA"
    elif high_risk > 0:
        overall_risk_level = "HIGH_RISK"
    elif suspicious > 0:
        overall_risk_level = "SUSPICIOUS"
    elif pending_status > 0:
        overall_risk_level = "PENDING_VERIFICATION"
    else:
        overall_risk_level = "SAFE"

    return {
        "totalSuppliers": total_suppliers,
        "verifiedSuppliers": verified_suppliers,
        "unverifiedSuppliers": unverified_suppliers,
        "totalVerifications": total_verifications,
        "statusBreakdown": {
            "SAFE": safe_count,
            "SUSPICIOUS": suspicious,
            "HIGH_RISK": high_risk,
            "PENDING_VERIFICATION": pending_status,
        },
        "pendingVerificationCount": pending_verification_count,
        "flaggedPaymentsCount": flagged_payments_count,
        "averageRiskScore": average_risk_score,
        "totalAmountChecked": round(float(pay.get("total_amount_checked") or 0.0), 2),
        "totalAmountFlagged": round(float(pay.get("total_amount_flagged") or 0.0), 2),
        "overallRiskSummary": {
            "level": overall_risk_level,
            "averageRiskScore": average_risk_score,
            "flaggedPaymentsCount": flagged_payments_count,
            "requiresVerificationCount": pending_verification_count,
        },
        "recentVerifications": [serialize_payment_public(row) for row in recent_rows],
    }
