import {
  INITIAL_PAYMENTS,
  INITIAL_SUPPLIERS,
  MOCK_VERIFICATION_RESPONSE,
} from './mockData';
import { normalizeRiskStatus, RISK_STATUS } from '../utils/risk';

const RAW_API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const FORCE_MOCK = String(import.meta.env.VITE_USE_MOCK || '').toLowerCase() === 'true';

/**
 * Temporary mock fallback mode is active only when VITE_API_URL is unset
 * or VITE_USE_MOCK=true. Once the Python Cloudflare Workers backend is running
 * (e.g. VITE_API_URL=http://localhost:8787), all requests go straight to the API.
 */
export const IS_MOCK_MODE = FORCE_MOCK;
export const API_BASE_URL = RAW_API_URL;

const ACCESS_TOKEN_KEY = 'payeeguard_access_token';

export function getStoredAccessToken() {
  try {
    return sessionStorage.getItem(ACCESS_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function clearStoredAccessToken() {
  try {
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // Session storage can be unavailable in restricted browser contexts.
  }
}

export function storeAccessToken(token) {
  try {
    if (token) sessionStorage.setItem(ACCESS_TOKEN_KEY, token);
  } catch {
    // Session storage can be unavailable in restricted browser contexts.
  }
}

export class ApiError extends Error {
  constructor(message, { status = null, code = '', details = [] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let apiConnectionState = 'unknown';
const apiConnectionListeners = new Set();

export function getApiConnectionState() {
  return apiConnectionState;
}

export function subscribeToApiConnectionState(listener) {
  apiConnectionListeners.add(listener);
  return () => apiConnectionListeners.delete(listener);
}

function setApiConnectionState(state) {
  if (apiConnectionState === state) return;
  apiConnectionState = state;
  apiConnectionListeners.forEach((listener) => listener());
}

const STORAGE_KEYS = {
  suppliers: 'payeeguard_mock_suppliers_v2',
  payments: 'payeeguard_mock_payments_v2',
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function loadStore(key, fallback) {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return [...fallback];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [...fallback];
  } catch {
    return [...fallback];
  }
}

function saveStore(key, value) {
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues in restricted browsing modes
  }
}

/**
 * Flexible normalizers to accept either camelCase or snake_case payloads
 * returned by the Python / Cloudflare Workers + MySQL backend.
 */
function normalizeSupplier(raw) {
  if (!raw || typeof raw !== 'object') return raw;
  const isVerified =
    typeof raw.isVerified === 'boolean'
      ? raw.isVerified
      : typeof raw.is_verified === 'boolean'
        ? raw.is_verified
        : raw.is_verified === 1 || raw.is_verified === '1';
  const accountNumberMasked =
    raw.accountNumberMasked ??
    raw.account_number_masked ??
    raw.accountNumber ??
    raw.account_number ??
    '';
  return {
    id: raw.id ?? raw.supplierId ?? raw.supplier_id ?? '',
    supplierName: raw.supplierName ?? raw.supplier_name ?? raw.name ?? '',
    beneficiaryName:
      raw.beneficiaryName ?? raw.beneficiary_name ?? raw.verifiedBeneficiaryName ?? '',
    accountNumberMasked: String(accountNumberMasked),
    accountNumber: String(raw.accountNumber ?? raw.account_number ?? ''),
    accountLast4: raw.accountLast4 ?? raw.account_last4 ?? '',
    ifsc: String(raw.ifsc ?? raw.ifscCode ?? raw.ifsc_code ?? '').toUpperCase(),
    bankName: raw.bankName ?? raw.bank_name ?? '',
    email:
      raw.email ??
      raw.emailAddress ??
      raw.email_address ??
      raw.verifiedContactEmail ??
      raw.verified_contact_email ??
      '',
    contactNumber:
      raw.contactNumber ??
      raw.contact_number ??
      raw.phone ??
      raw.verifiedContactPhone ??
      raw.verified_contact_phone ??
      '',
    isVerified,
    status: isVerified ? 'VERIFIED' : 'UNVERIFIED',
    createdAt: raw.createdAt ?? raw.created_at ?? null,
  };
}

function normalizePayment(raw, fallbackBody = {}) {
  if (!raw || typeof raw !== 'object') return raw;
  const merged = { ...fallbackBody, ...raw };
  const rawAmount = merged.amount;
  const hasAmount =
    (typeof rawAmount === 'number' || typeof rawAmount === 'string') &&
    String(rawAmount).trim() !== '';
  const amount =
    hasAmount &&
    Number.isFinite(Number(rawAmount))
      ? Number(rawAmount)
      : null;
  const rawFlags = merged.flags ?? merged.warningFlags ?? merged.warning_flags ?? [];
  const flags = Array.isArray(rawFlags)
    ? rawFlags
    : typeof rawFlags === 'string' && rawFlags.trim()
      ? rawFlags.split(',').map((item) => item.trim()).filter(Boolean)
      : [];

  return {
    id:
      merged.id ??
      merged.paymentId ??
      merged.payment_id ??
      merged.verificationId ??
      merged.verification_id ??
      merged.referenceId ??
      '',
    supplierId: merged.supplierId ?? merged.supplier_id ?? '',
    supplierName: merged.supplierName ?? merged.supplier_name ?? '',
    invoiceNumber: merged.invoiceNumber ?? merged.invoice_number ?? '',
    amount,
    beneficiaryName: merged.beneficiaryName ?? merged.beneficiary_name ?? '',
    accountNumber: String(
      merged.accountNumber ??
      merged.account_number ??
      merged.accountNumberMasked ??
      merged.account_number_masked ??
      ''
    ),
    accountNumberMasked: String(
      merged.accountNumberMasked ??
      merged.account_number_masked ??
      merged.accountNumber ??
      merged.account_number ??
      ''
    ),
    ifsc: String(merged.ifsc ?? merged.ifsc_code ?? '').toUpperCase(),
    paymentInstructions:
      merged.paymentInstructions ?? merged.payment_instructions ?? '',
    status: normalizeRiskStatus(merged.status ?? merged.riskLevel ?? merged.risk_level),
    riskScore: merged.riskScore ?? merged.risk_score ?? null,
    flags,
    aiExplanation:
      merged.aiExplanation ?? merged.ai_explanation ?? merged.explanation ?? '',
    recommendation:
      merged.recommendation ?? merged.recommendedAction ?? merged.recommended_action ?? '',
    requiresVerification: Boolean(
      merged.requiresVerification ??
        merged.requires_verification ??
        normalizeRiskStatus(merged.status) !== RISK_STATUS.SAFE
    ),
    isMockFallback: Boolean(merged.isMockFallback),
    registeredSupplier: merged.registeredSupplier ?? merged.registered_supplier ?? null,
    createdAt: merged.createdAt ?? merged.created_at ?? null,
  };
}

function computeMockDashboardStats(suppliers, payments) {
  const safeCount = payments.filter(
    (p) => normalizeRiskStatus(p.status) === RISK_STATUS.SAFE
  ).length;
  const suspiciousOnlyCount = payments.filter(
    (p) => normalizeRiskStatus(p.status) === RISK_STATUS.SUSPICIOUS
  ).length;
  const highRiskCount = payments.filter(
    (p) => normalizeRiskStatus(p.status) === RISK_STATUS.HIGH_RISK
  ).length;
  const pendingCount = payments.filter(
    (p) => normalizeRiskStatus(p.status) === RISK_STATUS.PENDING_VERIFICATION
  ).length;

  return {
    totalSuppliers: suppliers.length,
    totalPayments: payments.length,
    safePayments: safeCount,
    suspiciousPayments: suspiciousOnlyCount + highRiskCount,
    suspiciousOnlyCount,
    highRiskPayments: highRiskCount,
    pendingVerifications: pendingCount,
    recentPayments: payments.slice(0, 5),
    riskAlerts: payments
      .filter((p) => normalizeRiskStatus(p.status) !== RISK_STATUS.SAFE)
      .slice(0, 5),
  };
}

async function apiFetch(endpoint, options = {}) {
  const url = `${API_BASE_URL}${endpoint}`;
  if (apiConnectionState !== 'connected') {
    setApiConnectionState('checking');
  }

  const token = getStoredAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token && endpoint !== '/api/auth/login'
      ? { Authorization: `Bearer ${token}` }
      : {}),
    ...(options.headers || {}),
  };

  let response;
  try {
    response = await fetch(url, {
      headers,
      ...options,
      headers,
    });
  } catch (error) {
    setApiConnectionState('unavailable');
    throw new ApiError('Unable to reach the API.', { status: null, code: 'NETWORK_ERROR' });
  }
  setApiConnectionState('connected');

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    const payload = typeof data === 'object' && data ? data : {};
    const nested = payload.error && typeof payload.error === 'object' ? payload.error : null;
    const message =
      nested?.message ||
      payload.message ||
      payload.detail ||
      (typeof payload.error === 'string' ? payload.error : '') ||
      `Request failed with status ${response.status}`;
    if (response.status === 401) {
      clearStoredAccessToken();
      window.dispatchEvent(new Event('payeeguard:auth-expired'));
    }
    throw new ApiError(message, {
      status: response.status,
      code: nested?.code || payload.code || '',
      details: nested?.details || payload.details || [],
    });
  }

  return data;
}

export async function login(credentials) {
  const url = `${API_BASE_URL}/api/auth/login`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: credentials.username,
      password: credentials.password,
    }),
  });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();
  if (!response.ok) {
    const payload = typeof data === 'object' && data ? data : {};
    const nested = payload.error && typeof payload.error === 'object' ? payload.error : null;
    const message =
      nested?.message ||
      payload.message ||
      payload.detail ||
      (typeof payload.error === 'string' ? payload.error : '') ||
      `Login failed with status ${response.status}`;
    throw new ApiError(message, {
      status: response.status,
      code: nested?.code || payload.code || '',
      details: nested?.details || payload.details || [],
    });
  }
  return data;
}

