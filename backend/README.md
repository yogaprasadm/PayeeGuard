# PayeeGuard AI – Backend API

**Trust Every Supplier. Verify Every Payment.**

Python Cloudflare Worker backend for PayeeGuard AI, connecting to MySQL via **Cloudflare Hyperdrive** and invoking Member 3's AI risk engine powered by **Cloudflare Workers AI**.

> **Important:** PayeeGuard AI only analyzes and verifies payment requests. It **never executes payments**, and **matching bank details do not prove that an invoice is authentic**.

---

## Project Structure

```text
backend/
  src/
    entry.py                 # Cloudflare WorkerEntrypoint + HTTP router
    routes/
      suppliers.py           # /api/suppliers endpoints
      payments.py            # /api/payments & /api/payments/verify endpoints
      dashboard.py           # /api/dashboard/stats endpoint
    services/
      database.py            # MySQL data access via HYPERDRIVE binding + PyMySQL
      verification.py        # 8-step verification workflow + AI module integration
      # risk_engine.py       # Owned by Member 3 (DO NOT overwrite from backend)
    utils/
      http.py                # JSON responses, CORS, safe body parsing
      security.py            # Masking, hashing, AI minimization, safe logging
      validation.py          # Strict request and query validation
  tests/
    test_backend.py          # Unit tests (security, validation, workflow, router, SQL)
  schema.sql                 # MySQL 8.0+ schema + demo seed suppliers
  wrangler.jsonc             # Worker configuration (python_workers, HYPERDRIVE, AI)
  pyproject.toml             # Python dependencies (pymysql, workers-py)
  .dev.vars.example          # Local Hyperdrive connection string template
  README.md                  # Setup, API contract, testing, and deployment guide
```

---

## Coordination Guide

### Member 3 (AI Developer) – `backend/src/services/risk_engine.py`

This branch intentionally **does not include or overwrite** `backend/src/services/risk_engine.py` to avoid merge conflicts.

When `backend/src/services/risk_engine.py` is present, `verification.py` imports and calls:

```python
async def analyze_payment(
    registered_supplier: dict,
    payment_request: dict,
    deterministic_flags: list,
    env
) -> dict:
```

**What the backend passes (sanitized — no full account numbers or raw PII):**

- `registered_supplier` (`{}` if supplier is not found):
  - `id`, `name`, `beneficiaryName`, `accountNumberMasked`, `accountLast4`, `ifsc`, `bankName`, `isVerified`
- `payment_request`:
  - `supplierId`, `invoiceNumber`, `amount`, `currency`, `beneficiaryName`, `accountNumberMasked`, `accountLast4`, `ifsc`, `paymentInstructions` (always empty; raw instructions are not forwarded)
- `deterministic_flags`: `list[str]` (e.g., `["Bank account number mismatch"]`)
- `env`: Worker environment object (includes `env.AI` for Cloudflare Workers AI)

**Expected return dict (both camelCase and snake_case keys are accepted):**

```json
{
  "aiExplanation": "Short explanation of contextual BEC risk signals.",
  "contextualRiskIndicators": ["Urgent payment wording"],
  "riskContribution": 32,
  "recommendedAction": "Hold payment and verify via trusted contact channel."
}
```

- Provide either `riskContribution` (`0–40`, added to the deterministic score) **or** `aiRiskScore` / `riskScore` (`0–100`, blended conservatively without lowering deterministic safety floors).
- **Non-overrideable invariant:** Any critical mismatch (bank account number, IFSC code, beneficiary name), missing supplier, or unverified supplier can **never** be downgraded to `SAFE` or have its hold recommendation removed by the AI output.
- If `risk_engine.py` is missing or errors, verification fails safe to `PENDING_VERIFICATION` (`requiresVerification: true`) or higher if deterministic flags are present.

### Member 4 (Database / Hyperdrive) – `backend/schema.sql`

