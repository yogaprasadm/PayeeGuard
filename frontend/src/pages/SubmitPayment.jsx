import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Send,
  ShieldCheck,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Building2,
  Search,
  ChevronDown,
  Check,
  X,
  Copy,
  FileText,
  Landmark,
  Info,
  FlaskConical,
  ShieldAlert,
} from 'lucide-react';
import { getSuppliers, IS_MOCK_MODE, verifyPayment } from '../services/api';
import {
  formatCurrency,
  formatIfsc,
  maskAccountNumber,
} from '../utils/format';
import {
  CardSkeleton,
  EmptyState,
  ErrorState,
} from '../components/FeedbackStates';
import { useNotifications } from '../context/NotificationsContext';

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

// Fictional demo account numbers for hackathon testing only.
// Replace these values with the matching registered test accounts in your demo data.
const DEMO_ACCOUNT_NUMBERS = {
  SUP001: '123456789012',
  SUP003: '987654321012',
};

const getDemoAccountNumber = (supplier) => {
  const supplierId = String(supplier?.id ?? '').trim().toUpperCase();
  // Prefer a full account number supplied by the registered supplier record.
  // Do not use masked values such as ********8899 as payment account numbers.
  const accountNumber = String(supplier?.accountNumber ?? '').trim();
  if (/^\d{6,20}$/.test(accountNumber)) return accountNumber;
  return DEMO_ACCOUNT_NUMBERS[supplierId] || '';
};

function CopyMiniButton({ value }) {
  const [copied, setCopied] = useState(false);
  const [copyUnavailable, setCopyUnavailable] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      setCopied(true);
      setCopyUnavailable(false);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopyUnavailable(true);
      setTimeout(() => setCopyUnavailable(false), 2400);
    }
  };

  if (!value) return null;

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
      aria-label="Copy registered bank account number"
      title={copyUnavailable ? 'Clipboard access is unavailable' : undefined}
    >
      {copyUnavailable ? (
        <>
          <Info className="h-3 w-3 text-yellow-300" aria-hidden="true" />
          <span className="text-yellow-200">Unavailable</span>
        </>
      ) : copied ? (
        <>
          <Check className="h-3 w-3 text-emerald-400" aria-hidden="true" />
          <span className="text-emerald-300">Copied</span>
        </>
      ) : (
        <>
          <Copy className="h-3 w-3" aria-hidden="true" />
          <span>Copy</span>
        </>
      )}
    </button>
  );
}

function StepBadge({ number }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-accent-600 text-xs font-bold text-white shadow-glow">
      {number}
    </span>
  );
}

