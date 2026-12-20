import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ArrowRight,
  ShieldCheck,
  Send,
  Eye,
  EyeOff,
  FlaskConical,
  Copy,
  Check,
  UserPlus,
} from 'lucide-react';
import { IS_MOCK_MODE, registerSupplier } from '../services/api';
import { formatIfsc, maskAccountNumber } from '../utils/format';
import { useNotifications } from '../context/NotificationsContext';

const INITIAL_FORM = {
  supplierId: '',
  supplierName: '',
  email: '',
  contactNumber: '',
  beneficiaryName: '',
  accountNumber: '',
  confirmAccountNumber: '',
  ifsc: '',
};

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function StepBadge({ number }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-accent-600 text-xs font-bold text-white shadow-glow">
      {number}
    </span>
  );
}

function CopyIdButton({ value }) {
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
      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
      aria-label={`Copy supplier ID ${value}`}
      title={copyUnavailable ? 'Clipboard access is unavailable' : undefined}
    >
      {copyUnavailable ? (
        <>
          <AlertCircle className="h-3.5 w-3.5 text-yellow-300" aria-hidden="true" />
          Copy unavailable
        </>
      ) : copied ? (
        <>
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
          Copy ID
        </>
      )}
    </button>
  );
}

export default function RegisterSupplier() {
  const { registerSupplierEvent } = useNotifications();
  const [form, setForm] = useState(INITIAL_FORM);
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState('');
  const [createdSupplier, setCreatedSupplier] = useState(null);

  const [revealAccount, setRevealAccount] = useState(false);
  const [revealConfirmAccount, setRevealConfirmAccount] = useState(false);

  const submitInFlightRef = useRef(false);

  const updateField = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
    if (
      (name === 'accountNumber' || name === 'confirmAccountNumber') &&
      errors.confirmAccountNumber
    ) {
      setErrors((prev) => ({ ...prev, confirmAccountNumber: '' }));
    }
    if (apiError) setApiError('');
  };

  const cleanAccount = form.accountNumber.replace(/\s+/g, '');
  const cleanConfirm = form.confirmAccountNumber.replace(/\s+/g, '');
  const cleanIfsc = formatIfsc(form.ifsc);
  const hasBothAccounts = cleanAccount.length > 0 && cleanConfirm.length > 0;
  const accountsMatch = hasBothAccounts && cleanAccount === cleanConfirm;
  const enteredFieldCount = [
    form.supplierId,
    form.supplierName,
    form.email,
    form.contactNumber,
    form.beneficiaryName,
    cleanAccount,
    cleanConfirm,
    cleanIfsc,
  ].filter((value) => String(value).trim()).length;
  const accountConfirmationLabel =
    !cleanAccount && !cleanConfirm
      ? 'Not entered'
      : !hasBothAccounts
        ? 'Awaiting confirmation'
        : accountsMatch
          ? 'Values match'
          : 'Values differ';

  const validate = () => {
    const nextErrors = {};

    if (!form.supplierId.trim()) {
      nextErrors.supplierId = 'Supplier ID is required.';
    } else if (!/^[A-Za-z0-9_-]{2,64}$/.test(form.supplierId.trim())) {
      nextErrors.supplierId = 'Use 2-64 letters, numbers, hyphen or underscore characters.';
    }
    if (!form.supplierName.trim()) {
      nextErrors.supplierName = 'Supplier name is required.';
    }
    if (!form.email.trim()) {
      nextErrors.email = 'Email address is required.';
    } else if (!EMAIL_REGEX.test(form.email.trim())) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!form.contactNumber.trim()) {
      nextErrors.contactNumber = 'Contact number is required.';
    } else if (form.contactNumber.replace(/\D/g, '').length < 7) {
      nextErrors.contactNumber = 'Enter a valid contact number.';
    }
    if (!form.beneficiaryName.trim()) {
      nextErrors.beneficiaryName = 'Beneficiary name is required.';
    }
    if (!cleanAccount) {
      nextErrors.accountNumber = 'Bank account number is required.';
    } else if (!/^\d{6,20}$/.test(cleanAccount)) {
      nextErrors.accountNumber = 'Enter a valid numeric account number (6–20 digits).';
    }
    if (!cleanConfirm) {
      nextErrors.confirmAccountNumber = 'Please confirm the bank account number.';
    } else if (cleanAccount !== cleanConfirm) {
      nextErrors.confirmAccountNumber = 'Bank account numbers do not match.';
    }
    if (!cleanIfsc) {
      nextErrors.ifsc = 'IFSC code is required.';
    } else if (!IFSC_REGEX.test(cleanIfsc)) {
      nextErrors.ifsc = 'Use valid 11-character IFSC format (e.g., HDFC0001234).';
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleReset = () => {
    setForm(INITIAL_FORM);
    setErrors({});
    setApiError('');
    setRevealAccount(false);
    setRevealConfirmAccount(false);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitInFlightRef.current || submitting) return;
    if (!validate()) return;

    submitInFlightRef.current = true;
    setSubmitting(true);
    setApiError('');

    const payload = {
      id: form.supplierId.trim(),
      supplierName: form.supplierName,
      beneficiaryName: form.beneficiaryName,
      accountNumber: cleanAccount,
      ifsc: cleanIfsc,
      verifiedContactEmail: form.email,
      verifiedContactPhone: form.contactNumber,
    };

    try {
      const created = await registerSupplier(payload);
      setCreatedSupplier(created);
      registerSupplierEvent(created);
      handleReset();
    } catch (err) {
      setApiError(
        err.message ||
          'Failed to register supplier. Please review the entered details and try again.'
      );
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Link
            to="/suppliers"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Back to Supplier Registry
          </Link>
          <p className="section-eyebrow">Supplier Onboarding</p>
          <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Add Supplier Details
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Create a supplier record for payment screening. Registration does not
            verify bank ownership; confirm account details independently.
          </p>
        </div>

        <Link to="/suppliers" className="btn-secondary shrink-0 self-start sm:self-auto">
          View Supplier Registry
        </Link>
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
            Registrations are temporarily stored in your browser session only.
          </p>
        </div>
      )}

      {/* Confirmation Banner */}
      {createdSupplier && (
        <section
          role="status"
          className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-5 shadow-card backdrop-blur-md sm:p-6"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-400/30">
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold text-emerald-100">
                  Supplier registered successfully
                </h3>
                <p className="mt-1 text-sm text-emerald-200/90">
                  <strong className="text-white">{createdSupplier.supplierName}</strong>{' '}
                  has been added to your Supplier Registry.
                </p>
                <p className="mt-1 text-xs text-emerald-100/75">
                  Registration saves the submitted details only; it does not confirm bank-account ownership.
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-emerald-100">
                  {createdSupplier.id && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-emerald-300">Supplier ID:</span>
                      <code className="rounded bg-emerald-500/20 px-2 py-0.5 font-mono font-semibold text-white">
                        {createdSupplier.id}
                      </code>
                      <CopyIdButton value={createdSupplier.id} />
                    </span>
                  )}
                  {createdSupplier.accountNumber && (
                    <span>
                      Account:{' '}
                      <span className="font-mono font-semibold text-white">
                        {maskAccountNumber(createdSupplier.accountNumber)}
                      </span>
                    </span>
                  )}
                  {createdSupplier.ifsc && (
                    <span>
                      IFSC:{' '}
                      <span className="font-mono font-semibold text-white">
                        {createdSupplier.ifsc}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {createdSupplier.id && (
                <Link
                  to={`/payments/new?supplierId=${encodeURIComponent(
                    createdSupplier.id
                  )}`}
                  className="btn-primary py-2 text-xs"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Verify a Payment
                </Link>
              )}
              <Link to="/suppliers" className="btn-secondary py-2 text-xs">
                Go to Supplier Registry
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <button
                type="button"
                onClick={() => setCreatedSupplier(null)}
                className="btn-ghost py-2 text-xs text-emerald-200 hover:bg-emerald-500/15"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Register Another
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Split Onboarding Layout */}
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
                  Unable to register supplier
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
                  Supplier Information
                </h3>
                <p className="text-xs text-slate-400">
                  Enter the supplier&apos;s registered business name.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="supplierId" className="form-label">
                  Supplier ID <span className="text-red-400">*</span>
                </label>
                <input
                  id="supplierId"
                  type="text"
                  disabled={submitting}
                  value={form.supplierId}
                  onChange={(e) => updateField('supplierId', e.target.value)}
                  placeholder="e.g., SUP003"
                  aria-invalid={Boolean(errors.supplierId)}
                  aria-describedby={errors.supplierId ? 'supplierId-error' : undefined}
                  className={`input-field font-mono ${errors.supplierId ? 'input-error' : ''}`}
                />
                {errors.supplierId && (
                  <p id="supplierId-error" className="mt-1 text-xs text-red-400">
                    {errors.supplierId}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="supplierName" className="form-label">
                  Supplier Name <span className="text-red-400">*</span>
                </label>
                <input
                  id="supplierName"
                  type="text"
                  autoComplete="organization"
                  disabled={submitting}
                  value={form.supplierName}
                  onChange={(e) => updateField('supplierName', e.target.value)}
                  placeholder="e.g., ABC Industrial Suppliers"
                  aria-invalid={Boolean(errors.supplierName)}
                  aria-describedby={errors.supplierName ? 'supplierName-error' : undefined}
                  className={`input-field ${
                    errors.supplierName ? 'input-error' : ''
                  }`}
                />
                {errors.supplierName && (
                  <p id="supplierName-error" className="mt-1 text-xs text-red-400">
                    {errors.supplierName}
                  </p>
                )}
              </div>
            </div>

            <p className="mt-4 text-[11.5px] text-slate-400">
              A unique Supplier ID is assigned automatically by the backend when
              this record is created.
            </p>
          </section>

          {/* Section 2 */}
          <section className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <StepBadge number={2} />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Contact Information
                </h3>
                <p className="text-xs text-slate-400">
                  Use supplier contact details for independent callback verification.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label htmlFor="email" className="form-label">
                  Email Address <span className="text-red-400">*</span>
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  disabled={submitting}
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="accounts@supplier.com"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? 'email-error' : undefined}
                  className={`input-field ${errors.email ? 'input-error' : ''}`}
                />
                {errors.email && (
                  <p id="email-error" className="mt-1 text-xs text-red-400">{errors.email}</p>
                )}
              </div>

              <div>
                <label htmlFor="contactNumber" className="form-label">
                  Contact Number <span className="text-red-400">*</span>
                </label>
                <input
                  id="contactNumber"
                  type="tel"
                  autoComplete="tel"
                  disabled={submitting}
                  value={form.contactNumber}
                  onChange={(e) => updateField('contactNumber', e.target.value)}
                  placeholder="+91 98401 22341"
                  aria-invalid={Boolean(errors.contactNumber)}
                  aria-describedby={errors.contactNumber ? 'contactNumber-error' : undefined}
                  className={`input-field ${
                    errors.contactNumber ? 'input-error' : ''
                  }`}
                />
                {errors.contactNumber && (
                  <p id="contactNumber-error" className="mt-1 text-xs text-red-400">
                    {errors.contactNumber}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Section 3 */}
          <section className="p-5 sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <StepBadge number={3} />
              <div>
                <h3 className="text-sm font-semibold text-white">
                  Bank Information
                </h3>
                <p className="text-xs text-slate-400">
                  Record the beneficiary and bank details. Account numbers remain masked until revealed.
                </p>
              </div>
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
                {errors.beneficiaryName ? (
                  <p id="beneficiaryName-error" className="mt-1 text-xs text-red-400">
                    {errors.beneficiaryName}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Exact legal account holder name registered with the bank.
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
                    type={revealAccount ? 'text' : 'password'}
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
                    placeholder="Enter account number"
                    aria-invalid={Boolean(errors.accountNumber)}
                    aria-describedby={errors.accountNumber ? 'accountNumber-error' : undefined}
                    className={`input-field pr-10 font-mono ${
                      errors.accountNumber ? 'input-error' : ''
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setRevealAccount((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    aria-label={
                      revealAccount
                        ? 'Mask bank account number'
                        : 'Reveal bank account number'
                    }
                  >
                    {revealAccount ? (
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
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    {cleanAccount.length > 0
                      ? `${cleanAccount.length} digit${cleanAccount.length === 1 ? '' : 's'} entered`
                      : 'Numeric digits only (6–20 digits)'}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="confirmAccountNumber" className="form-label">
                  Confirm Account Number <span className="text-red-400">*</span>
                </label>
                <div className="relative">
                  <input
                    id="confirmAccountNumber"
                    type={revealConfirmAccount ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="off"
                    disabled={submitting}
                    value={form.confirmAccountNumber}
                    onChange={(e) =>
                      updateField(
                        'confirmAccountNumber',
                        e.target.value.replace(/[^\d\s]/g, '')
                      )
                    }
                    placeholder="Re-enter account number"
                    aria-invalid={Boolean(errors.confirmAccountNumber)}
                    aria-describedby={errors.confirmAccountNumber ? 'confirmAccountNumber-error' : undefined}
                    className={`input-field pr-10 font-mono ${
                      errors.confirmAccountNumber ? 'input-error' : ''
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setRevealConfirmAccount((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    aria-label={
                      revealConfirmAccount
                        ? 'Mask confirmation account number'
                        : 'Reveal confirmation account number'
                    }
                  >
                    {revealConfirmAccount ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                {errors.confirmAccountNumber ? (
                  <p id="confirmAccountNumber-error" className="mt-1 text-xs text-red-400">
                    {errors.confirmAccountNumber}
                  </p>
                ) : hasBothAccounts ? (
                  accountsMatch ? (
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Account numbers match
                    </p>
                  ) : (
                    <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-red-400">
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      Account numbers do not match
                    </p>
                  )
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Used locally to prevent typos; not sent separately.
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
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
                  className={`input-field font-mono uppercase sm:max-w-xs ${
                    errors.ifsc ? 'input-error' : ''
                  }`}
                />
                {errors.ifsc ? (
                  <p id="ifsc-error" className="mt-1 text-xs text-red-400">{errors.ifsc}</p>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
                    Automatically uppercased · 11 characters ({cleanIfsc.length}/11) ·
                    Example: <code className="font-mono text-brand-200">HDFC0001234</code>
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Footer */}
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
                  Submitting supplier record to{' '}
                  <code className="font-mono">POST /api/suppliers</code>...
                </span>
              </div>
            )}

            <div className="flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <Link to="/suppliers" className="btn-secondary">
                  Cancel
                </Link>
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={submitting}
                  className="btn-ghost text-xs"
                >
                  Reset Form
                </button>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="btn-primary px-6 py-2.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Registering Supplier...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Register Supplier
                  </>
                )}
              </button>
            </div>
          </div>
        </form>

        {/* Right Sticky Rail */}
        <aside className="space-y-4 xl:sticky xl:top-20 xl:col-span-5 xl:self-start">
          <section className="overflow-hidden rounded-2xl border border-brand-400/20 bg-gradient-to-br from-navy-900/95 via-cyber-850/95 to-accent-700/15 shadow-card backdrop-blur-md">
            <div className="border-b border-white/[0.08] px-5 py-4">
              <p className="section-eyebrow">Registration Review</p>
              <h3 className="mt-0.5 text-sm font-semibold text-white">
                Summary Before Submission
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-400">
                Bank account stays masked. Field entry is not bank verification.
              </p>
            </div>

            <dl className="divide-y divide-white/[0.05] text-xs">
              <div className="flex items-center justify-between gap-3 bg-white/[0.025] px-5 py-3">
                <dt className="font-medium text-slate-300">Fields entered</dt>
                <dd className="font-semibold text-brand-200 tabular-nums">
                  {enteredFieldCount} / 7
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">Supplier Name</dt>
                <dd className="min-w-0 truncate text-right font-semibold text-white">
                  {form.supplierName.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">Email Address</dt>
                <dd className="min-w-0 truncate text-right font-medium text-slate-200">
                  {form.email.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">Contact Number</dt>
                <dd className="min-w-0 truncate font-mono font-medium text-slate-200">
                  {form.contactNumber.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">Beneficiary Name</dt>
                <dd className="min-w-0 truncate text-right font-semibold text-white">
                  {form.beneficiaryName.trim() || '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">Bank Account</dt>
                <dd className="font-mono font-semibold text-brand-200 tabular-nums">
                  {cleanAccount ? maskAccountNumber(cleanAccount) : '—'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">Account confirmation</dt>
                <dd
                  className={`text-right font-medium ${
                    accountsMatch
                      ? 'text-emerald-300'
                      : hasBothAccounts
                        ? 'text-red-300'
                        : 'text-slate-400'
                  }`}
                >
                  {accountConfirmationLabel}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="text-slate-400">IFSC Code</dt>
                <dd className="font-mono font-semibold text-white">
                  {cleanIfsc || '—'}
                </dd>
              </div>
            </dl>
          </section>

          <div className="glass-subtle p-5 text-xs leading-relaxed text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-white">
              <ShieldCheck
                className="h-4 w-4 text-brand-300"
                aria-hidden="true"
              />
              Independent Verification Required
            </div>
            <p className="mt-2">
              Supplier bank details should be independently verified before being
              trusted for payment screening. Confirm the account number and IFSC
              from an official signed cancelled cheque or onboarding agreement,
              and validate the phone number through an established source.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