Apply [schema.sql](file:///c:/PayeeGuard%20AI%20Backend/backend/schema.sql) to your MySQL 8.0+ database. It creates:

- `suppliers`: trusted supplier bank registry (includes `account_number_last4` for masked display).
- `payment_verifications`: verification audit trail (stores only `submitted_account_number_masked` and `submitted_account_hash` — never raw submitted account numbers).
- Two clearly fictional demo suppliers (`SUP001`, `SUP002`) inserted with `INSERT IGNORE`.

---

## REST API Contract

### Risk Statuses

| Status | Meaning |
| --- | --- |
| `SAFE` | All verified details match, no warning flags, AI completed with low risk. Always verify invoice authenticity separately. |
| `PENDING_VERIFICATION` | Supplier missing/unverified, soft anomaly, contextual AI indicator, or AI module unavailable. Hold pending manual verification. |
| `SUSPICIOUS` | Single critical mismatch (e.g. bank account / IFSC / beneficiary mismatch) or elevated risk score (`45–84`). Hold and verify through a previously trusted contact channel. |
| `HIGH_RISK` | Multiple critical mismatches or severe combined risk score (`85–100`). Hold immediately and escalate. |

> **Risk Score Disclaimer:** `riskScore` (`0–100`) is an application indicator, not a scientifically calibrated probability.

### Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service liveness check |
| `POST` | `/api/suppliers` | Register a trusted supplier (`201 Created`, `409` duplicate ID) |
| `GET` | `/api/suppliers?limit=50&offset=0` | List registered suppliers (account numbers masked) |
| `GET` | `/api/suppliers/{id}` | Retrieve a single supplier (account number masked, `404` if missing) |
| `POST` | `/api/payments/verify` | Run deterministic checks + AI risk analysis, store result, return structured verdict |
| `GET` | `/api/payments?limit=50&offset=0&status=&supplierId=` | Retrieve payment verification history |
| `GET` | `/api/dashboard/stats` | Aggregated supplier/verification counts, status breakdown, amounts, and recent 5 checks |

### Demo Authentication

`POST /api/auth/login` accepts a JSON object with `username` and `password`. On success it returns `accessToken`, `tokenType: "Bearer"`, and `expiresIn: 1800`. The HS256-signed token expires after 30 minutes. Invalid credentials receive a generic `401`; missing authentication configuration returns a safe `503`.

All supplier, payment, and dashboard API routes require the token. Keep `GET /`, `GET /api/health`, and CORS `OPTIONS` requests public. Send the token on protected requests with `Authorization: Bearer <accessToken>`.

Configure these values as Cloudflare Worker secrets; do not put credentials in source, Wrangler `vars`, or frontend code:

```bash
cd backend
npx wrangler secret put DEMO_USERNAME
npx wrangler secret put DEMO_PASSWORD
npx wrangler secret put AUTH_TOKEN_SECRET
```

Use a unique demo password and a randomly generated signing secret of at least 32 bytes. Local development can use the same variable names in the ignored `backend/.dev.vars` file. Restrict `ALLOWED_ORIGINS` to the deployed website origin. Frontend code must collect the demo credentials at login and keep the short-lived token out of URLs and logs; do not bundle credentials or the signing secret. All judges share the demo identity, and rotating `AUTH_TOKEN_SECRET` invalidates outstanding tokens.

### Supplier Management API

#### `POST /api/suppliers` — Register a Supplier Pending Verification

| Field | Type | Required | Validation / Notes |
| --- | --- | --- | --- |
| `id` (or `supplierId`) | `string` | Yes | 2–64 chars (`[A-Za-z0-9_-]`), unique |
| `beneficiaryName` | `string` | Yes | 2–255 chars |
| `accountNumber` | `string` | Yes | 6–34 alphanumeric chars after stripping spaces/hyphens (must contain digits); never returned unmasked |
| `ifsc` | `string` | Yes | 11-character Indian IFSC format (`^[A-Z]{4}0[A-Z0-9]{6}$`), normalized to uppercase |
| `name` | `string` | No | 2–255 chars when provided; defaults to `beneficiaryName` |
| `bankName` | `string` | No | Up to 255 chars |
| `verifiedContactEmail` | `string` | No | Valid email format, up to 255 chars |
| `verifiedContactPhone` | `string` | No | Phone characters (`+`, digits, spaces, `-`, `()`), 7–15 digits |
| `isVerified` | `boolean` | No | `true` is rejected; new suppliers are always created unverified |
| `notes` | `string` | No | Up to 1000 chars |

Registration requires `Authorization: Bearer <SUPPLIER_ADMIN_TOKEN>`. Configure this value as a local Worker secret for development or a Wrangler secret for deployment. Supplier registration cannot set verification status; a separate authorized review process is required before a supplier is trusted.

**Example Request**

```json
{
  "id": "SUP003",
  "name": "Metro Office Supplies Pvt Ltd",
  "beneficiaryName": "Metro Office Supplies",
  "accountNumber": "445566778899",
  "ifsc": "ICIC0005678",
  "bankName": "Demo Bank",
  "verifiedContactEmail": "finance@metro.example",
  "verifiedContactPhone": "+91-9800000003"
}
```

**Example Success Response (`201 Created`)**

```json
{
  "id": "SUP003",
  "name": "Metro Office Supplies Pvt Ltd",
  "beneficiaryName": "Metro Office Supplies",
  "accountNumberMasked": "********8899",
  "accountLast4": "8899",
  "ifsc": "ICIC0005678",
  "bankName": "Demo Bank",
  "verifiedContactEmail": "finance@metro.example",
  "verifiedContactPhone": "+91-9800000003",
  "isVerified": false,
  "notes": null,
  "createdAt": "2026-12-19T05:10:00+00:00",
  "updatedAt": "2026-12-19T05:10:00+00:00"
}
```

**Status codes:** `201` Created, `400` Invalid JSON, validation error, or attempted verification, `401` Missing/invalid administrator authorization, `405` Method not allowed, `409` Duplicate supplier ID, `413` Body exceeds 64 KB, `500` Database/internal error, `503` Missing `SUPPLIER_ADMIN_TOKEN` or invalid `HYPERDRIVE` binding.

#### `GET /api/suppliers` — List Registered Suppliers

| Query Param | Type | Default | Constraints |
| --- | --- | --- | --- |
| `limit` | `integer` | `50` | `1` to `100` |
| `offset` | `integer` | `0` | `>= 0` |

**Example Success Response (`200 OK`)**

```json
{
  "suppliers": [
    {
      "id": "SUP001",
      "name": "ABC Suppliers Pvt Ltd",
      "beneficiaryName": "ABC Suppliers",
      "accountNumberMasked": "********9012",
      "accountLast4": "9012",
      "ifsc": "ABCD0001234",
      "bankName": "Demo National Bank",
      "verifiedContactEmail": "accounts@abcsuppliers.example",
      "verifiedContactPhone": "+91-9800000001",
      "isVerified": true,
      "notes": null,
      "createdAt": "2026-12-19T05:00:00+00:00",
      "updatedAt": "2026-12-19T05:00:00+00:00"
    }
  ],
  "count": 1,
  "total": 47,
  "limit": 50,
  "offset": 0
}
```

**Status codes:** `200` OK, `400` Invalid pagination parameters, `405` Method not allowed, `500` Database/internal error, `503` Missing/invalid `HYPERDRIVE` binding.

#### `GET /api/suppliers/{id}` — Retrieve Individual Supplier

- Path parameter `{id}` must match `[A-Za-z0-9_-]{2,64}`.
- **Success (`200 OK`):** Returns the single masked supplier object (same shape as `POST /api/suppliers`).
- **Status codes:** `200` OK, `400` Invalid supplier ID format, `404` Supplier not found, `405` Method not allowed, `500` Database/internal error, `503` Missing/invalid `HYPERDRIVE` binding.

### Payment Verification API

#### `POST /api/payments/verify` — Verify a Payment Request

Compares submitted payment details against the registered trusted supplier record, runs deterministic checks (existence, verification status, beneficiary name, bank account number, IFSC, duplicate invoice, historical amount spike), calls Member 3's `risk_engine.analyze_payment(...)` with sanitized inputs, stores the audit record (masked account + SHA-256 hash only), and returns a structured risk assessment.

| Field | Type | Required | Validation / Notes |
| --- | --- | --- | --- |
| `supplierId` | `string` | Yes | 2–64 chars (`[A-Za-z0-9_-]`) |
| `invoiceNumber` | `string` | Yes | 1–128 chars |
| `amount` | `number` | Yes | Finite, `> 0` and `<= 1,000,000,000` (booleans rejected) |
| `currency` | `string` | No | 3–8 uppercase letters; defaults to `"INR"` |
| `beneficiaryName` | `string` | Yes | 2–255 chars |
| `accountNumber` | `string` | Yes | 6–34 alphanumeric chars after stripping spaces/hyphens (must contain digits); never logged, stored raw, or returned unmasked |
| `ifsc` | `string` | Yes | 11-character Indian IFSC format (`^[A-Z]{4}0[A-Z0-9]{6}$`), normalized to uppercase |
| `paymentInstructions` | `string` | No | Accepted up to 2000 chars for request compatibility, but intentionally not retained or forwarded to AI |

**Example Request**

```json
{
  "supplierId": "SUP001",
  "invoiceNumber": "INV-2026-101",
  "amount": 45000,
  "currency": "INR",
  "beneficiaryName": "ABC Suppliers",
  "accountNumber": "123456789012",
  "ifsc": "ABCD0001234",
  "paymentInstructions": "Please process the invoice."
}
```

**Example `SAFE` Response (`200 OK`)**

```json
{
  "verificationId": "PAY-A1B2C3D4E5F6",
  "supplierId": "SUP001",
  "invoiceNumber": "INV-2026-101",
  "amount": 45000.0,
  "currency": "INR",
  "beneficiaryName": "ABC Suppliers",
  "accountNumberMasked": "********9012",
  "ifsc": "ABCD0001234",
  "status": "SAFE",
  "riskScore": 0,
  "riskScoreDisclaimer": "Application risk indicator (0-100), not a scientifically calibrated probability.",
  "flags": [],
  "contextualRiskIndicators": [],
  "aiExplanation": "No suspicious contextual signals detected.",
  "recommendation": "Registered bank details match. Confirm invoice authenticity, goods/services receipt, and internal approval before paying.",
  "requiresVerification": false,
  "aiModuleStatus": "ok",
  "verificationNote": "Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.",
  "createdAt": "2026-12-19T05:45:00+00:00"
}
```

**Example `HIGH_RISK` Response (`200 OK`)**

```json
{
  "verificationId": "PAY-F6E5D4C3B2A1",
  "supplierId": "SUP001",
  "invoiceNumber": "INV-2026-102",
  "amount": 45000.0,
  "currency": "INR",
  "beneficiaryName": "ABC Suppliers",
  "accountNumberMasked": "********7777",
  "ifsc": "HDFC0009999",
  "status": "HIGH_RISK",
  "riskScore": 100,
  "riskScoreDisclaimer": "Application risk indicator (0-100), not a scientifically calibrated probability.",
  "flags": [
    "Bank account number mismatch",
    "IFSC code mismatch"
  ],
  "contextualRiskIndicators": [
    "Urgent payment instruction"
  ],
  "aiExplanation": "Critical bank detail changes were submitted with urgent payment wording.",
  "recommendation": "Hold payment and independently verify the supplier details through a previously trusted contact channel.",
  "requiresVerification": true,
  "aiModuleStatus": "ok",
  "verificationNote": "Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.",
  "createdAt": "2026-12-19T05:46:00+00:00"
}
```

**Status codes:** `200` OK, `400` Invalid JSON or validation error, `405` Method not allowed, `413` Body exceeds 64 KB, `500` Database/internal error, `503` Missing/invalid `HYPERDRIVE` binding.

**Security & verification limitations:**
- Deterministic bank-detail mismatches (beneficiary name, account number, IFSC) can **never** be overridden to `SAFE` by AI output.
- If `backend/src/services/risk_engine.py` is unavailable or errors, verification degrades safely (`aiModuleStatus: "unavailable"` or `"error"`, minimum `PENDING_VERIFICATION` with `requiresVerification: true`).
- `riskScore` is an application indicator (`0–100`), not a scientifically calibrated fraud probability.
- Matching bank details alone never prove an invoice is authentic, and PayeeGuard AI never executes real payments.
- When bank details change, always verify independently through a **previously trusted contact channel** (never via contact info in the incoming invoice/email).

### Dashboard & Payment History APIs

#### `GET /api/dashboard/stats` — Dashboard Statistics

Returns global aggregated metrics computed from actual MySQL records in a single database connection. Query parameters (such as pagination or status filters) do not affect global dashboard totals.

**Example Request**

```bash
curl "http://localhost:8787/api/dashboard/stats"
```

**Example Response (`200 OK`)**

```json
{
  "totalSuppliers": 5,
  "verifiedSuppliers": 4,
  "unverifiedSuppliers": 1,
  "totalVerifications": 10,
  "statusBreakdown": {
    "SAFE": 4,
    "SUSPICIOUS": 3,
    "HIGH_RISK": 1,
    "PENDING_VERIFICATION": 2
  },
  "pendingVerificationCount": 6,
  "flaggedPaymentsCount": 4,
  "averageRiskScore": 46.5,
  "totalAmountChecked": 500000.0,
  "totalAmountFlagged": 220000.0,
  "overallRiskSummary": {
    "level": "HIGH_RISK",
    "averageRiskScore": 46.5,
    "flaggedPaymentsCount": 4,
    "requiresVerificationCount": 6
  },
  "recentVerifications": [],
  "riskScoreDisclaimer": "Application risk indicator (0-100), not a scientifically calibrated probability."
}
```

- `overallRiskSummary.level` is one of `NO_DATA` (when `totalVerifications == 0`), `SAFE`, `PENDING_VERIFICATION`, `SUSPICIOUS`, or `HIGH_RISK`.
- **Status codes:** `200` OK, `405` Method not allowed, `500` Database/internal error, `503` Missing/invalid `HYPERDRIVE` binding.

#### `GET /api/payments` — Payment Verification History

| Query Param | Type | Default | Constraints |
| --- | --- | --- | --- |
| `limit` | `integer` | `50` | `1` to `100` |
| `offset` | `integer` | `0` | `>= 0` |
| `status` | `string` | *(none)* | `SAFE`, `SUSPICIOUS`, `HIGH_RISK`, or `PENDING_VERIFICATION` |
| `supplierId` | `string` | *(none)* | `[A-Za-z0-9_-]{2,64}` |

**Example Request**

```bash
curl "http://localhost:8787/api/payments?status=SUSPICIOUS&supplierId=SUP001&limit=50&offset=0"
```

**Example Response (`200 OK`)**

```json
{
  "payments": [
    {
      "verificationId": "PAY-HIST001",
      "supplierId": "SUP001",
      "registeredSupplierId": "SUP001",
      "invoiceNumber": "INV-2026-201",
      "amount": 45000.0,
      "currency": "INR",
      "beneficiaryName": "ABC Suppliers",
      "accountNumberMasked": "********9012",
      "ifsc": "ABCD0001234",
      "paymentInstructions": "",
      "status": "SUSPICIOUS",
      "riskScore": 78,
      "flags": ["Bank account number mismatch"],
      "contextualRiskIndicators": ["Urgent wording"],
      "aiExplanation": "Mismatch detected.",
      "recommendation": "Hold payment and independently verify the supplier details through a previously trusted contact channel.",
      "requiresVerification": true,
      "aiModuleStatus": "ok",
      "verificationNote": "Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.",
      "createdAt": "2026-12-19T06:00:00+00:00"
    }
  ],
  "count": 1,
  "total": 32,
  "limit": 50,
  "offset": 0,
  "riskScoreDisclaimer": "Application risk indicator (0-100), not a scientifically calibrated probability."
}
```

**Pagination Metadata (`GET /api/suppliers` and `GET /api/payments`):**
- `count`: number of records returned on the **current page** (affected by `limit` and `offset`).
- `total`: total number of records matching the current filters across **all pages** (independent of `limit` and `offset`). For `GET /api/payments`, active `status` and `supplierId` filters apply equally to both `payments` and `total`.
- `limit` / `offset`: echo the validated page size (`1–100`, default `50`) and starting row offset (`>= 0`, default `0`).
- Empty results return `count: 0` and `total: 0`.
- Frontend total pages calculation:
  ```js
  const totalPages = Math.ceil(total / limit);
  ```

- **Status codes:** `200` OK, `400` Invalid pagination, status, or supplier ID filter, `405` Method not allowed, `500` Database/internal error, `503` Missing/invalid `HYPERDRIVE` binding.
- **Sensitive data protection:** Complete bank account numbers, `submitted_account_hash`, database credentials, internal SQL errors, raw supplier contact details, and payment instructions are **never** returned by `GET /api/payments` or `GET /api/dashboard/stats`. Payment instructions are accepted for request compatibility, but intentionally not retained or forwarded to AI.

### Example Verification Request

`POST /api/payments/verify`

```json
{
  "supplierId": "SUP001",
  "invoiceNumber": "INV-2026-101",
  "amount": 45000,
  "beneficiaryName": "ABC Suppliers",
  "accountNumber": "123456789012",
  "ifsc": "ABCD0001234",
  "paymentInstructions": "Please process the invoice."
}
```

### Example Verification Response

```json
{
  "verificationId": "PAY-A1B2C3D4E5F6",
  "supplierId": "SUP001",
  "invoiceNumber": "INV-2026-101",
  "amount": 45000.0,
  "currency": "INR",
  "beneficiaryName": "ABC Suppliers",
  "accountNumberMasked": "********9012",
  "ifsc": "ABCD0001234",
  "status": "SUSPICIOUS",
  "riskScore": 92,
  "riskScoreDisclaimer": "Application risk indicator (0-100), not a scientifically calibrated probability.",
  "flags": [
    "Bank account number mismatch"
  ],
  "contextualRiskIndicators": [],
  "aiExplanation": "The payment request contains suspicious changes.",
  "recommendation": "Hold payment and independently verify the supplier details through a previously trusted contact channel.",
  "requiresVerification": true,
  "aiModuleStatus": "ok",
  "verificationNote": "Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.",
  "createdAt": "2026-12-19T05:10:00+00:00"
}
```

### Error Format

All errors return a consistent JSON structure:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid payment verification payload.",
    "details": [
      { "field": "ifsc", "message": "ifsc must match the 11-character IFSC format (e.g., ABCD0001234)." }
    ]
  }
}
```

---

## Environment & Local Development Setup

### Prerequisites

- Python 3.11+
- [uv](https://docs.astral.sh/uv/) (recommended for `pywrangler`)
- Node.js 18+ (required by Wrangler runtime under the hood)
- MySQL 8.0+ database loaded with `backend/schema.sql`

### 1. Configure Local Hyperdrive Connection

Never commit credentials to Git! Copy the example file:

```bash
cd backend
cp .dev.vars.example .dev.vars
```

Edit `backend/.dev.vars` with your local/dev MySQL connection string:

```env
CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=mysql://USER:PASSWORD@127.0.0.1:3306/payeeguard
SUPPLIER_ADMIN_TOKEN=<locally-generated-high-entropy-secret>
```

Keep `.dev.vars` private and untracked. Do not reuse a production administrator secret for local development.

### 2. Install Dev Dependencies & Run Locally

```bash
cd backend
uv sync
uv run pywrangler dev
```

By default the Worker listens at `http://localhost:8787`.

