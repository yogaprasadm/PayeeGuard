-- PayeeGuard AI - MySQL 8.0+ Database Schema
-- Coordinate any schema changes with Member 4 (Database / Hyperdrive).
-- NOTE: No real bank account details or production credentials belong in this file.

CREATE TABLE IF NOT EXISTS suppliers (
    id VARCHAR(64) NOT NULL,
    name VARCHAR(255) NOT NULL,
    beneficiary_name VARCHAR(255) NOT NULL,
    account_number VARCHAR(64) NOT NULL,
    account_number_last4 VARCHAR(4) NOT NULL,
    ifsc VARCHAR(20) NOT NULL,
    bank_name VARCHAR(255) NULL,
    verified_contact_email VARCHAR(255) NULL,
    verified_contact_phone VARCHAR(64) NULL,
    is_verified TINYINT(1) NOT NULL DEFAULT 1,
    notes TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_suppliers_verified (is_verified),
    INDEX idx_suppliers_created_at (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS payment_verifications (
    id VARCHAR(64) NOT NULL,
    supplier_id VARCHAR(64) NOT NULL,
    registered_supplier_id VARCHAR(64) NULL,
    invoice_number VARCHAR(128) NOT NULL,
    amount DECIMAL(15, 2) NOT NULL,
    currency VARCHAR(8) NOT NULL DEFAULT 'INR',
    submitted_beneficiary_name VARCHAR(255) NOT NULL,
    submitted_account_number_masked VARCHAR(64) NOT NULL,
    submitted_account_hash VARCHAR(64) NOT NULL,
    submitted_ifsc VARCHAR(20) NOT NULL,
    payment_instructions TEXT NULL,
    status ENUM('SAFE', 'SUSPICIOUS', 'HIGH_RISK', 'PENDING_VERIFICATION') NOT NULL,
    risk_score INT NOT NULL,
    flags_json JSON NOT NULL,
    contextual_indicators_json JSON NULL,
    ai_explanation TEXT NULL,
    recommendation TEXT NOT NULL,
    requires_verification TINYINT(1) NOT NULL DEFAULT 0,
    ai_module_status VARCHAR(32) NOT NULL DEFAULT 'ok',
    verification_note TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    INDEX idx_payments_supplier_created (supplier_id, created_at),
    INDEX idx_payments_status_created (status, created_at),
    INDEX idx_payments_invoice (supplier_id, invoice_number),
    INDEX idx_payments_created_at (created_at),
    CONSTRAINT fk_payments_registered_supplier
        FOREIGN KEY (registered_supplier_id) REFERENCES suppliers(id)
        ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Demo seed suppliers (fictional data for hackathon testing only)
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
);
