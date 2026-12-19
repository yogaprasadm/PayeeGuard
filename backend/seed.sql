-- =============================================================================
-- PayeeGuard AI - Trust Every Supplier. Verify Every Payment.
-- Fictional Demo & Integration Seed Data
-- File: backend/seed.sql
-- Branch: feature/database
--
-- PURPOSE:
--   Populates `suppliers` and `payment_verifications` with fictional records
--   aligned to the existing backend/schema.sql, database.py, and verification.py.
--
-- WARNING (FICTIONAL DATA ONLY):
--   All company names, bank names, account numbers, IFSC codes, invoice numbers,
--   emails (.example RFC 2606 domain), and phone numbers are 100% fictional and
--   intended strictly for hackathon development, testing, and demonstration.
--
-- REQUIREMENTS:
--   - MySQL 8.0+ (uses JSON_ARRAY() and SHA2(..., 256)).
--   - Database must already exist and be selected when running this script.
--
-- EXECUTION ORDER:
--   1. Apply schema first:
--        mysql -h <MYSQL_HOST> -P 3306 -u <MYSQL_USER> -p <DB_NAME> < backend/schema.sql
--   2. Apply seed data second:
--        mysql -h <MYSQL_HOST> -P 3306 -u <MYSQL_USER> -p <DB_NAME> < backend/seed.sql
--
-- IDEMPOTENCY:
--   All statements use explicit fixed primary keys with INSERT IGNORE so this
--   file can be executed multiple times without duplicating rows or raising
--   duplicate-key errors (MySQL error 1062).
--
-- SECURITY NOTES:
--   - Never store raw submitted bank account numbers in `payment_verifications`.
--   - Store only masked account numbers (last 4 digits visible) and SHA-256
--     hex digests computed via SHA2(..., 256).
--   - Each submitted account input below is normalized (no spaces/hyphens,
--     uppercase) to match backend/src/utils/security.py::hash_account_number().
-- =============================================================================

-- =============================================================================
-- 1. VERIFIED SUPPLIERS
--    Must be inserted before `payment_verifications` to satisfy FK constraint:
--    `fk_payments_registered_supplier` (registered_supplier_id -> suppliers.id).
--    SUP001 and SUP002 match the existing records in backend/schema.sql.
-- =============================================================================

INSERT IGNORE INTO suppliers (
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
) VALUES
(
    'SUP001',
    'ABC Suppliers Pvt Ltd',
    'ABC Suppliers',
    '123456789012',
    '9012',
    'ABCD0001234',
    'Demo National Bank',
    'accounts@abcsuppliers.example',
    '+91-9800000001',
    1,
    'Seeded trusted supplier for hackathon testing.'
),
(
    'SUP002',
    'Sunrise Logistics LLP',
    'Sunrise Logistics',
    '987654321098',
    '1098',
    'SBIN0004321',
    'Demo State Bank',
    'billing@sunriselogistics.example',
    '+91-9800000002',
    1,
    'Seeded trusted supplier for hackathon testing.'
),
(
    'SUP003',
    'Horizon Office Tech Pvt Ltd',
    'Horizon Office Tech',
    '445566778899',
    '8899',
    'ICIC0005678',
    'Demo Commerce Bank',
    'finance@horizonofficetech.example',
    '+91-9800000003',
    1,
    'Seeded trusted supplier for hackathon testing.'
);

-- =============================================================================
-- 2. PAYMENT VERIFICATION RECORDS (5 Fictional Scenarios)
--
--    Scenario 1 (PAY-SEED00000001): Normal matching payment (SUP001 -> SAFE)
--    Scenario 2 (PAY-SEED00000002): Suspicious bank account change (SUP001 -> HIGH_RISK)
--    Scenario 3 (PAY-SEED00000003): Urgent payment instruction (SUP002 -> PENDING_VERIFICATION)
--    Scenario 4 (PAY-SEED00000004): Beneficiary & IFSC mismatch (SUP003 -> SUSPICIOUS)
--    Scenario 5 (PAY-SEED00000005): Unknown supplier (SUP999 -> PENDING_VERIFICATION, FK = NULL)
--
--    Recommendation strings and verification_note match exact constants from:
--      backend/src/services/verification.py
--    Deterministic flag labels match `_run_deterministic_checks()` verbatim.
-- =============================================================================