---

## Testing Instructions

### Run Automated Unit Tests (no MySQL or Node required)

```bash
python -m unittest discover -s backend/tests -v
```

### Manual Endpoint Smoke Tests (`curl`)

```bash
# 1. Health check
curl http://localhost:8787/api/health

# 2. Register a supplier pending verification (requires SUPPLIER_ADMIN_TOKEN)
# Set SUPPLIER_ADMIN_TOKEN in your shell using a secure local method; do not put the value in shell history.
curl -X POST http://localhost:8787/api/suppliers \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer ${SUPPLIER_ADMIN_TOKEN}" \
  -d '{
    "id": "SUP003",
    "beneficiaryName": "Metro Office Supplies",
    "accountNumber": "445566778899",
    "ifsc": "ICIC0005678",
    "bankName": "Demo Bank",
    "verifiedContactEmail": "finance@metro.example",
    "verifiedContactPhone": "+91-9800000003"
  }'

# 3. List all suppliers (account numbers are masked)
curl http://localhost:8787/api/suppliers

# 4. Get single supplier
curl http://localhost:8787/api/suppliers/SUP001

# 5. Verify a payment with a bank account mismatch (must trigger hold/verification)
curl -X POST http://localhost:8787/api/payments/verify \
  -H "Content-Type: application/json" \
  -d '{
    "supplierId": "SUP001",
    "invoiceNumber": "INV-2026-102",
    "amount": 45000,
    "beneficiaryName": "ABC Suppliers",
    "accountNumber": "999988887777",
    "ifsc": "ABCD0001234",
    "paymentInstructions": "Urgent: please remit to our updated bank account today."
  }'

# 6. Retrieve payment history (supports ?status=SUSPICIOUS&supplierId=SUP001)
curl "http://localhost:8787/api/payments?status=SUSPICIOUS"

# 7. Dashboard statistics
curl http://localhost:8787/api/dashboard/stats
```