function SearchableSupplierSelect({
  suppliers,
  selectedId,
  onSelect,
  error,
  disabled,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);

  const selected = useMemo(
    () => suppliers.find((s) => s.id === selectedId) || null,
    [suppliers, selectedId]
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return suppliers;
    return suppliers.filter((s) =>
      [s.id, s.supplierName, s.beneficiaryName, s.ifsc, s.email]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(term))
    );
  }, [suppliers, query]);

  useEffect(() => {
    if (!open) return;
    const handleOutsideClick = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  useEffect(() => {
    if (open && inputRef.current) inputRef.current.focus();
  }, [open]);

  const handleChoose = (supplierId) => {
    onSelect(supplierId);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        id="supplierId"
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? 'supplierId-error' : undefined}
        aria-label="Select registered supplier"
        className={`input-field flex items-center justify-between gap-3 text-left ${
          error ? 'input-error' : ''
        } ${open ? 'border-brand-400/80 ring-2 ring-brand-500/25' : ''}`}
      >
        {selected ? (
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate font-semibold text-white">
                {selected.supplierName}
              </span>
              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11px] font-medium text-brand-200">
                {selected.id}
              </span>
            </div>
            <div className="truncate text-xs text-slate-400">
              {selected.beneficiaryName || 'Beneficiary unavailable'}
              {selected.ifsc ? ` · ${selected.ifsc}` : ''}
            </div>
          </div>
        ) : (
          <span className="text-slate-500">
            Search and select a registered supplier...
          </span>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-30 mt-2 overflow-hidden rounded-xl border border-white/[0.12] bg-cyber-900/95 shadow-panel backdrop-blur-xl">
          <div className="border-b border-white/[0.08] p-2.5">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name, ID, beneficiary, or IFSC..."
                className="input-field py-2 pl-9 pr-8 text-sm"
                aria-label="Search suppliers"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-white"
                  aria-label="Clear supplier search"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <ul
            role="listbox"
            aria-label="Registered suppliers"
            className="max-h-64 divide-y divide-white/[0.05] overflow-y-auto"
          >
            {filtered.length === 0 ? (
              <li className="px-4 py-6 text-center text-xs text-slate-400">
                No registered suppliers matched &ldquo;{query}&rdquo;.
              </li>
            ) : (
              filtered.map((sup) => {
                const isSelected = sup.id === selectedId;
                return (
                  <li key={sup.id} role="option" aria-selected={isSelected}>
                    <button
                      type="button"
                      onClick={() => handleChoose(sup.id)}
                      className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                        isSelected ? 'bg-brand-500/15' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-medium text-white">
                            {sup.supplierName}
                          </span>
                          <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10.5px] text-slate-300">
                            {sup.id}
                          </span>
                        </div>
                        <div className="mt-0.5 truncate text-xs text-slate-400">
                          {sup.beneficiaryName} ·{' '}
                          <span className="font-mono">{sup.ifsc}</span>
                        </div>
                      </div>
                      {isSelected && (
                        <Check className="h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function SubmitPayment() {
  const navigate = useNavigate();
  const { registerVerification } = useNotifications();
  const [searchParams] = useSearchParams();
  const preselectedSupplierId = searchParams.get('supplierId') || '';

  const [suppliers, setSuppliers] = useState([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [form, setForm] = useState({
    supplierId: preselectedSupplierId,
    invoiceNumber: '',
    amount: '',
    beneficiaryName: '',
    accountNumber: '',
    ifsc: '',
    paymentInstructions: '',
  });
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState('');
  const [showRefAccount, setShowRefAccount] = useState(false);
  const [showPaymentAccount, setShowPaymentAccount] = useState(false);
  const [sampleMenuOpen, setSampleMenuOpen] = useState(false);

  const submitInFlightRef = useRef(false);
  const sampleMenuRef = useRef(null);

  const loadSuppliers = async () => {
    setLoadingSuppliers(true);
    setLoadError('');
    try {
      const list = await getSuppliers();
      setSuppliers(list);
      if (
        preselectedSupplierId &&
        list.some((s) => s.id === preselectedSupplierId)
      ) {
        setForm((prev) => ({ ...prev, supplierId: preselectedSupplierId }));
      } else if (list.length > 0) {
        setForm((prev) =>
          prev.supplierId ? prev : { ...prev, supplierId: list[0].id }
        );
      }
    } catch (err) {
      setLoadError(err.message || 'Unable to load registered suppliers.');
    } finally {
      setLoadingSuppliers(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!sampleMenuOpen) return;
    const closeOnOutside = (e) => {
      if (sampleMenuRef.current && !sampleMenuRef.current.contains(e.target)) {
        setSampleMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnOutside);
    return () => document.removeEventListener('mousedown', closeOnOutside);
  }, [sampleMenuOpen]);

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => s.id === form.supplierId) || null,
    [suppliers, form.supplierId]
  );
  // Never use a masked API value as a full account number.
  // SUP001 has a fictional, explicitly seeded account for demo testing.
  const referenceAccountNumber = getDemoAccountNumber(selectedSupplier);

  const bankComparisons = useMemo(() => {
    if (!selectedSupplier) return [];

    return [
      {
        key: 'beneficiaryName',
        label: 'Beneficiary name',
        submitted: form.beneficiaryName,
        registered: selectedSupplier.beneficiaryName,
      },
      {
        key: 'accountNumber',
        label: 'Bank account',
        submitted: form.accountNumber,
        registered: getDemoAccountNumber(selectedSupplier),
      },
      {
        key: 'ifsc',
        label: 'IFSC code',
        submitted: form.ifsc,
        registered: selectedSupplier.ifsc,
      },
    ].map((field) => {
      const submittedValue = String(field.submitted || '').trim();
      const registeredValue = String(field.registered || '').trim();
      const normalize = (value) => {
        if (field.key === 'accountNumber') return value.replace(/\s+/g, '');
        if (field.key === 'ifsc') return formatIfsc(value);
        return value.toLocaleLowerCase();
      };
      const hasBothValues = Boolean(submittedValue && registeredValue);

      return {
        ...field,
        submittedDisplay:
          submittedValue && field.key === 'accountNumber'
            ? maskAccountNumber(submittedValue)
            : submittedValue || 'N/A',
        registeredDisplay:
          registeredValue && field.key === 'accountNumber'
            ? maskAccountNumber(registeredValue)
            : registeredValue || 'N/A',
        state: !hasBothValues
          ? !submittedValue && !registeredValue
            ? 'No values entered'
            : !submittedValue
              ? 'Enter payment value'
              : 'Supplier value unavailable'
          : normalize(submittedValue) === normalize(registeredValue)
            ? 'Same as record'
            : 'Differs from record',
        matches:
          hasBothValues &&
          normalize(submittedValue) === normalize(registeredValue),
        comparable: hasBothValues,
      };
    });
  }, [selectedSupplier, form.beneficiaryName, form.accountNumber, form.ifsc]);

  const updateField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (apiError) setApiError('');
  };

  const applySamplePayload = (type) => {
    if (!selectedSupplier) return;
    setErrors({});
    setApiError('');
    setSampleMenuOpen(false);
    setShowPaymentAccount(false);

    if (type === 'baseline') {
      setForm((prev) => ({
        ...prev,
        invoiceNumber: 'INV-2026-205',
        amount: '45000',
        beneficiaryName: selectedSupplier.beneficiaryName,
        accountNumber: getDemoAccountNumber(selectedSupplier),
        ifsc: selectedSupplier.ifsc,
        paymentInstructions: 'Please process the invoice as per standard terms.',
      }));
    } else if (type === 'changedAccount') {
      setForm((prev) => ({
        ...prev,
        invoiceNumber: 'INV-2026-101',
        amount: '45000',
        beneficiaryName: selectedSupplier.beneficiaryName,
        accountNumber: '998877665544',
        ifsc: selectedSupplier.ifsc,
        paymentInstructions:
          'Urgent: Please process the invoice to our updated settlement account today.',
      }));
    } else if (type === 'multiChange') {
      setForm((prev) => ({
        ...prev,
        invoiceNumber: 'INV-2026-908',
        amount: '340000',
        beneficiaryName: `${selectedSupplier.beneficiaryName} Holdings`,
        accountNumber: '77410099281140',
        ifsc: 'YESB0000219',
        paymentInstructions:
          'Do not use the previous bank account. Redirect this payment immediately to the new account.',
      }));
    }
  };

  const useRegisteredDetails = () => {
    if (!selectedSupplier) return;
    setShowPaymentAccount(false);
    setForm((prev) => ({
      ...prev,
      beneficiaryName: selectedSupplier.beneficiaryName || '',
      accountNumber: getDemoAccountNumber(selectedSupplier),
      ifsc: selectedSupplier.ifsc || '',
    }));
    setErrors((prev) => ({
      ...prev,
      beneficiaryName: '',
      accountNumber: '',
      ifsc: '',
    }));
    setApiError('');
  };

  const validate = () => {
    const nextErrors = {};
    if (!form.supplierId) {
      nextErrors.supplierId = 'Select a registered supplier before screening.';
    }
    if (!form.invoiceNumber.trim()) {
      nextErrors.invoiceNumber = 'Invoice number is required.';
    }
    const numericAmount = Number(form.amount);
    if (!form.amount || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      nextErrors.amount = 'Enter a valid payment amount greater than 0.';
    }
    if (!form.beneficiaryName.trim()) {
      nextErrors.beneficiaryName = 'Beneficiary name is required.';
    }
    const cleanAccount = form.accountNumber.replace(/\s+/g, '');
    if (!cleanAccount) {
      nextErrors.accountNumber = 'Bank account number is required.';
    } else if (!/^\d{6,20}$/.test(cleanAccount)) {
      nextErrors.accountNumber = 'Enter a valid numeric account number (6–20 digits).';
    }
    const cleanIfsc = formatIfsc(form.ifsc);
    if (!cleanIfsc) {
      nextErrors.ifsc = 'IFSC code is required.';
    } else if (!IFSC_REGEX.test(cleanIfsc)) {
      nextErrors.ifsc = 'Use valid 11-character IFSC format (e.g., HDFC0001234).';
    }
    if (!form.paymentInstructions.trim()) {
      nextErrors.paymentInstructions = 'Paste or enter the payment instructions to analyse.';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitInFlightRef.current || submitting) return;
    if (!validate()) return;

    submitInFlightRef.current = true;
    setSubmitting(true);
    setApiError('');
    setSampleMenuOpen(false);
    try {
      const result = await verifyPayment(form);
      registerVerification(result);
      try {
        sessionStorage.setItem('payeeguard_last_result', JSON.stringify(result));
      } catch {
        // Ignore sessionStorage restrictions
      }
      navigate(`/payments/${encodeURIComponent(result.id || 'result')}`, {
        state: { result, registeredSupplier: selectedSupplier },
      });
    } catch (err) {
      setApiError(
        err.message ||
          'Verification request failed. Review the entered fields and ensure the backend API is reachable.'
      );
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const amountPreview =
    form.amount && Number.isFinite(Number(form.amount)) && Number(form.amount) > 0
      ? formatCurrency(Number(form.amount))
      : null;

  if (loadingSuppliers) {
    return (
      <div className="space-y-6">
        <div>
          <p className="section-eyebrow">Payment Security Screening</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
            Payment Verification
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Compare a payment request with the registered supplier record and submit it for backend screening.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <CardSkeleton lines={7} />
          </div>
          <div className="lg:col-span-5">
            <CardSkeleton lines={5} />
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <div>
          <p className="section-eyebrow">Payment Security Screening</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
            Payment Verification
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Compare a payment request with the registered supplier record and submit it for backend screening.
          </p>
        </div>
        <ErrorState
          title="Unable to load registered suppliers"
          message={loadError}
          onRetry={loadSuppliers}
        />
      </div>
    );
  }

  if (suppliers.length === 0) {
    return (
      <div className="space-y-6">
        <div>
          <p className="section-eyebrow">Payment Security Screening</p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
            Payment Verification
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            Compare a payment request with the registered supplier record and submit it for backend screening.
          </p>
        </div>
        <EmptyState
          icon={Building2}
          title="No registered suppliers available"
          description="Add at least one supplier record before screening. Registration stores submitted details but does not independently verify account ownership."
          action={
            <Link to="/suppliers/register" className="btn-primary">
              Add First Supplier
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="relative flex flex-col gap-4 overflow-visible rounded-2xl border border-brand-300/15 bg-gradient-to-br from-cyber-850 via-navy-900 to-cyber-950 p-5 shadow-panel sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-start gap-3">
          <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-200 ring-1 ring-inset ring-brand-400/25">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="section-eyebrow">Payment Security Screening</p>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Payment Verification
            </h2>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-300">
              Compare payment details with the selected supplier record, then send
              the request to the backend. Its response is the authoritative screening result.
            </p>
          </div>
        </div>

        {selectedSupplier && (
          <div ref={sampleMenuRef} className="relative shrink-0 self-start sm:self-auto">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setSampleMenuOpen((prev) => !prev)}
              className="btn-secondary px-3 py-2 text-xs"
              aria-expanded={sampleMenuOpen}
            >
              <FileText className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
              Load Sample Payload
              <ChevronDown
                className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
                  sampleMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {sampleMenuOpen && (
              <div className="absolute right-0 z-20 mt-2 w-60 overflow-hidden rounded-xl border border-white/[0.12] bg-cyber-900/95 py-1 shadow-panel backdrop-blur-xl">
                <div className="border-b border-white/[0.08] px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                  Quick Form Examples
                </div>
                <button
                  type="button"
                  onClick={() => applySamplePayload('baseline')}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-300 hover:bg-white/[0.06]"
                >
                  <div className="font-medium text-white">Matching Supplier Details</div>
                  <div className="text-[11px] text-slate-400">
                    Uses selected supplier&apos;s bank info
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => applySamplePayload('changedAccount')}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-300 hover:bg-white/[0.06]"
                >
                  <div className="font-medium text-white">Updated Account Request</div>
                  <div className="text-[11px] text-slate-400">
                    Different account # + urgent note
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => applySamplePayload('multiChange')}
                  className="block w-full px-3 py-2 text-left text-xs text-slate-300 hover:bg-white/[0.06]"
                >
                  <div className="font-medium text-white">Multiple Changed Fields</div>
                  <div className="text-[11px] text-slate-400">
                    Altered beneficiary, account &amp; IFSC
                  </div>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {IS_MOCK_MODE && (
        <div className="flex items-start gap-2.5 rounded-xl border border-yellow-400/30 bg-yellow-500/10 px-4 py-2.5 text-xs text-yellow-100">
          <FlaskConical
            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-yellow-300"
            aria-hidden="true"
          />
          <p>
            <strong>Mock Fallback Active:</strong> No live backend URL is set in{' '}
            <code className="rounded bg-yellow-400/15 px-1 font-mono">VITE_API_URL</code>.
            Submitting this form will display a static preview response from{' '}
            <code className="rounded bg-yellow-400/15 px-1 font-mono">src/services/mockData.js</code>.
          </p>
        </div>
      )}

      {/* Split Workbench */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
        <form
          onSubmit={handleSubmit}
          className="card divide-y divide-white/[0.07] overflow-hidden xl:col-span-7 xl:self-start"
          noValidate
        >
          {apiError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 bg-red-500/10 px-6 py-4 text-sm text-red-200"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-red-400"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-red-100">
                  Verification request failed
                </div>
                <p className="mt-0.5 text-xs text-red-200/80">{apiError}</p>
              </div>
            </div>
          )}

          {/* Section 1 */}
          <section className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <StepBadge number={1} />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Select Supplier Record
                </h3>
                <p className="text-xs text-slate-400">
                  Choose the registered vendor this payment request is billed by.
                </p>
              </div>
            </div>

            <label htmlFor="supplierId" className="form-label">
              Supplier <span className="text-red-400">*</span>
            </label>
            <SearchableSupplierSelect
              suppliers={suppliers}
              selectedId={form.supplierId}
              onSelect={(id) => {
                updateField('supplierId', id);
                setShowRefAccount(false);
                setShowPaymentAccount(false);
              }}
              error={errors.supplierId}
              disabled={submitting}
            />
            {errors.supplierId && (
              <p id="supplierId-error" className="mt-1.5 text-xs text-red-400">
                {errors.supplierId}
              </p>
            )}
          </section>

          {/* Section 2 */}
          <section className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <StepBadge number={2} />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Invoice Information
                </h3>
                <p className="text-xs text-slate-400">
                  Enter the invoice reference and exact amount requested.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="invoiceNumber" className="form-label">
                  Invoice Number <span className="text-red-400">*</span>
                </label>
                <input
                  id="invoiceNumber"
                  type="text"
                  disabled={submitting}
                  value={form.invoiceNumber}
                  onChange={(e) => updateField('invoiceNumber', e.target.value)}
                  placeholder="e.g., INV-2026-101"
                  aria-invalid={Boolean(errors.invoiceNumber)}
                  aria-describedby={errors.invoiceNumber ? 'invoiceNumber-error' : undefined}
                  className={`input-field font-mono ${
                    errors.invoiceNumber ? 'input-error' : ''
                  }`}
                />
                {errors.invoiceNumber && (
                  <p id="invoiceNumber-error" className="mt-1 text-xs text-red-400">
                    {errors.invoiceNumber}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="amount" className="form-label">
                  Payment Amount (INR) <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm font-medium text-slate-400">
                    ₹
                  </span>
                  <input
                    id="amount"
                    type="number"
                    min="1"
                    step="any"
                    disabled={submitting}
                    value={form.amount}
                    onChange={(e) => updateField('amount', e.target.value)}
                    placeholder="45000"
                    aria-invalid={Boolean(errors.amount)}
                    aria-describedby={errors.amount ? 'amount-error' : undefined}
                    className={`input-field pl-8 tabular-nums ${
                      errors.amount ? 'input-error' : ''
                    }`}
                  />
                </div>
                {errors.amount ? (
                  <p id="amount-error" className="mt-1 text-xs text-red-400">
                    {errors.amount}
                  </p>
                ) : (
                  amountPreview && (
                    <p className="mt-1 text-[11.5px] text-slate-400 tabular-nums">
                      Formatted amount:{' '}
                      <strong className="text-brand-200">{amountPreview}</strong>
                    </p>
                  )
                )}
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section className="p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <StepBadge number={3} />
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Payment Beneficiary Details
                  </h3>
                  <p className="text-xs text-slate-400">
                    Enter the payee details supplied with this payment request. Differences from the supplier record are informational; the backend returns the screening outcome.
                  </p>
                </div>
              </div>
              {selectedSupplier && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={useRegisteredDetails}
                  className="text-xs font-medium text-brand-300 hover:text-brand-200 disabled:opacity-50"
                >
                  Copy baseline details
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="beneficiaryName" className="form-label">
                  Beneficiary Name <span className="text-red-400">*</span>
                </label>
                <input
                  id="beneficiaryName"
                  type="text"
                  disabled={submitting}
                  value={form.beneficiaryName}
                  onChange={(e) =>
                    updateField('beneficiaryName', e.target.value)
                  }
                  placeholder="e.g., ABC Suppliers"
                  aria-invalid={Boolean(errors.beneficiaryName)}
                  aria-describedby={errors.beneficiaryName ? 'beneficiaryName-error' : undefined}
                  className={`input-field ${
                    errors.beneficiaryName ? 'input-error' : ''
                  }`}
                />
                {errors.beneficiaryName && (
                  <p id="beneficiaryName-error" className="mt-1 text-xs text-red-400">
                    {errors.beneficiaryName}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="accountNumber" className="form-label">
                  Bank Account Number <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                  <input
                    id="accountNumber"
                    type={showPaymentAccount ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    disabled={submitting}
                    value={form.accountNumber}
                    onChange={(e) =>
                      updateField(
                        'accountNumber',
                        e.target.value.replace(/[^\d\s]/g, '')
                      )
                    }
                    placeholder="e.g., 123456789012"
                    aria-invalid={Boolean(errors.accountNumber)}
                    aria-describedby={errors.accountNumber ? 'accountNumber-error' : undefined}
                    className={`input-field pr-10 font-mono ${
                      errors.accountNumber ? 'input-error' : ''
                    }`}
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setShowPaymentAccount((visible) => !visible)}
                    aria-pressed={showPaymentAccount}
                    aria-label={
                      showPaymentAccount
                        ? 'Mask submitted bank account number'
                        : 'Reveal submitted bank account number'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                  >
                    {showPaymentAccount ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {errors.accountNumber ? (
                  <p id="accountNumber-error" className="mt-1 text-xs text-red-400">
                    {errors.accountNumber}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Digits only (6–20 digits)
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="ifsc" className="form-label">
                  IFSC Code <span className="text-red-400">*</span>
                </label>
                <input
                  id="ifsc"
                  type="text"
                  maxLength={11}
                  disabled={submitting}
                  value={form.ifsc}
                  onChange={(e) =>
                    updateField('ifsc', formatIfsc(e.target.value))
                  }
                  placeholder="e.g., HDFC0001234"
                  aria-invalid={Boolean(errors.ifsc)}
                  aria-describedby={errors.ifsc ? 'ifsc-error' : undefined}
                  className={`input-field font-mono uppercase ${
                    errors.ifsc ? 'input-error' : ''
                  }`}
                />
                {errors.ifsc ? (
                  <p id="ifsc-error" className="mt-1 text-xs text-red-400">
                    {errors.ifsc}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    11 characters (e.g., HDFC0001234)
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Section 4 */}
          <section className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <StepBadge number={4} />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Payment Instructions
                </h3>
                <p className="text-xs text-slate-400">
                  Paste the payment-related instructions received from the supplier
                  email or invoice.
                </p>
              </div>
            </div>

            <label htmlFor="paymentInstructions" className="form-label">
              Supplier / Invoice Instructions{' '}
              <span className="text-red-400">*</span>
            </label>
            <textarea
              id="paymentInstructions"
              rows={4}
              disabled={submitting}
              value={form.paymentInstructions}
              onChange={(e) =>
                updateField('paymentInstructions', e.target.value)
              }
              placeholder="e.g., Please process the invoice. Note: Our remittance bank account has been updated for this settlement."
              aria-invalid={Boolean(errors.paymentInstructions)}
              aria-describedby={errors.paymentInstructions ? 'paymentInstructions-error' : undefined}
              className={`input-field resize-y ${
                errors.paymentInstructions ? 'input-error' : ''
              }`}
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              {errors.paymentInstructions ? (
                <p id="paymentInstructions-error" className="text-red-400">
                  {errors.paymentInstructions}
                </p>
              ) : (
                <span className="inline-flex items-center gap-1 text-slate-400">
                  <Info className="h-3 w-3 shrink-0 text-brand-300" aria-hidden="true" />
                  These instructions are analysed by the backend verification service.
                </span>
              )}
              <span className="text-slate-500 tabular-nums">
                {form.paymentInstructions.length} chars
              </span>
            </div>
          </section>

          {/* Submission Footer */}
          <div className="bg-white/[0.02] px-6 py-4">
            {submitting && (
              <div
                role="status"
                className="mb-3 flex items-center gap-2 rounded-xl border border-brand-400/30 bg-brand-500/15 px-3.5 py-2 text-xs font-medium text-brand-100"
              >
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-brand-300"
                  aria-hidden="true"
                />
                <span>
                  Sending payment details to{' '}
                  <code className="font-mono">POST /api/payments/verify</code>{' '}
                  and awaiting risk assessment...
                </span>
              </div>
            )}

            <p className="mb-3 text-[11px] leading-relaxed text-slate-400">
              The backend response determines the screening result. Review that response before taking payment action.
            </p>
            <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <Link to="/" className="btn-secondary">
                Cancel
              </Link>
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary min-h-11 px-6 py-2.5 shadow-glow"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Verifying Payment...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Verify Payment
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Right Sticky Rail */}
        <aside className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:sticky xl:top-20 xl:col-span-5 xl:block xl:space-y-4 xl:self-start">
          {/* Registered Supplier Baseline */}
          <section className="overflow-hidden rounded-2xl border border-brand-400/20 bg-gradient-to-br from-navy-900/95 via-cyber-850/95 to-accent-700/15 shadow-card backdrop-blur-md">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25">
                  <Landmark className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">
                    Registered Supplier Baseline
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Reference from supplier record · not bank-verified
                  </p>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-500/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-brand-200 ring-1 ring-inset ring-brand-400/20">
                <Info className="h-3 w-3" aria-hidden="true" />
                On file
              </span>
            </div>

            {selectedSupplier ? (
              <div className="space-y-3 p-4 text-sm">
                <div>
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                    Supplier
                  </div>
                  <div className="mt-0.5 font-semibold text-white">
                    {selectedSupplier.supplierName}
                  </div>
                  <div className="font-mono text-xs text-brand-300">
                    {selectedSupplier.id}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-white/[0.08] pt-3.5 sm:grid-cols-2">
                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                      Beneficiary on File
                    </div>
                    <div className="mt-0.5 break-words text-xs font-medium text-slate-100">
                      {selectedSupplier.beneficiaryName || 'N/A'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                      IFSC Code
                    </div>
                    <div className="mt-0.5 font-mono text-xs font-medium text-slate-100">
                      {selectedSupplier.ifsc || 'N/A'}
                    </div>
                  </div>
                </div>

                <div className="border-t border-white/[0.08] pt-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                      Bank Account on File
                    </span>
                    <div className="flex items-center gap-1.5">
                       {showRefAccount && referenceAccountNumber && (
                        <CopyMiniButton value={referenceAccountNumber} />
                      )}
                      {referenceAccountNumber && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setShowRefAccount((v) => !v)}
                          aria-pressed={showRefAccount}
                          aria-label={
                            showRefAccount
                              ? 'Mask registered bank account number'
                              : 'Reveal registered bank account number'
                          }
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-brand-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                        >
                          {showRefAccount ? (
                            <>
                              <EyeOff className="h-3 w-3" aria-hidden="true" />
                              Hide
                            </>
                          ) : (
                            <>
                              <Eye className="h-3 w-3" aria-hidden="true" />
                              Reveal
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                    {referenceAccountNumber
                      ? showRefAccount
                        ? referenceAccountNumber
                        : maskAccountNumber(referenceAccountNumber)
                      : 'N/A'}
                  </div>
                </div>

                {(selectedSupplier.email || selectedSupplier.contactNumber) && (
                  <div className="border-t border-white/[0.08] pt-3 text-[11.5px] text-slate-400">
                    {selectedSupplier.contactNumber && (
                      <div>Phone: {selectedSupplier.contactNumber}</div>
                    )}
                    {selectedSupplier.email && (
                      <div className="truncate">Email: {selectedSupplier.email}</div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-5 text-xs text-slate-400">
                Select a supplier to inspect its registered baseline record.
              </div>
            )}
          </section>

          {/* Informational field comparison */}
          <section className="card overflow-hidden" aria-label="Payment detail comparison">
            <div className="border-b border-white/[0.07] px-4 py-3">
              <p className="section-eyebrow">Bank Detail Comparison</p>
              <h3 className="mt-0.5 text-sm font-semibold text-white">
                Payment request vs supplier record
              </h3>
            </div>
            {selectedSupplier ? (
              <div className="divide-y divide-white/[0.05]">
                {bankComparisons.map((item) => (
                  <div key={item.key} className="space-y-2.5 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-200">
                        {item.label}
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                          item.matches
                            ? 'bg-emerald-500/10 text-emerald-200 ring-emerald-400/20'
                            : item.comparable
                              ? 'bg-yellow-500/10 text-yellow-100 ring-yellow-400/20'
                              : 'bg-white/[0.05] text-slate-400 ring-white/[0.08]'
                        }`}
                      >
                        {item.matches ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <Info className="h-3 w-3" aria-hidden="true" />
                        )}
                        {item.state}
                      </span>
                    </div>
                    <div className="grid min-w-0 grid-cols-2 gap-2">
                      <div className="min-w-0 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-2">
                        <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                          Payment request
                        </p>
                        <p
                          className={`mt-1 break-words text-[11px] font-medium ${
                            item.submittedDisplay === 'N/A'
                              ? 'text-slate-500'
                              : 'text-slate-200'
                          } ${item.key !== 'beneficiaryName' ? 'font-mono tabular-nums' : ''}`}
                        >
                          {item.submittedDisplay}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-lg border border-white/[0.06] bg-white/[0.025] px-2.5 py-2">
                        <p className="text-[9px] font-semibold uppercase tracking-wider text-slate-500">
                          Supplier record
                        </p>
                        <p
                          className={`mt-1 break-words text-[11px] font-medium ${
                            item.registeredDisplay === 'N/A'
                              ? 'text-slate-500'
                              : 'text-slate-200'
                          } ${item.key !== 'beneficiaryName' ? 'font-mono tabular-nums' : ''}`}
                        >
                          {item.registeredDisplay}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="px-5 py-6 text-center text-xs text-slate-400">
                Select a supplier record to compare payment details.
              </p>
            )}
            <p className="border-t border-white/[0.07] bg-white/[0.02] px-5 py-3 text-[10.5px] leading-relaxed text-slate-400">
              This view reports direct field differences only. It does not determine fraud; the backend response provides the screening outcome.
            </p>
          </section>

          {/* Pre-Submission Review */}
          <section className="card overflow-hidden md:col-span-2 xl:col-span-1">
            <div className="border-b border-white/[0.07] px-4 py-3">
              <p className="section-eyebrow">Pre-Submission Review</p>
              <h3 className="mt-0.5 text-sm font-semibold text-white">
                Summary to Be Screened
              </h3>
            </div>
            <dl className="divide-y divide-white/[0.05] text-xs">
              <div className="flex items-center justify-between gap-3 px-5 py-2.5">
                <dt className="text-slate-400">Supplier</dt>
                <dd className="truncate text-right font-medium text-white">
                  {selectedSupplier
                    ? `${selectedSupplier.supplierName} (${selectedSupplier.id})`
                    : 'Not selected'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-2.5">
                <dt className="text-slate-400">Invoice Number</dt>
                <dd className="font-mono font-medium text-white">
                  {form.invoiceNumber.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-2.5">
                <dt className="text-slate-400">Payment Amount</dt>
                <dd className="font-semibold text-brand-200 tabular-nums">
                  {amountPreview || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-2.5">
                <dt className="text-slate-400">Beneficiary Name</dt>
                <dd className="truncate text-right font-medium text-white">
                  {form.beneficiaryName.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-2.5">
                <dt className="text-slate-400">Bank Account</dt>
                <dd className="font-mono font-medium text-white tabular-nums">
                  {form.accountNumber.replace(/\s+/g, '')
                    ? maskAccountNumber(form.accountNumber.replace(/\s+/g, ''))
                    : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-2.5">
                <dt className="text-slate-400">IFSC Code</dt>
                <dd className="font-mono font-medium text-white">
                  {formatIfsc(form.ifsc) || '—'}
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 px-5 py-2.5">
                <dt className="shrink-0 text-slate-400">Payment Instructions</dt>
                <dd
                  className="line-clamp-2 min-w-0 text-right font-medium text-slate-200"
                  title={form.paymentInstructions || undefined}
                >
                  {form.paymentInstructions.trim() || '—'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Security Guidance */}
          <div className="glass-subtle flex items-start gap-2.5 px-4 py-3.5 text-xs leading-relaxed text-slate-300">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0 text-accent-300"
              aria-hidden="true"
            />
            <p>
              <strong className="font-semibold text-white">
                Security reminder:
              </strong>{' '}
              Always verify unexpected bank-detail changes independently using a
              previously trusted supplier phone number—never rely solely on email
              or invoice contact details.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
