import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  Clock,
  ArrowLeft,
  Printer,
  Send,
  Sparkles,
  CheckCircle2,
  XCircle,
  ClipboardCheck,
  Copy,
  Check,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  Mail,
  Phone,
  FileText,
  Code2,
  Info,
  Scale,
  FlaskConical,
  CircleHelp,
} from 'lucide-react';
import { getPayments, getSupplierById } from '../services/api';
import {
  formatCurrency,
  formatDateTime,
  maskAccountNumber,
} from '../utils/format';
import {
  getRiskTheme,
  normalizeRiskStatus,
  RISK_SCALE_BANDS,
  RISK_STATUS,
} from '../utils/risk';
import RiskScoreGauge from '../components/RiskScoreGauge';
import StatusBadge from '../components/StatusBadge';
import {
  CardSkeleton,
  EmptyState,
  ErrorState,
} from '../components/FeedbackStates';

const STATUS_ICONS = {
  [RISK_STATUS.SAFE]: ShieldCheck,
  [RISK_STATUS.SUSPICIOUS]: AlertTriangle,
  [RISK_STATUS.HIGH_RISK]: ShieldAlert,
  [RISK_STATUS.PENDING_VERIFICATION]: Clock,
  [RISK_STATUS.UNKNOWN]: CircleHelp,
};

const BAND_DESCRIPTIONS = {
  LOW: 'The backend-provided score falls in the 0–30 numeric reference range.',
  REVIEW: 'The backend-provided score falls in the 31–60 numeric reference range.',
  SUSPICIOUS: 'The backend-provided score falls in the 61–80 numeric reference range.',
  HIGH_RISK: 'The backend-provided score falls in the 81–100 numeric reference range.',
};

const ANALYST_CHECKLIST_ITEMS = [
  {
    id: 'confirm-identity',
    title: 'Confirm supplier identity through an independently verified contact',
    detail: 'Use contact information confirmed through a known-good source, not solely from the payment request.',
  },
  {
    id: 'verify-bank-change',
    title: 'Independently verify bank-detail changes',
    detail: 'Cross-check any updated account number or IFSC against signed onboarding documentation.',
  },
  {
    id: 'review-instructions',
    title: 'Review the invoice and payment instructions',
    detail: 'Inspect for unexpected urgency, redirection language, or altered remittance terms.',
  },
  {
    id: 'obtain-approval',
    title: 'Obtain the required approval before proceeding',
    detail: 'Record secondary finance or security sign-off before releasing funds.',
  },
];

function getFlagContextNote(flagText, hasSupplierComparison) {
  const lower = String(flagText || '').toLowerCase();
  if (
    (lower.includes('account') ||
      lower.includes('ifsc') ||
      lower.includes('beneficiary')) &&
    hasSupplierComparison
  ) {
    return 'Compare the exact registered and submitted values in Bank Detail Comparison below.';
  }
  if (lower.includes('instruction') || lower.includes('urgent')) {
    return 'Review the verbatim text in Submitted Payment Instructions below.';
  }
  return 'Flag returned directly by the payment verification response.';
}

function renderVisualDiff(submitted, registered, isMatch) {
  const subStr = String(submitted || '');
  const regStr = String(registered || '');
  if (!subStr) return '—';
  if (isMatch || !regStr) return subStr;

  return (
    <span className="inline-flex flex-wrap">
      {subStr.split('').map((char, idx) => {
        const differs = regStr[idx] !== char;
        return (
          <span
            key={idx}
            className={
              differs
                ? 'rounded-[2px] bg-red-500/25 px-[1px] font-semibold text-red-200 print:bg-transparent print:text-red-800 print:underline'
                : ''
            }
          >
            {char}
          </span>
        );
      })}
    </span>
  );
}

function CopyButton({ value, label = 'Copy', copiedLabel = 'Copied', className = '' }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  };

  if (!value) return null;

  return (
    <button
      type="button"
      onClick={handleCopy}
      className={`no-print inline-flex items-center gap-1.5 rounded-lg text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${className}`}
      aria-label={`${label}: ${value}`}
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span className="text-emerald-300">{copiedLabel}</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

function ReportLoadingSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading verification report">
      <div className="card h-44 p-6">
        <div className="skeleton-bar h-3.5 w-40" />
        <div className="skeleton-bar mt-4 h-8 w-64" />
        <div className="skeleton-bar mt-3 h-4 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <CardSkeleton lines={5} />
        </div>
        <div className="space-y-5 lg:col-span-8">
          <CardSkeleton lines={4} />
          <CardSkeleton lines={3} />
          <CardSkeleton lines={4} />
        </div>
      </div>
      <span className="sr-only">Loading verification report...</span>
    </div>
  );
}