/**
 * GET /api/suppliers
 */
export async function getSuppliers() {
  if (IS_MOCK_MODE) {
    await delay(250);
    return loadStore(STORAGE_KEYS.suppliers, INITIAL_SUPPLIERS).map(normalizeSupplier);
  }
  const data = await apiFetch('/api/suppliers');
  const list = Array.isArray(data) ? data : data.suppliers || data.data || [];
  return list.map(normalizeSupplier);
}

/**
 * GET /api/suppliers/{id}
 */
export async function getSupplierById(id) {
  if (IS_MOCK_MODE) {
    await delay(180);
    const suppliers = loadStore(STORAGE_KEYS.suppliers, INITIAL_SUPPLIERS);
    const found = suppliers.find((s) => s.id === id);
    if (!found) {
      throw new Error(`Supplier "${id}" was not found.`);
    }
    return normalizeSupplier(found);
  }
  const data = await apiFetch(`/api/suppliers/${encodeURIComponent(id)}`);
  return normalizeSupplier(data.supplier || data.data || data);
}

/**
 * POST /api/suppliers
 */
export async function registerSupplier(payload) {
  const body = {
    id: payload.id.trim(),
    name: payload.name?.trim() || payload.supplierName?.trim() || '',
    beneficiaryName: payload.beneficiaryName.trim(),
    accountNumber: payload.accountNumber.replace(/\s+/g, ''),
    ifsc: payload.ifsc.trim().toUpperCase(),
    bankName: payload.bankName?.trim() || undefined,
    verifiedContactEmail: payload.verifiedContactEmail?.trim() || payload.email?.trim() || undefined,
    verifiedContactPhone:
      payload.verifiedContactPhone?.trim() || payload.contactNumber?.trim() || undefined,
    notes: payload.notes?.trim() || undefined,
  };

  if (IS_MOCK_MODE) {
    await delay(350);
    const suppliers = loadStore(STORAGE_KEYS.suppliers, INITIAL_SUPPLIERS);
    const nextNumber = suppliers.length + 1;
    const newSupplier = normalizeSupplier({
      id: body.id || `SUP${String(nextNumber).padStart(3, '0')}`,
      name: body.name,
      beneficiaryName: body.beneficiaryName,
      accountNumberMasked: body.accountNumber,
      ifsc: body.ifsc,
      verifiedContactEmail: body.verifiedContactEmail,
      verifiedContactPhone: body.verifiedContactPhone,
      isVerified: false,
      createdAt: new Date().toISOString(),
    });
    saveStore(STORAGE_KEYS.suppliers, [newSupplier, ...suppliers]);
    return newSupplier;
  }

  const data = await apiFetch('/api/suppliers', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return normalizeSupplier(data.supplier || data.data || { ...body, ...data });
}

/**
 * POST /api/payments/verify
 *
 * Sends exact contract payload:
 * {
 *   supplierId, invoiceNumber, amount, beneficiaryName,
 *   accountNumber, ifsc, paymentInstructions
 * }
 *
 * In temporary mock fallback mode, returns a static placeholder sample response
 * (no fake client-side AI fraud detection logic is executed).
 */
export async function verifyPayment(payload) {
  const body = {
    supplierId: payload.supplierId,
    invoiceNumber: payload.invoiceNumber.trim(),
    amount: Number(payload.amount),
    beneficiaryName: payload.beneficiaryName.trim(),
    accountNumber: payload.accountNumber.replace(/\s+/g, ''),
    ifsc: payload.ifsc.trim().toUpperCase(),
    paymentInstructions: (payload.paymentInstructions || '').trim(),
  };

  if (IS_MOCK_MODE) {
    await delay(500);
    const suppliers = loadStore(STORAGE_KEYS.suppliers, INITIAL_SUPPLIERS);
    const supplier = suppliers.find((s) => s.id === body.supplierId);
    const payments = loadStore(STORAGE_KEYS.payments, INITIAL_PAYMENTS);

    const record = normalizePayment(
      {
        id: `MOCK-${1043 + payments.length}`,
        supplierName: supplier?.supplierName || '',
        registeredSupplier: supplier
          ? {
              beneficiaryName: supplier.beneficiaryName,
              accountNumber: supplier.accountNumber,
              ifsc: supplier.ifsc,
            }
          : null,
        ...MOCK_VERIFICATION_RESPONSE,
        isMockFallback: true,
        createdAt: new Date().toISOString(),
      },
      body
    );

    saveStore(STORAGE_KEYS.payments, [record, ...payments]);
    return record;
  }

  const response = await apiFetch('/api/payments/verify', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  return normalizePayment(response.result || response.data || response, body);
}

/**
 * GET /api/payments
 */
export async function getPayments() {
  if (IS_MOCK_MODE) {
    await delay(250);
    return loadStore(STORAGE_KEYS.payments, INITIAL_PAYMENTS).map((p) =>
      normalizePayment(p)
    );
  }
  const data = await apiFetch('/api/payments');
  const list = Array.isArray(data) ? data : data.payments || data.data || [];
  return list.map((p) => normalizePayment(p));
}

/**
 * GET /api/payments?limit={limit}&offset={offset}
 * Keeps pagination metadata for the Transaction History view.
 */
export async function getPaymentsPage({ limit = 10, offset = 0 } = {}) {
  const pageLimit = Math.max(1, Math.floor(Number(limit) || 10));
  const pageOffset = Math.max(0, Math.floor(Number(offset) || 0));

  if (IS_MOCK_MODE) {
    await delay(250);
    const allPayments = loadStore(STORAGE_KEYS.payments, INITIAL_PAYMENTS).map((p) =>
      normalizePayment(p)
    );
    const payments = allPayments.slice(pageOffset, pageOffset + pageLimit);
    return {
      payments,
      count: payments.length,
      total: allPayments.length,
      limit: pageLimit,
      offset: pageOffset,
    };
  }

  const response = await apiFetch(
    `/api/payments?limit=${pageLimit}&offset=${pageOffset}`
  );
  const payload =
    response &&
    typeof response === 'object' &&
    response.data &&
    !Array.isArray(response.data) &&
    typeof response.data === 'object'
      ? response.data
      : response;
  const records = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.payments)
      ? payload.payments
      : Array.isArray(payload?.data)
        ? payload.data
        : [];
  const parseNonnegativeInteger = (value) =>
    value !== null &&
    value !== undefined &&
    value !== '' &&
    Number.isFinite(Number(value)) &&
    Number(value) >= 0
      ? Math.floor(Number(value))
      : null;
  const parsedTotal =
    parseNonnegativeInteger(payload?.total) ??
    parseNonnegativeInteger(response?.total);
  const rawCount = payload?.count ?? response?.count;
  const parsedCount = parseNonnegativeInteger(rawCount) ?? records.length;

  return {
    payments: records.map((payment) => normalizePayment(payment)),
    count: parsedCount,
    total: parsedTotal,
    limit: pageLimit,
    offset: pageOffset,
  };
}

/**
 * GET /api/dashboard/stats
 */
export async function getDashboardStats() {
  if (IS_MOCK_MODE) {
    await delay(220);
    const suppliers = loadStore(STORAGE_KEYS.suppliers, INITIAL_SUPPLIERS);
    const payments = loadStore(STORAGE_KEYS.payments, INITIAL_PAYMENTS).map((p) =>
      normalizePayment(p)
    );
    return computeMockDashboardStats(suppliers, payments);
  }

  const raw = await apiFetch('/api/dashboard/stats');
  const stats = raw.stats || raw.data || raw;

  const statusBreakdown = stats.statusBreakdown ?? stats.status_breakdown ?? {};
  const recentRaw =
    stats.recentPayments ??
    stats.recent_payments ??
    stats.recentVerifications ??
    stats.recent_verifications ??
    [];
  const recentPayments = Array.isArray(recentRaw)
    ? recentRaw.map((p) => normalizePayment(p))
    : [];
  const alertsRaw =
    stats.riskAlerts ??
    stats.risk_alerts ??
    recentPayments.filter(
      (p) => normalizeRiskStatus(p.status) !== RISK_STATUS.SAFE
    );
  const breakdownSafe = statusBreakdown.SAFE ?? statusBreakdown.safe;
  const breakdownSuspicious =
    statusBreakdown.SUSPICIOUS ?? statusBreakdown.suspicious;
  const breakdownHighRisk =
    statusBreakdown.HIGH_RISK ?? statusBreakdown.high_risk;
  const breakdownPending =
    statusBreakdown.PENDING_VERIFICATION ??
    statusBreakdown.pending_verification;

  return {
    totalSuppliers: stats.totalSuppliers ?? stats.total_suppliers ?? null,
    totalPayments:
      stats.totalVerifications ??
      stats.total_verifications ??
      stats.totalPayments ??
      stats.total_payments ??
      stats.totalPaymentRequests ??
      stats.total_payment_requests ??
      null,
    safePayments:
      breakdownSafe ??
      stats.safePayments ??
      stats.safe_payments ??
      stats.safeTransactions ??
      stats.safe_transactions ??
      null,
    suspiciousPayments:
      breakdownSuspicious !== null &&
      breakdownSuspicious !== undefined &&
      breakdownHighRisk !== null &&
      breakdownHighRisk !== undefined
        ? Number(breakdownSuspicious) + Number(breakdownHighRisk)
        : breakdownSuspicious ??
          stats.suspiciousPayments ??
          stats.suspicious_payments ??
          stats.suspiciousTransactions ??
          stats.suspicious_transactions ??
          null,
    suspiciousOnlyCount:
      breakdownSuspicious ??
      stats.suspiciousOnlyCount ??
      stats.suspicious_only_count ??
      null,
    highRiskPayments:
      breakdownHighRisk ??
      stats.highRiskPayments ??
      stats.high_risk_payments ??
      stats.highRisk ??
      null,
    pendingVerifications:
      breakdownPending ??
      stats.pendingVerifications ??
      stats.pending_verifications ??
      stats.pendingPayments ??
      stats.pending_payments ??
      stats.pendingVerificationCount ??
      stats.pending_verification_count ??
      null,
    recentPayments,
    riskAlerts: Array.isArray(alertsRaw)
      ? alertsRaw.map((p) => normalizePayment(p))
      : null,
  };
}

/**
 * Reset temporary mock session data to initial seed records.
 */
export function resetMockData() {
  if (!IS_MOCK_MODE) return;
  saveStore(STORAGE_KEYS.suppliers, INITIAL_SUPPLIERS);
  saveStore(STORAGE_KEYS.payments, INITIAL_PAYMENTS);
}