---

## Deployment Instructions (Cloudflare Workers)

1. **Authenticate with Cloudflare:**
   ```bash
   npx wrangler login
   ```
2. **Apply MySQL schema (Member 4):**
   ```bash
   mysql -h <DB_HOST> -u <DB_USER> -p <DB_NAME> < backend/schema.sql
   ```
3. **Create a Hyperdrive configuration for MySQL (Member 4):**
   ```bash
   npx wrangler hyperdrive create payeeguard-mysql \
     --connection-string="mysql://<DB_USER>:<DB_PASSWORD>@<DB_HOST>:3306/<DB_NAME>"
   ```
4. **Update `backend/wrangler.jsonc`:**
   - Replace `<YOUR_HYPERDRIVE_CONFIG_ID>` with the ID returned above.
   - Update `vars.ALLOWED_ORIGINS` to your deployed frontend origin (e.g., `"https://payeeguard.pages.dev"`).
5. **Set the supplier administrator secret** (Wrangler prompts for the value; do not put it in `wrangler.jsonc`):
  ```bash
  npx wrangler secret put SUPPLIER_ADMIN_TOKEN
  ```
6. **Deploy the Python Worker:**
   ```bash
   cd backend
   uv run pywrangler deploy
   ```

---

## Security Checklist

- Database credentials come solely from `env.HYPERDRIVE` (never committed or logged).
- All SQL queries use `%s` parameterization.
- Strict input validation on IDs, IFSC format, amounts, strings, pagination, status filters, and body size (64 KB max).
- Bank account numbers are masked in all API responses and stripped before calling the AI module.
- Structured logs redact passwords, tokens, connection strings, account fields, and long digit runs.
- Supplier registration requires the `SUPPLIER_ADMIN_TOKEN` secret and always creates an unverified supplier.
- `payment_verifications` stores only masked account numbers and SHA-256 hashes.
- Critical mismatches cannot be overridden by AI, and payments are never executed.
- Matching bank details include an explicit disclaimer that bank matching does not prove invoice authenticity.

---

## Git Workflow

Work exclusively on the `feature/backend` branch:

```bash
git branch --show-current   # feature/backend
git add .
git commit -m "Implement PayeeGuard AI backend API"
git push -u origin feature/backend
```