export default function VerificationResult() {
  const { id } = useParams();
  const location = useLocation();

  const [result, setResult] = useState(location.state?.result || null);
  const [supplier, setSupplier] = useState(
    location.state?.registeredSupplier ||
      location.state?.result?.registeredSupplier ||
      null
  );
  const [loading, setLoading] = useState(!location.state?.result);
  const [supplierLoading, setSupplierLoading] = useState(false);
  const [error, setError] = useState('');

  const [revealAccounts, setRevealAccounts] = useState(false);
  const [checkedItems, setCheckedItems] = useState({});
  const [showRawJson, setShowRawJson] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadMissingResult() {
      setCheckedItems({});
      setRevealAccounts(false);
      setShowRawJson(false);

      if (location.state?.result) {
        setResult(location.state.result);
        setSupplier(
          location.state?.registeredSupplier ||
            location.state?.result?.registeredSupplier ||
            null
        );
        setError('');
        setLoading(false);
        return;
      }

      setSupplier(null);
      setLoading(true);
      setError('');
      try {
        const cachedRaw = sessionStorage.getItem('payeeguard_last_result');
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (
            cached &&
            typeof cached === 'object' &&
            (!id || id === 'result' || String(cached.id) === String(id))
          ) {
            if (active) {
              setResult(cached);
              setSupplier(cached.registeredSupplier || null);
              setLoading(false);
              return;
            }
          }
        }

        const payments = await getPayments();
        const found =
          payments.find((p) => String(p.id) === String(id)) ||
          (id === 'result' || !id ? payments[0] : null);
        if (active) {
          setResult(found || null);
          setSupplier(found?.registeredSupplier || null);
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'Unable to load verification report.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadMissingResult();
    return () => {
      active = false;
    };
  }, [id, location.state]);

  useEffect(() => {
    let active = true;

    async function loadSupplierDetails() {
      if (!result?.supplierId) return;
      if (supplier?.accountNumber && supplier?.ifsc && supplier?.email) return;

      setSupplierLoading(true);
      try {
        const fetched = await getSupplierById(result.supplierId);
        if (active && fetched) {
          setSupplier((prev) => ({ ...(prev || {}), ...fetched }));
        }
      } catch {
        // Non-blocking: never fabricate verified supplier details
      } finally {
        if (active) setSupplierLoading(false);
      }
    }

    loadSupplierDetails();
    return () => {
      active = false;
    };
  }, [result?.supplierId, supplier?.accountNumber, supplier?.ifsc, supplier?.email]);

  const rawScore = result?.riskScore;
  const numericScore = Number(rawScore);
  const hasScore =
    rawScore !== null &&
    rawScore !== undefined &&
    rawScore !== '' &&
    Number.isFinite(numericScore);
  const clampedScore = hasScore ? Math.min(Math.max(numericScore, 0), 100) : null;

  const activeBand = useMemo(() => {
    if (!hasScore) return null;
    return (
      RISK_SCALE_BANDS.find(
        (band) => clampedScore >= band.min && clampedScore <= band.max
      ) || null
    );
  }, [hasScore, clampedScore]);

  const rawJsonText = useMemo(() => {
    if (!result) return '';
    try {
      return JSON.stringify(result, null, 2);
    } catch {
      return String(result);
    }
  }, [result]);

  if (loading) return <ReportLoadingSkeleton />;

  if (error) {
    return (
      <ErrorState
        title="Unable to load verification report"
        message={error}
        onRetry={() => window.location.reload()}
      />
    );
  }

  if (!result) {
    return (
      <EmptyState
        icon={FileText}
        title="Verification report not found"
        description="No report matched this reference. Submit a payment request for verification or select a record from Transaction History."
        action={
          <div className="flex flex-wrap justify-center gap-2.5">
            <Link to="/payments" className="btn-secondary">
              Transaction History
            </Link>
            <Link to="/payments/new" className="btn-primary">
              <Send className="h-4 w-4" aria-hidden="true" />
              Verify Payment
            </Link>
          </div>
        }
      />
    );
  }

  const normalizedStatus = normalizeRiskStatus(result.status);
  const theme = getRiskTheme(normalizedStatus);
  const StatusIcon = STATUS_ICONS[normalizedStatus];
  const flags = Array.isArray(result.flags) ? result.flags.filter(Boolean) : [];
  const requiresVerification = Boolean(result.requiresVerification);
  const referenceId = result.id || null;
  const displaySupplierName =
    supplier?.supplierName || result.supplierName || result.beneficiaryName || 'Supplier';
  const hasSupplierBankDetails = Boolean(
    supplier && (supplier.beneficiaryName || supplier.accountNumber || supplier.ifsc)
  );

  const comparisonRows = hasSupplierBankDetails
    ? [
        {
          label: 'Beneficiary Name',
          registered: supplier.beneficiaryName || null,
          submitted: result.beneficiaryName || null,
          mono: false,
          isAccount: false,
          comparable: Boolean(supplier.beneficiaryName && result.beneficiaryName),
          match:
            String(supplier.beneficiaryName || '').trim().toLowerCase() ===
            String(result.beneficiaryName || '').trim().toLowerCase(),
        },
        {
          label: 'Bank Account Number',
          registered: supplier.accountNumber || null,
          submitted: result.accountNumber || null,
          mono: true,
          isAccount: true,
          comparable: Boolean(supplier.accountNumber && result.accountNumber),
          match:
            String(supplier.accountNumber || '').replace(/\s+/g, '') ===
            String(result.accountNumber || '').replace(/\s+/g, ''),
        },
        {
          label: 'IFSC Code',
          registered: supplier.ifsc ? String(supplier.ifsc).trim().toUpperCase() : null,
          submitted: result.ifsc ? String(result.ifsc).trim().toUpperCase() : null,
          mono: true,
          isAccount: false,
          comparable: Boolean(supplier.ifsc && result.ifsc),
          match:
            String(supplier.ifsc || '').trim().toUpperCase() ===
            String(result.ifsc || '').trim().toUpperCase(),
        },
      ]
    : [];

  const completedChecklistCount = ANALYST_CHECKLIST_ITEMS.filter(
    (item) => checkedItems[item.id]
  ).length;

  const toggleChecklistItem = (itemId) => {
    setCheckedItems((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  return (
    <div className="space-y-6">
      {/* 1. Cyber Investigation Report Masthead */}
      <section className="relative overflow-hidden rounded-2xl border border-white/[0.1] bg-gradient-to-br from-cyber-900 via-navy-900 to-accent-700/20 text-white shadow-panel backdrop-blur-xl print:border-slate-300 print:bg-white print:bg-none print:text-slate-900 print:shadow-none">
        <div className={`h-1 w-full ${theme.barClass}`} aria-hidden="true" />
        <div
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full blur-3xl print:hidden"
          style={{ background: theme.glowColor }}
          aria-hidden="true"
        />

        <div className="relative p-5 sm:p-6 lg:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.11em] text-brand-300 print:text-slate-600">
                <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
                Payment Security Report
              </span>
              {result.isMockFallback && (
                <span className="inline-flex items-center gap-1 rounded-full bg-yellow-500/15 px-2.5 py-0.5 text-[10.5px] font-medium text-yellow-200 ring-1 ring-inset ring-yellow-400/30 print:border print:border-yellow-500 print:bg-yellow-50 print:text-yellow-900">
                  <FlaskConical className="h-3 w-3" aria-hidden="true" />
                  Mock Preview
                </span>
              )}
            </div>

            {referenceId && (
              <div className="flex items-center gap-2 text-xs text-slate-300 print:text-slate-600">
                <span className="text-slate-400">Ref:</span>
                <code className="rounded-md border border-white/[0.1] bg-white/[0.06] px-2 py-0.5 font-mono text-[11.5px] text-white print:border-slate-300 print:bg-slate-100 print:text-slate-900">
                  {referenceId}
                </code>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl print:text-slate-900">
                  {result.invoiceNumber || referenceId || 'Verification Report'}
                </h2>
                <StatusBadge status={normalizedStatus} size="md" showCode />
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-slate-300 print:text-slate-700">
                <span className="font-semibold text-white print:text-slate-900">
                  {displaySupplierName}
                </span>
                {result.supplierId && (
                  <span className="font-mono text-xs text-slate-400 print:text-slate-600">
                    {result.supplierId}
                  </span>
                )}
                <span className="text-slate-500" aria-hidden="true">
                  •
                </span>
                <span className="text-xs sm:text-sm">
                  Screened {formatDateTime(result.createdAt)}
                </span>
              </div>
            </div>

            <div className="shrink-0 lg:text-right">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 print:text-slate-500">
                Payment Amount
              </div>
              <div className="mt-0.5 text-3xl font-extrabold tracking-tight text-white tabular-nums sm:text-4xl print:text-slate-900">
                {formatCurrency(result.amount)}
              </div>
              <div className="mt-1 text-xs font-medium text-slate-300 print:text-slate-600">
                {requiresVerification
                  ? 'Independent verification required'
                  : 'Cleared without extra verification'}
              </div>
            </div>
          </div>
        </div>

        {/* Masthead Action Bar */}
        <div className="no-print flex flex-col gap-3 border-t border-white/[0.08] bg-cyber-950/60 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-7">
          <Link
            to="/payments"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Transaction History
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {referenceId && (
              <CopyButton
                value={referenceId}
                label="Copy Reference"
                copiedLabel="Reference Copied"
                className="border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-slate-100 hover:bg-white/[0.1]"
              />
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-secondary px-3 py-1.5 text-xs"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print Report
            </button>
            <Link
              to="/payments/new"
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              Verify Another Payment
            </Link>
          </div>
        </div>
      </section>

      {result.isMockFallback && (
        <div className="flex items-start gap-2.5 rounded-xl border border-yellow-400/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-100 backdrop-blur-sm print:border-yellow-500 print:bg-yellow-50 print:text-yellow-900">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-yellow-300" aria-hidden="true" />
          <p>
            <strong>Temporary Mock Fallback:</strong> This report displays a
            static preview response because no live backend URL is configured in{' '}
            <code className="rounded bg-yellow-400/15 px-1 py-0.5 font-mono text-xs">
              VITE_API_URL
            </code>
            .
          </p>
        </div>
      )}

      {/* Main Investigation Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* LEFT RAIL */}
        <aside className="space-y-5 xl:col-span-4">
          {/* 2. Risk Assessment */}
          <section className="card overflow-hidden">
            <div className="border-b border-white/[0.07] px-6 py-4">
              <p className="section-eyebrow">Risk Assessment</p>
              <h3 className="mt-0.5 text-sm font-semibold text-white print:text-slate-900">
                Backend Fraud Score
              </h3>
            </div>

            <div className="p-6">
              <RiskScoreGauge
                score={result.riskScore}
                status={normalizedStatus}
              />

              <p className="mt-4 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3.5 py-2.5 text-xs leading-relaxed text-slate-300 print:border-slate-200 print:bg-slate-50 print:text-slate-700">
                {activeBand
                  ? BAND_DESCRIPTIONS[activeBand.key]
                  : 'No numeric risk score was returned by the backend for this payment.'}
              </p>

              <dl className="mt-5 space-y-3 border-t border-white/[0.07] pt-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Severity Label</dt>
                  <dd className={`font-semibold ${theme.textClass} print:text-slate-900`}>
                    {theme.label}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">API Status</dt>
                  <dd className="rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[11px] font-medium text-white print:bg-slate-100 print:text-slate-900">
                    {theme.code}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Independent Verification</dt>
                  <dd className="font-semibold text-white print:text-slate-900">
                    {requiresVerification ? 'Required' : 'Not Required'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-slate-400">Returned Risk Flags</dt>
                  <dd className="font-semibold text-white tabular-nums print:text-slate-900">
                    {flags.length}
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          {/* Supplier Contact Details */}
          {(supplier?.contactNumber || supplier?.email) && (
            <section className="card overflow-hidden">
              <div className="border-b border-white/[0.07] px-6 py-4">
                <p className="section-eyebrow">Out-of-Band Contact</p>
                <h3 className="mt-0.5 text-sm font-semibold text-white print:text-slate-900">
                  Supplier Contact Details
                </h3>
              </div>
              <div className="space-y-3 p-6 text-sm">
                <p className="text-xs text-slate-400">
                  Contact details on file; confirm them independently before relying on them.
                </p>
                {supplier.contactNumber && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Phone className="h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
                      <span className="truncate font-mono text-xs font-medium text-white print:text-slate-900">
                        {supplier.contactNumber}
                      </span>
                    </div>
                    <CopyButton
                      value={supplier.contactNumber}
                      label="Copy"
                      className="px-2 py-1 text-brand-300 hover:bg-white/[0.08]"
                    />
                  </div>
                )}
                {supplier.email && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Mail className="h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
                      <span className="truncate text-xs font-medium text-white print:text-slate-900">
                        {supplier.email}
                      </span>
                    </div>
                    <CopyButton
                      value={supplier.email}
                      label="Copy"
                      className="px-2 py-1 text-brand-300 hover:bg-white/[0.08]"
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Metadata */}
          <section className="card p-6">
            <p className="section-eyebrow">Report Metadata</p>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-400">Supplier ID</dt>
                <dd className="font-mono font-medium text-white print:text-slate-900">
                  {result.supplierId || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-400">Invoice Number</dt>
                <dd className="font-mono font-medium text-white print:text-slate-900">
                  {result.invoiceNumber || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-400">Reference ID</dt>
                <dd className="truncate font-mono font-medium text-white print:text-slate-900">
                  {referenceId || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-400">Screened At</dt>
                <dd className="text-right font-medium text-white print:text-slate-900">
                  {formatDateTime(result.createdAt)}
                </dd>
              </div>
            </dl>
          </section>
        </aside>

        {/* RIGHT DOSSIER */}
        <div className="space-y-5 xl:col-span-8">
          <div className="card divide-y divide-white/[0.07] overflow-hidden">
            {/* 4. AI Analysis */}
            <section className="relative p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500/25 to-accent-500/25 text-accent-300 ring-1 ring-inset ring-accent-400/25">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold text-white print:text-slate-900">
                    AI Analysis
                  </h3>
                </div>
                <span className="section-eyebrow">Backend Finding</span>
              </div>

              <p className="mt-3.5 text-[14.5px] leading-relaxed text-slate-200 print:text-slate-800">
                {result.aiExplanation ||
                  'No AI explanation was returned by the backend for this verification request.'}
              </p>

              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-medium text-slate-300 print:border-slate-300 print:bg-slate-100 print:text-slate-800">
                  <Scale className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  Status: <strong className="text-white print:text-slate-900">{theme.label}</strong>
                </span>
                {flags.length > 0 && (
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-medium text-slate-300 print:border-slate-300 print:bg-slate-100 print:text-slate-800">
                    <AlertTriangle className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />
                  {flags.length} backend flag{flags.length === 1 ? '' : 's'}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 font-medium text-slate-300 print:border-slate-300 print:bg-slate-100 print:text-slate-800">
                  <ShieldCheck className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
                  {requiresVerification
                    ? 'Hold pending independent verification'
                    : 'No independent verification required'}
                </span>
              </div>

              {/* Next Action */}
              <div className="mt-5 rounded-xl border border-brand-400/25 border-l-4 border-l-brand-400 bg-gradient-to-r from-brand-500/15 via-brand-500/10 to-accent-500/10 p-4 print:border-blue-300 print:bg-blue-50">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-brand-300 print:text-blue-900">
                  <ClipboardCheck className="h-4 w-4 text-brand-300 print:text-blue-700" aria-hidden="true" />
                  Recommended Next Action
                </div>
                <p className="mt-1.5 text-sm font-medium leading-relaxed text-white print:text-slate-900">
                  {result.recommendation ||
                    'No recommendation was returned by the backend.'}
                </p>
              </div>
            </section>

            {/* 3. Risk Indicators */}
            <section className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-white print:text-slate-900">
                    Risk Indicators
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Flags returned by the backend; no additional severity is inferred in this report.
                  </p>
                </div>
                {flags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                    <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-brand-200 ring-1 ring-inset ring-brand-400/30">
                      {flags.length} returned
                    </span>
                  </div>
                )}
              </div>

              {flags.length === 0 ? (
                <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-4 py-3.5 text-sm text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                  <span>
                    No risk indicators or warning flags were returned for this payment request.
                  </span>
                </div>
              ) : (
                <ul className="mt-4 space-y-2.5">
                  {flags.map((flag, idx) => {
                    return (
                      <li
                        key={`${flag}-${idx}`}
                        className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3"
                      >
                        <Info
                          className="mt-0.5 h-4 w-4 shrink-0 text-brand-300"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-medium text-white print:text-slate-900">
                              {flag}
                            </span>
                            <span className="shrink-0 rounded-full bg-white/[0.07] px-2 py-0.5 text-[10.5px] font-semibold text-slate-300">
                              Backend flag
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-slate-400 print:text-slate-600">
                            {getFlagContextNote(flag, hasSupplierBankDetails)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Payment Instructions */}
            <section className="bg-white/[0.02] p-6">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-slate-400" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-white print:text-slate-900">
                  Submitted Payment Instructions
                </h3>
              </div>
              <blockquote className="mt-2.5 rounded-xl border border-white/[0.08] bg-cyber-900/70 px-4 py-3 text-sm leading-relaxed text-slate-200 print:border-slate-300 print:bg-slate-50 print:text-slate-800">
                {result.paymentInstructions ||
                  'No payment instructions were included with this request.'}
              </blockquote>
            </section>
          </div>

          {/* 5. Bank Detail Comparison */}
          <section className="card overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-white/[0.07] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-base font-semibold text-white print:text-slate-900">
                  Bank Detail Comparison
                </h3>
                <p className="mt-0.5 text-xs text-slate-400">
                  Supplier details on file compared side-by-side with submitted payment details
                </p>
              </div>

              {hasSupplierBankDetails && (
                <button
                  type="button"
                  onClick={() => setRevealAccounts((prev) => !prev)}
                  className="no-print btn-secondary px-3 py-1.5 text-xs"
                  aria-pressed={revealAccounts}
                >
                  {revealAccounts ? (
                    <>
                      <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      Mask Account Numbers
                    </>
                  ) : (
                    <>
                      <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      Reveal Account Numbers
                    </>
                  )}
                </button>
              )}
            </div>

            {supplierLoading ? (
              <div className="p-6">
                <CardSkeleton lines={3} showHeader={false} className="border-0 bg-transparent p-0 shadow-none" />
              </div>
            ) : !hasSupplierBankDetails ? (
              <div className="p-6">
                <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 text-sm text-slate-300">
                  Supplier bank details on file are unavailable for comparison. Submitted payment
                  details are shown below for reference.
                </div>
                <dl className="mt-4 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
                  <div>
                    <dt className="text-xs font-medium text-slate-400">
                      Submitted Beneficiary
                    </dt>
                    <dd className="mt-1 font-medium text-white print:text-slate-900">
                      {result.beneficiaryName || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-400">
                      Submitted Account
                    </dt>
                    <dd className="mt-1 font-mono font-medium text-white tabular-nums print:text-slate-900">
                      {maskAccountNumber(result.accountNumber)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-slate-400">
                      Submitted IFSC
                    </dt>
                    <dd className="mt-1 font-mono font-medium text-white print:text-slate-900">
                      {result.ifsc || '—'}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[580px] divide-y divide-white/[0.07] text-left text-sm">
                  <thead className="bg-white/[0.025]">
                    <tr>
                      <th className="table-th">Field</th>
                      <th className="table-th">Supplier Record (on file)</th>
                      <th className="table-th">Submitted Payment</th>
                      <th className="table-th text-right">Comparison</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {comparisonRows.map((row) => {
                      const isMismatch = row.comparable && !row.match;
                      const displayReg = row.isAccount
                        ? revealAccounts
                          ? row.registered || '—'
                          : maskAccountNumber(row.registered)
                        : row.registered || '—';
                      const displaySub = row.isAccount
                        ? revealAccounts
                          ? row.submitted || '—'
                          : maskAccountNumber(row.submitted)
                        : row.submitted || '—';

                      return (
                        <tr
                          key={row.label}
                          className={isMismatch ? 'bg-red-500/[0.07]' : ''}
                        >
                          <td className="px-5 py-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
                            {row.label}
                          </td>
                          <td
                            className={`px-5 py-4 text-slate-100 print:text-slate-900 ${
                              row.mono ? 'font-mono text-[13px] tabular-nums' : 'font-medium'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span>{displayReg}</span>
                              {row.isAccount && revealAccounts && row.registered && (
                                <CopyButton
                                  value={row.registered}
                                  label="Copy"
                                  className="px-1.5 py-0.5 text-brand-300 hover:bg-white/[0.08]"
                                />
                              )}
                            </div>
                          </td>
                          <td
                            className={`px-5 py-4 ${
                              isMismatch ? 'text-red-300' : 'text-slate-100'
                            } ${row.mono ? 'font-mono text-[13px] tabular-nums' : 'font-medium'} print:text-slate-900`}
                          >
                            {row.isAccount && !revealAccounts
                              ? displaySub
                              : renderVisualDiff(displaySub, displayReg, !isMismatch)}
                          </td>
                          <td className="px-5 py-4 text-right">
                            {!row.comparable ? (
                              <span className="inline-flex items-center rounded-full bg-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-slate-300">
                                Unavailable
                              </span>
                            ) : row.match ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                Matched
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-red-300 ring-1 ring-inset ring-red-400/30">
                                <XCircle className="h-3 w-3" aria-hidden="true" />
                                Mismatch
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 6. Analyst Verification Checklist */}
          {requiresVerification && (
            <section className="card overflow-hidden">
              <div className="flex flex-col gap-2 border-b border-white/[0.07] px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-white print:text-slate-900">
                    Verification Checklist
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Complete these independent checks before authorizing the payment
                  </p>
                </div>
                <span className="inline-flex items-center self-start rounded-full bg-brand-500/15 px-2.5 py-1 text-xs font-semibold text-brand-200 ring-1 ring-inset ring-brand-400/25 tabular-nums sm:self-auto">
                  {completedChecklistCount} / {ANALYST_CHECKLIST_ITEMS.length} completed
                </span>
              </div>

              <div className="h-1 w-full bg-white/[0.06]" aria-hidden="true">
                <div
                  className="h-full bg-gradient-to-r from-brand-500 to-accent-500 transition-all duration-300"
                  style={{
                    width: `${(completedChecklistCount / ANALYST_CHECKLIST_ITEMS.length) * 100}%`,
                  }}
                />
              </div>

              <ul className="divide-y divide-white/[0.05]">
                {ANALYST_CHECKLIST_ITEMS.map((item) => {
                  const checked = Boolean(checkedItems[item.id]);
                  return (
                    <li key={item.id}>
                      <label className="flex cursor-pointer items-start gap-3.5 px-6 py-3.5 transition-colors hover:bg-white/[0.03]">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChecklistItem(item.id)}
                          className="mt-0.5 h-4 w-4 rounded border-white/25 bg-cyber-900 text-brand-500 focus:ring-brand-400"
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-sm font-medium ${
                              checked
                                ? 'text-slate-500 line-through'
                                : 'text-white print:text-slate-900'
                            }`}
                          >
                            {item.title}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-400">
                            {item.detail}
                          </p>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>

              <div className="border-t border-white/[0.06] bg-white/[0.02] px-6 py-2.5 text-[11.5px] text-slate-400">
                Analyst note: This interactive checklist is stored only in your
                current view and does not modify the backend payment status.
              </div>
            </section>
          )}

          {/* 7. Raw Backend Response Inspector */}
          <section className="no-print card overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRawJson((prev) => !prev)}
              aria-expanded={showRawJson}
              className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left transition-colors hover:bg-white/[0.03]"
            >
              <div className="flex items-center gap-2.5">
                <Code2 className="h-4 w-4 text-accent-300" aria-hidden="true" />
                <div>
                  <div className="text-sm font-semibold text-white">
                    Raw Backend Response
                  </div>
                  <div className="text-xs text-slate-400">
                    Inspect the unmodified JSON data returned for this report
                  </div>
                </div>
              </div>
              {showRawJson ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              )}
            </button>

            {showRawJson && (
              <div className="border-t border-white/[0.07] bg-cyber-950 p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    JSON Payload
                  </span>
                  <CopyButton
                    value={rawJsonText}
                    label="Copy JSON"
                    copiedLabel="Copied"
                    className="border border-white/[0.12] bg-white/[0.05] px-2.5 py-1 text-slate-200 hover:bg-white/[0.1]"
                  />
                </div>
                <pre className="max-h-96 overflow-auto rounded-xl border border-white/[0.06] bg-black/30 p-4 font-mono text-xs leading-relaxed text-brand-200">
                  {rawJsonText}
                </pre>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
