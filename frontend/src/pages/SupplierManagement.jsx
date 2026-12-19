import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  UserPlus,
  Building2,
  Eye,
  EyeOff,
  X,
  Mail,
  Phone,
  Send,
  RefreshCw,
  Copy,
  Check,
  AlertCircle,
  ArrowUpDown,
  Landmark,
  Calendar,
  ChevronRight,
} from 'lucide-react';
import { getSuppliers, getSupplierById } from '../services/api';
import { formatDate, maskAccountNumber } from '../utils/format';
import {
  TableSkeleton,
  CardSkeleton,
  EmptyState,
  ErrorState,
} from '../components/FeedbackStates';

function getMissingBankFields(supplier) {
  const missing = [];
  if (!supplier?.beneficiaryName || !String(supplier.beneficiaryName).trim()) {
    missing.push('Beneficiary name');
  }
  if (!supplier?.accountNumber || !String(supplier.accountNumber).trim()) {
    missing.push('Bank account');
  }
  if (!supplier?.ifsc || !String(supplier.ifsc).trim()) {
    missing.push('IFSC code');
  }
  return missing;
}

function getSupplierInitials(name) {
  const words = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'S';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

function getTimestamp(iso) {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function CopyButton({ value, label = 'Copy', className = '' }) {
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
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition-colors ${className}`}
      aria-label={label === 'Copy' ? 'Copy value to clipboard' : label}
      title={copyUnavailable ? 'Clipboard access is unavailable' : undefined}
    >
      {copyUnavailable ? (
        <>
          <AlertCircle className="h-3 w-3 text-yellow-300" aria-hidden="true" />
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
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

function MissingValue({ label = 'Missing' }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-yellow-500/15 px-1.5 py-0.5 text-[11px] font-medium text-yellow-200 ring-1 ring-inset ring-yellow-400/30">
      <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

export default function SupplierManagement() {
  const [searchParams] = useSearchParams();
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [bankFilter, setBankFilter] = useState('ALL');
  const [completenessFilter, setCompletenessFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('name_asc');

  const [selectedSupplierId, setSelectedSupplierId] = useState(null);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState('');
  const [revealDrawerAccount, setRevealDrawerAccount] = useState(false);
  const requestedSupplierId = searchParams.get('supplierId');
  const drawerTriggerRef = useRef(null);
  const drawerCloseRef = useRef(null);
  const drawerPanelRef = useRef(null);

  const loadSuppliers = useCallback(async ({ isRefresh = false } = {}) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const list = await getSuppliers();
      setSuppliers(Array.isArray(list) ? list : []);
    } catch (err) {
      setError(err.message || 'Unable to load registered suppliers.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  useEffect(() => {
    if (requestedSupplierId) openSupplierDrawer(requestedSupplierId);
  }, [requestedSupplierId]);

  useEffect(() => {
    if (!selectedSupplierId) return;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        closeDrawer();
        return;
      }
      if (event.key !== 'Tab') return;

      const panel = drawerPanelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((element) => !element.hidden);
      if (!focusable.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!panel.contains(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedSupplierId]);

  useEffect(() => {
    if (selectedSupplierId) drawerCloseRef.current?.focus();
  }, [selectedSupplierId]);

  const openSupplierDrawer = async (id) => {
    if (!selectedSupplierId) {
      drawerTriggerRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    setSelectedSupplierId(id);
    setSelectedSupplier(null);
    setDrawerError('');
    setDrawerLoading(true);
    setRevealDrawerAccount(false);

    try {
      const details = await getSupplierById(id);
      setSelectedSupplier(details);
    } catch (err) {
      setDrawerError(err.message || 'Failed to load supplier details.');
    } finally {
      setDrawerLoading(false);
    }
  };

  const closeDrawer = () => {
    setSelectedSupplierId(null);
    setSelectedSupplier(null);
    setDrawerError('');
    setRevealDrawerAccount(false);
    requestAnimationFrame(() => drawerTriggerRef.current?.focus());
  };

  const hasAnyRegistrationDate = useMemo(
    () => suppliers.some((s) => Boolean(s?.createdAt)),
    [suppliers]
  );

  const overviewStats = useMemo(() => {
    let completeCount = 0;
    let missingCount = 0;

    suppliers.forEach((sup) => {
      if (getMissingBankFields(sup).length === 0) {
        completeCount += 1;
      } else {
        missingCount += 1;
      }
    });

    return {
      total: suppliers.length,
      complete: completeCount,
      missing: missingCount,
    };
  }, [suppliers]);

  const bankCodes = useMemo(() => {
    const codes = new Set();
    suppliers.forEach((s) => {
      const prefix = String(s.ifsc || '').trim().slice(0, 4).toUpperCase();
      if (prefix.length === 4) codes.add(prefix);
    });
    return Array.from(codes).sort();
  }, [suppliers]);

  const filteredAndSortedSuppliers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = suppliers.filter((s) => {
      const missingFields = getMissingBankFields(s);
      const isComplete = missingFields.length === 0;
      const supBank = String(s.ifsc || '').trim().slice(0, 4).toUpperCase();

      if (completenessFilter === 'COMPLETE' && !isComplete) return false;
      if (completenessFilter === 'MISSING' && isComplete) return false;
      if (bankFilter !== 'ALL' && supBank !== bankFilter) return false;

      if (!query) return true;
      return [s.supplierName, s.id, s.beneficiaryName, s.email, s.ifsc]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(query));
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'name_desc') {
        return String(b.supplierName || '').localeCompare(
          String(a.supplierName || '')
        );
      }
      if (sortBy === 'date_desc') {
        return getTimestamp(b.createdAt) - getTimestamp(a.createdAt);
      }
      if (sortBy === 'date_asc') {
        return getTimestamp(a.createdAt) - getTimestamp(b.createdAt);
      }
      return String(a.supplierName || '').localeCompare(
        String(b.supplierName || '')
      );
    });
  }, [suppliers, searchQuery, bankFilter, completenessFilter, sortBy]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    bankFilter !== 'ALL' ||
    completenessFilter !== 'ALL' ||
    sortBy !== 'name_asc';

  const clearFilters = () => {
    setSearchQuery('');
    setBankFilter('ALL');
    setCompletenessFilter('ALL');
    setSortBy('name_asc');
  };

  const drawerMissingFields = selectedSupplier
    ? getMissingBankFields(selectedSupplier)
    : [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Supplier Directory</p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Supplier Management
            </h2>
            {!loading && !error && (
              <span className="rounded-full border border-white/[0.1] bg-white/[0.06] px-2.5 py-0.5 text-xs font-semibold text-brand-200 tabular-nums">
                {overviewStats.total} registered
              </span>
            )}
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Review supplier identities and the bank details recorded for payment
            screening. Registration does not independently verify account ownership.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadSuppliers({ isRefresh: true })}
            disabled={refreshing || loading}
            className="btn-secondary py-2 text-xs sm:text-sm"
            aria-label="Refresh suppliers"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
          <Link to="/suppliers/register" className="btn-primary py-2 text-xs sm:text-sm">
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Add New Supplier
          </Link>
        </div>
      </section>

      {/* Overview Ribbon */}
      {!loading && !error && suppliers.length > 0 && (
        <section
          className="card overflow-hidden"
          aria-label="Supplier overview metrics"
        >
          <div className="grid grid-cols-1 divide-y divide-white/[0.07] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <button
              type="button"
              onClick={() => setCompletenessFilter('ALL')}
              aria-pressed={completenessFilter === 'ALL'}
              className={`flex items-center justify-between px-5 py-4 text-left transition-colors hover:bg-white/[0.04] ${
                completenessFilter === 'ALL' ? 'bg-brand-500/[0.04]' : ''
              }`}
            >
              <div>
                <div className="text-xs font-medium text-slate-400">
                  Total Suppliers
                </div>
                <div className="mt-1 text-2xl font-extrabold text-white tabular-nums">
                  {overviewStats.total}
                </div>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25">
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCompletenessFilter('COMPLETE')}
              aria-pressed={completenessFilter === 'COMPLETE'}
              className={`flex items-center justify-between px-5 py-4 text-left transition-colors hover:bg-white/[0.04] ${
                completenessFilter === 'COMPLETE' ? 'bg-emerald-500/[0.04]' : ''
              }`}
            >
              <div>
                <div className="text-xs font-medium text-slate-400">
                  Bank Fields Present
                </div>
                <div className="mt-1 text-2xl font-extrabold text-emerald-300 tabular-nums">
                  {overviewStats.complete}
                </div>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/25">
                <Landmark className="h-4 w-4" aria-hidden="true" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCompletenessFilter('MISSING')}
              aria-pressed={completenessFilter === 'MISSING'}
              className={`flex items-center justify-between px-5 py-4 text-left transition-colors hover:bg-white/[0.04] ${
                completenessFilter === 'MISSING' ? 'bg-yellow-500/[0.04]' : ''
              }`}
            >
              <div>
                <div className="text-xs font-medium text-slate-400">
                  Missing Bank Fields
                </div>
                <div
                  className={`mt-1 text-2xl font-extrabold tabular-nums ${
                    overviewStats.missing > 0 ? 'text-yellow-200' : 'text-white'
                  }`}
                >
                  {overviewStats.missing}
                </div>
              </div>
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-xl ring-1 ring-inset ${
                  overviewStats.missing > 0
                    ? 'bg-yellow-500/15 text-yellow-300 ring-yellow-400/25'
                    : 'bg-white/[0.05] text-slate-400 ring-white/[0.08]'
                }`}
              >
                <AlertCircle className="h-4 w-4" aria-hidden="true" />
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative w-full sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search name, ID, beneficiary, email, or IFSC..."
                className="input-field py-2 pl-9 pr-8"
                aria-label="Search suppliers"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {bankCodes.length > 0 && (
              <select
                value={bankFilter}
                onChange={(e) => setBankFilter(e.target.value)}
                className="input-field w-full py-2 text-xs font-medium sm:w-36 sm:text-sm"
                aria-label="Filter by bank code"
              >
                <option value="ALL">All Banks</option>
                {bankCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            )}

            <select
              value={completenessFilter}
              onChange={(e) => setCompletenessFilter(e.target.value)}
              className="input-field w-full py-2 text-xs font-medium sm:w-44 sm:text-sm"
              aria-label="Filter by bank detail completeness"
            >
              <option value="ALL">All Records</option>
              <option value="COMPLETE">              Bank Fields Present</option>
              <option value="MISSING">              Missing Bank Fields</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex items-center">
              <ArrowUpDown
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400"
                aria-hidden="true"
              />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="input-field w-full py-2 pl-8 pr-8 text-xs font-medium sm:w-48 sm:text-sm"
                aria-label="Sort suppliers"
              >
                <option value="name_asc">Name (A–Z)</option>
                <option value="name_desc">Name (Z–A)</option>
                {hasAnyRegistrationDate && (
                  <>
                    <option value="date_desc">Newest Registered</option>
                    <option value="date_asc">Oldest Registered</option>
                  </>
                )}
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="btn-ghost py-2 text-xs"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Content States */}
      {loading ? (
        <TableSkeleton rows={6} columns={7} />
      ) : error ? (
        <ErrorState
          title="Unable to load suppliers"
          message={error}
          onRetry={() => loadSuppliers()}
        />
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No suppliers registered yet"
          description="Add a supplier record and its bank details for future payment screening. Verify account ownership independently before relying on the information."
          action={
            <Link to="/suppliers/register" className="btn-primary">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Add New Supplier
            </Link>
          }
        />
      ) : filteredAndSortedSuppliers.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No matching suppliers"
          description="No supplier records matched your current search or filter criteria."
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="btn-secondary"
            >
              Clear Filters
            </button>
          }
        />
      ) : (
        <section className="card overflow-hidden">
          {refreshing && (
            <div className="border-b border-brand-400/25 bg-brand-500/10 px-5 py-2 text-xs font-medium text-brand-200">
              Refreshing supplier directory...
            </div>
          )}

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[880px] divide-y divide-white/[0.06] text-left text-sm">
              <thead className="bg-white/[0.025]">
                <tr>
                  <th className="table-th">Supplier</th>
                  <th className="table-th">Beneficiary Name</th>
                  <th className="table-th">Masked Account</th>
                  <th className="table-th">IFSC Code</th>
                  <th className="table-th">Contact</th>
                  {hasAnyRegistrationDate && (
                    <th className="table-th">Registered</th>
                  )}
                  <th className="table-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredAndSortedSuppliers.map((sup) => {
                  const missingFields = getMissingBankFields(sup);
                  const bankPrefix = String(sup.ifsc || '')
                    .trim()
                    .slice(0, 4)
                    .toUpperCase();

                  return (
                    <tr
                      key={sup.id}
                      onClick={() => openSupplierDrawer(sup.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openSupplierDrawer(sup.id);
                        }
                      }}
                      tabIndex={0}
                      className="cursor-pointer transition-colors hover:bg-white/[0.04] focus-visible:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500/20 to-accent-500/20 text-xs font-bold text-brand-200 ring-1 ring-inset ring-brand-400/25">
                            {getSupplierInitials(sup.supplierName)}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-white">
                              {sup.supplierName || <MissingValue />}
                            </div>
                            <div className="mt-0.5 flex items-center gap-2">
                              <span className="font-mono text-xs text-slate-400">
                                {sup.id || '—'}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                                  sup.isVerified
                                    ? 'bg-emerald-500/15 text-emerald-200 ring-emerald-400/25'
                                    : 'bg-slate-500/15 text-slate-300 ring-slate-400/25'
                                }`}
                              >
                                {sup.isVerified ? 'Verified' : 'Unverified'}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset ${
                                  missingFields.length > 0
                                    ? 'bg-yellow-500/15 text-yellow-200 ring-yellow-400/25'
                                    : 'bg-emerald-500/10 text-emerald-200 ring-emerald-400/20'
                                }`}
                                title={
                                  missingFields.length > 0
                                    ? `Missing bank fields: ${missingFields.join(', ')}`
                                    : 'Required bank fields are present; account ownership is not verified here'
                                }
                              >
                                {missingFields.length > 0
                                  ? 'Fields missing'
                                  : 'Fields present'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4 text-slate-200">
                        {sup.beneficiaryName || <MissingValue />}
                      </td>

                      <td className="px-5 py-4 font-mono text-xs font-medium text-white tabular-nums">
                        {sup.accountNumber ? (
                          maskAccountNumber(sup.accountNumber)
                        ) : (
                          <MissingValue />
                        )}
                      </td>

                      <td className="px-5 py-4">
                        {sup.ifsc ? (
                          <div className="flex items-center gap-1.5">
                            {bankPrefix.length === 4 && (
                              <span className="rounded bg-brand-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand-200 ring-1 ring-inset ring-brand-400/20">
                                {bankPrefix}
                              </span>
                            )}
                            <span className="font-mono text-xs font-medium text-slate-200">
                              {sup.ifsc}
                            </span>
                          </div>
                        ) : (
                          <MissingValue />
                        )}
                      </td>

                      <td className="px-5 py-4 text-xs text-slate-300">
                        {sup.email || sup.contactNumber ? (
                          <div>
                            {sup.email && (
                              <div className="truncate">{sup.email}</div>
                            )}
                            {sup.contactNumber && (
                              <div className="mt-0.5 text-slate-400">
                                {sup.contactNumber}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-500">Not provided</span>
                        )}
                      </td>

                      {hasAnyRegistrationDate && (
                        <td className="px-5 py-4 text-xs text-slate-400">
                          {sup.createdAt ? formatDate(sup.createdAt) : '—'}
                        </td>
                      )}

                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Link
                            to={`/payments/new?supplierId=${encodeURIComponent(
                              sup.id
                            )}`}
                            onClick={(e) => e.stopPropagation()}
                            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                          >
                            Verify
                          </Link>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openSupplierDrawer(sup.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-300 transition-colors hover:bg-brand-500/15 hover:text-brand-200"
                          >
                            Details
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked List */}
          <div className="divide-y divide-white/[0.06] xl:hidden">
            {filteredAndSortedSuppliers.map((sup) => {
              const missingFields = getMissingBankFields(sup);
              return (
                <article key={sup.id} className="p-4 transition-colors hover:bg-white/[0.025]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-500/20 to-accent-500/20 text-[11px] font-bold text-brand-200 ring-1 ring-inset ring-brand-400/25">
                        {getSupplierInitials(sup.supplierName)}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">
                          {sup.supplierName || 'Unnamed Supplier'}
                        </div>
                        <div className="font-mono text-xs text-slate-400">
                          {sup.id}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-semibold ring-1 ring-inset ${
                        missingFields.length > 0
                          ? 'bg-yellow-500/10 text-yellow-200 ring-yellow-400/25'
                          : 'bg-emerald-500/10 text-emerald-200 ring-emerald-400/20'
                      }`}
                      title={
                        missingFields.length > 0
                          ? `Missing bank fields: ${missingFields.join(', ')}`
                          : 'Required bank fields are present; account ownership is not verified here'
                      }
                    >
                      <span
                        className={
                          sup.isVerified
                            ? 'text-emerald-300'
                            : 'text-slate-300'
                        }
                      >
                        {sup.isVerified ? 'Verified' : 'Unverified'}
                      </span>
                      <span className="text-slate-500">·</span>
                      {missingFields.length > 0 ? 'Fields missing' : 'Fields present'}
                    </span>
                  </div>

                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 text-xs">
                    <div className="col-span-2 min-w-0">
                      <dt className="text-slate-400">Beneficiary</dt>
                      <dd className="mt-0.5 truncate font-medium text-slate-200">
                        {sup.beneficiaryName || 'Not provided'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-slate-400">Account</dt>
                      <dd className="font-mono font-medium text-white tabular-nums">
                        {sup.accountNumber
                          ? maskAccountNumber(sup.accountNumber)
                          : 'Missing'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-slate-400">IFSC</dt>
                      <dd className="truncate font-mono font-medium text-white">
                        {sup.ifsc || 'Missing'}
                      </dd>
                    </div>
                    <div className="col-span-2 min-w-0">
                      <dt className="text-slate-400">Contact</dt>
                      <dd className="mt-0.5 text-slate-200">
                        {sup.email && (
                          <span className="block truncate">{sup.email}</span>
                        )}
                        {sup.contactNumber && (
                          <span className="mt-0.5 block text-slate-400">
                            {sup.contactNumber}
                          </span>
                        )}
                        {!sup.email && !sup.contactNumber && 'Not provided'}
                      </dd>
                    </div>
                    {hasAnyRegistrationDate && (
                      <div className="col-span-2">
                        <dt className="text-slate-400">Registered</dt>
                        <dd className="mt-0.5 text-slate-200">
                          {sup.createdAt ? formatDate(sup.createdAt) : '—'}
                        </dd>
                      </div>
                    )}
                  </dl>

                  <div className="mt-3 flex items-center justify-end gap-2 border-t border-white/[0.06] pt-2.5">
                    <Link
                      to={`/payments/new?supplierId=${encodeURIComponent(
                        sup.id
                      )}`}
                      className="btn-secondary px-3 py-1.5 text-xs"
                    >
                      Verify Payment
                    </Link>
                    <button
                      type="button"
                      onClick={() => openSupplierDrawer(sup.id)}
                      className="btn-primary px-3 py-1.5 text-xs"
                    >
                      Details
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="border-t border-white/[0.07] bg-white/[0.02] px-5 py-3 text-xs text-slate-400">
            Showing{' '}
            <strong className="font-semibold text-white tabular-nums">
              {filteredAndSortedSuppliers.length}
            </strong>{' '}
            of{' '}
            <strong className="font-semibold text-white tabular-nums">
              {suppliers.length}
            </strong>{' '}
            supplier{suppliers.length === 1 ? '' : 's'} · Account numbers are
            masked in the directory; open Details to reveal or copy.
          </div>
        </section>
      )}

      {/* Detail Slide-Over Drawer */}
      {selectedSupplierId && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          onClick={closeDrawer}
          role="dialog"
          aria-modal="true"
          aria-label="Supplier details"
        >
          <div
            ref={drawerPanelRef}
            tabIndex={-1}
            className="flex h-full w-full max-w-md flex-col border-l border-white/[0.1] bg-cyber-900 shadow-2xl sm:max-w-[440px]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-white/[0.08] bg-gradient-to-br from-cyber-950 via-navy-900 to-accent-700/20 px-6 py-5">
              <div className="min-w-0">
                <p className="section-eyebrow">Supplier Record</p>
                <h3 className="mt-1 truncate text-lg font-bold text-white">
                  {selectedSupplier?.supplierName || 'Loading...'}
                </h3>
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="rounded-md border border-white/[0.1] bg-white/[0.06] px-1.5 py-0.5 font-mono text-xs text-brand-200">
                    {selectedSupplierId}
                  </code>
                  <CopyButton
                    value={selectedSupplierId}
                    label="Copy ID"
                    className="text-slate-300 hover:bg-white/10 hover:text-white"
                  />
                </div>
              </div>
              <button
                type="button"
                ref={drawerCloseRef}
                onClick={closeDrawer}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
                aria-label="Close supplier details"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6">
              {drawerLoading ? (
                <div className="space-y-4">
                  <CardSkeleton lines={4} className="border-0 bg-transparent p-0 shadow-none" />
                  <CardSkeleton lines={3} showHeader={false} className="border-0 bg-transparent p-0 shadow-none" />
                </div>
              ) : drawerError ? (
                <ErrorState
                  title="Unable to fetch supplier"
                  message={drawerError}
                  onRetry={() => openSupplierDrawer(selectedSupplierId)}
                />
              ) : (
                selectedSupplier && (
                  <div className="space-y-6">
                    {drawerMissingFields.length > 0 && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-yellow-400/30 bg-yellow-500/10 px-3.5 py-3 text-xs text-yellow-100">
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0 text-yellow-300"
                          aria-hidden="true"
                        />
                        <div>
                          <strong className="font-semibold">
                            Incomplete bank information:
                          </strong>{' '}
                          Missing {drawerMissingFields.join(', ')}.
                        </div>
                      </div>
                    )}

                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-col gap-1">
                          <span className="section-eyebrow">Bank Details</span>
                          <span className="text-[10px] text-slate-500">
                            {drawerMissingFields.length > 0
                              ? 'Some fields are not recorded'
                              : 'Required fields are present; account ownership is not verified'}
                          </span>
                        </div>
                        {selectedSupplier.accountNumber && (
                          <button
                            type="button"
                            onClick={() =>
                              setRevealDrawerAccount((prev) => !prev)
                            }
                            aria-pressed={revealDrawerAccount}
                            aria-label={
                              revealDrawerAccount
                                ? 'Mask bank account number'
                                : 'Reveal bank account number'
                            }
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-brand-300 hover:bg-brand-500/15"
                          >
                            {revealDrawerAccount ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                                Mask
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                Reveal
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <dl className="mt-3 space-y-3.5 text-sm">
                        <div>
                          <dt className="text-xs text-slate-400">
                            Beneficiary Name
                          </dt>
                          <dd className="mt-0.5 font-semibold text-white">
                            {selectedSupplier.beneficiaryName || (
                              <MissingValue />
                            )}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs text-slate-400">
                            Bank Account Number
                          </dt>
                          <dd className="mt-0.5 flex items-center justify-between gap-2">
                            {selectedSupplier.accountNumber ? (
                              <>
                                <span className="font-mono font-semibold text-white tabular-nums">
                                  {revealDrawerAccount
                                    ? selectedSupplier.accountNumber
                                    : maskAccountNumber(
                                        selectedSupplier.accountNumber
                                      )}
                                </span>
                                {revealDrawerAccount && (
                                  <CopyButton
                                    value={selectedSupplier.accountNumber}
                                    label="Copy"
                                    className="text-brand-300 hover:bg-brand-500/15"
                                  />
                                )}
                              </>
                            ) : (
                              <MissingValue />
                            )}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-xs text-slate-400">IFSC Code</dt>
                          <dd className="mt-0.5 flex items-center justify-between gap-2">
                            {selectedSupplier.ifsc ? (
                              <>
                                <span className="font-mono font-semibold text-white">
                                  {selectedSupplier.ifsc}
                                </span>
                                <CopyButton
                                  value={selectedSupplier.ifsc}
                                  label="Copy"
                                  className="text-brand-300 hover:bg-brand-500/15"
                                />
                              </>
                            ) : (
                              <MissingValue />
                            )}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div>
                      <p className="section-eyebrow">Contact Information</p>
                      <div className="mt-3 space-y-2.5 text-sm">
                        {selectedSupplier.email && (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Mail
                                className="h-4 w-4 shrink-0 text-brand-300"
                                aria-hidden="true"
                              />
                              <span className="truncate text-xs font-medium text-white">
                                {selectedSupplier.email}
                              </span>
                            </div>
                            <CopyButton
                              value={selectedSupplier.email}
                              label="Copy"
                              className="text-brand-300 hover:bg-brand-500/15"
                            />
                          </div>
                        )}

                        {selectedSupplier.contactNumber && (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Phone
                                className="h-4 w-4 shrink-0 text-brand-300"
                                aria-hidden="true"
                              />
                              <span className="truncate font-mono text-xs font-medium text-white">
                                {selectedSupplier.contactNumber}
                              </span>
                            </div>
                            <CopyButton
                              value={selectedSupplier.contactNumber}
                              label="Copy"
                              className="text-brand-300 hover:bg-brand-500/15"
                            />
                          </div>
                        )}

                        {!selectedSupplier.email &&
                          !selectedSupplier.contactNumber && (
                            <p className="text-xs text-slate-400">
                              No contact information recorded for this supplier.
                            </p>
                          )}
                      </div>
                    </div>

                    {selectedSupplier.createdAt && (
                      <div className="flex items-center gap-2 border-t border-white/[0.07] pt-4 text-xs text-slate-400">
                        <Calendar className="h-4 w-4 text-slate-500" aria-hidden="true" />
                        <span>
                          Registered on {formatDate(selectedSupplier.createdAt)}
                        </span>
                      </div>
                    )}
                  </div>
                )
              )}
            </div>

            {!drawerLoading && !drawerError && selectedSupplier && (
              <div className="border-t border-white/[0.08] bg-cyber-950/70 p-5">
                <Link
                  to={`/payments/new?supplierId=${encodeURIComponent(
                    selectedSupplier.id
                  )}`}
                  className="btn-primary w-full"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Verify Payment for Supplier
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