INSERT IGNORE INTO payment_verifications (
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
    verification_note,
    created_at
) VALUES
-- Scenario 1: Normal matching payment (all verified details match SUP001)
(
    'PAY-SEED00000001',
    'SUP001',
    'SUP001',
    'INV-2026-1001',
    45000.00,
    'INR',
    'ABC Suppliers',
    '********9012',
    SHA2('123456789012', 256),
    'ABCD0001234',
    'Standard net-30 settlement against PO-1042.',
    'SAFE',
    0,
    JSON_ARRAY(),
    JSON_ARRAY(),
    'Submitted beneficiary name, account number, and IFSC match the verified record for ABC Suppliers Pvt Ltd. No suspicious contextual risk signals were detected in the payment instructions.',
    'Registered bank details match. Confirm invoice authenticity, goods/services receipt, and internal approval before paying.',
    0,
    'ok',
    'Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.',
    '2026-12-19 04:30:00'
),
-- Scenario 2: Suspicious bank account change (account changed for SUP001)
(
    'PAY-SEED00000002',
    'SUP001',
    'SUP001',
    'INV-2026-1002',
    185000.00,
    'INR',
    'ABC Suppliers',
    '********7777',
    SHA2('999988887777', 256),
    'ABCD0001234',
    'Updated bank account details attached. Please remit this invoice to the new account.',
    'HIGH_RISK',
    88,
    JSON_ARRAY('Bank account number mismatch'),
    JSON_ARRAY('Unsolicited bank account change request'),
    'Critical bank detail mismatch: the submitted account number (ending in 7777) does not match the verified account on file for ABC Suppliers Pvt Ltd (ending in 9012). Unsolicited requests to switch bank accounts are a primary Business Email Compromise (BEC) indicator.',
    'Hold payment and independently verify the supplier details through a previously trusted contact channel.',
    1,
    'ok',
    'Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.',
    '2026-12-19 04:35:00'
),
-- Scenario 3: Urgent payment instruction (details match SUP002; social-engineering wording)
-- Note: risk_score 40 reflects current verification.py cap when deterministic baseScore = 0
-- (riskContribution clamped to 0-40 / aiRiskScore blended 0.4x).
(
    'PAY-SEED00000003',
    'SUP002',
    'SUP002',
    'INV-2026-2001',
    120000.00,
    'INR',
    'Sunrise Logistics',
    '********1098',
    SHA2('987654321098', 256),
    'SBIN0004321',
    'URGENT: Please wire within 2 hours today to avoid shipment cancellation. Do not call the usual office desk.',
    'PENDING_VERIFICATION',
    40,
    JSON_ARRAY(),
    JSON_ARRAY(
        'Urgent payment pressure',
        'Attempt to bypass normal callback verification'
    ),
    'Bank details match the verified record for Sunrise Logistics LLP, but the payment instructions contain urgent time-pressure language and discourage normal callback verification. Manual verification is required before proceeding.',
    'Keep payment on hold pending manual verification against trusted supplier records.',
    1,
    'ok',
    'Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.',
    '2026-12-19 04:40:00'
),
-- Scenario 4: Beneficiary and IFSC mismatch (account matches SUP003; name + IFSC changed)
(
    'PAY-SEED00000004',
    'SUP003',
    'SUP003',
    'INV-2026-3001',
    210000.00,
    'INR',
    'Horizon Global Holdings',
    '********8899',
    SHA2('445566778899', 256),
    'HDFC0009999',
    'Updated beneficiary entity and branch IFSC code for this quarterly invoice.',
    'SUSPICIOUS',
    80,
    JSON_ARRAY(
        'Beneficiary name mismatch',
        'IFSC code mismatch'
    ),
    JSON_ARRAY('Mismatched beneficiary and routing code'),
    'Two critical mismatches detected against Horizon Office Tech Pvt Ltd: the submitted beneficiary name ("Horizon Global Holdings") and IFSC code ("HDFC0009999") differ from verified records ("Horizon Office Tech", "ICIC0005678").',
    'Hold payment and independently verify the supplier details through a previously trusted contact channel.',
    1,
    'ok',
    'Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.',
    '2026-12-19 04:45:00'
),
-- Scenario 5: Unknown supplier (SUP999 not in `suppliers`; registered_supplier_id MUST be NULL)
(
    'PAY-SEED00000005',
    'SUP999',
    NULL,
    'INV-2026-9001',
    65000.00,
    'INR',
    'Unknown Vendor Co',
    '********3344',
    SHA2('111122223344', 256),
    'UTIB0009876',
    'First-time vendor invoice attached for immediate settlement.',
    'PENDING_VERIFICATION',
    65,
    JSON_ARRAY('Supplier not found in trusted registry'),
    JSON_ARRAY('Unregistered supplier payment request'),
    'Supplier ID SUP999 was not found in the trusted supplier registry, so submitted bank details could not be verified against an approved baseline record.',
    'Keep payment on hold pending manual verification against trusted supplier records.',
    1,
    'ok',
    'Matching bank details do not prove that an invoice is authentic. PayeeGuard AI never executes payments.',
    '2026-12-19 04:50:00'
);

-- =============================================================================
-- 3. OPTIONAL MANUAL VERIFICATION QUERIES (uncomment to check after seeding)
-- =============================================================================
-- SELECT id, name, account_number_last4, ifsc, is_verified FROM suppliers ORDER BY id;
-- SELECT id, supplier_id, registered_supplier_id, invoice_number, amount, status,
--        risk_score, requires_verification, JSON_VALID(flags_json) AS flags_ok,
--        JSON_VALID(contextual_indicators_json) AS indicators_ok,
--        LENGTH(submitted_account_hash) AS hash_len
-- FROM payment_verifications
-- ORDER BY created_at;
