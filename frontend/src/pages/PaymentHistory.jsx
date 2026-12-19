import { useEffect, useState, useMemo, useCallback } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Search,
  Send,
  ArrowUpRight,
  RefreshCw,
  FileSearch,
  Download,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  X,
  AlertTriangle,
} from 'lucide-react';
import { getPaymentsPage } from '../services/api';
import { formatCurrency } from '../utils/format';
import { getRiskTheme, normalizeRiskStatus, RISK_STATUS } from '../utils/risk';
import StatusBadge from '../components/StatusBadge';
import {
  TableSkeleton,
  EmptyState,
  ErrorState,
} from '../components/FeedbackStates';

const FILTER_OPTIONS = [
  { key: 'ALL', label: 'All', dotClass: 'bg-slate-400' },
  { key: RISK_STATUS.SAFE, label: 'Safe', dotClass: 'bg-emerald-400' },
  { key: RISK_STATUS.SUSPICIOUS, label: 'Suspicious', dotClass: 'bg-orange-400' },
  { key: RISK_STATUS.HIGH_RISK, label: 'High Risk', dotClass: 'bg-red-400' },
  {
    key: RISK_STATUS.PENDING_VERIFICATION,
    label: 'Pending Verification',
    dotClass: 'bg-yellow-400',
  },
];

const SORT_OPTIONS = [
  { value: 'date_desc', label: 'Newest First' },
  { value: 'date_asc', label: 'Oldest First' },
  { value: 'risk_desc', label: 'Highest Risk Score' },
  { value: 'risk_asc', label: 'Lowest Risk Score' },
];

const PAGE_SIZE = 10;

function formatPaymentDate(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

function formatPaymentTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

function parseStatusParam(raw) {
  if (!raw || String(raw).toUpperCase() === 'ALL') return 'ALL';
  const candidate = String(raw).trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (Object.values(RISK_STATUS).includes(candidate)) return candidate;
  return normalizeRiskStatus(raw);
}

function isValidNumber(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== '' &&
    Number.isFinite(Number(value))
  );
}

function getTimestamp(iso) {
  if (!iso) return 0;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function PaginationFooter({
  currentPage,
  totalPages,
  totalRecords,
  matchingCount,
  pageRecordCount,
  hasNextPage,
  disabled,
  onPrevious,
  onNext,
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-white/[0.07] bg-white/[0.02] px-4 py-3.5 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <p>
        Page <strong className="font-semibold text-white tabular-nums">{currentPage}</strong>
        {' · '}
        <strong className="font-semibold text-white tabular-nums">{matchingCount}</strong>
        {' matching of '}
        <strong className="font-semibold text-white tabular-nums">{pageRecordCount}</strong>
        {' returned records'}
        {' · API total: '}
        <strong className="font-semibold text-white tabular-nums">
          {totalRecords === null ? 'N/A' : totalRecords.toLocaleString()}
        </strong>
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={currentPage <= 1 || disabled}
          onClick={onPrevious}
          className="btn-secondary px-2.5 py-1.5 text-xs"
          aria-label="Previous page"
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Previous
        </button>
        <span className="px-1 font-medium text-white tabular-nums">
          {totalPages === null ? `Page ${currentPage}` : `Page ${currentPage} of ${totalPages}`}
        </span>
        <button
          type="button"
          disabled={!hasNextPage || disabled}
          onClick={onNext}
          className="btn-secondary px-2.5 py-1.5 text-xs"
          aria-label="Next page"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export default function PaymentHistory() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = parseStatusParam(searchParams.get('status'));

  const [payments, setPayments] = useState([]);
  const [totalRecords, setTotalRecords] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [exportMessage, setExportMessage] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [sortBy, setSortBy] = useState('date_desc');
  const [currentPage, setCurrentPage] = useState(1);

  const loadPayments = useCallback(async ({ isRefresh = false, page = currentPage } = {}) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const response = await getPaymentsPage({
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      setPayments(Array.isArray(response.payments) ? response.payments : []);
      setTotalRecords(isValidNumber(response.total) ? Number(response.total) : null);
      if (isValidNumber(response.total)) {
        const lastPage = Math.max(1, Math.ceil(Number(response.total) / PAGE_SIZE));
        if (page > lastPage) setCurrentPage(lastPage);
      }
    } catch (err) {
      setError(err.message || 'Unable to load payment transactions.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentPage]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  useEffect(() => {
    setStatusFilter(parseStatusParam(searchParams.get('status')));
    setCurrentPage(1);
  }, [searchParams]);

  const handleFilterChange = (nextKey) => {
    setStatusFilter(nextKey);
    setCurrentPage(1);
    const nextParams = new URLSearchParams(searchParams);
    if (nextKey === 'ALL') {
      nextParams.delete('status');
    } else {
      nextParams.set('status', nextKey);
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleSearchChange = (value) => {
    setSearchQuery(value);
    setCurrentPage(1);
  };

  const handleSortChange = (value) => {
    setSortBy(value);
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setSortBy('date_desc');
    setCurrentPage(1);
    handleFilterChange('ALL');
  };

  const counts = useMemo(() => {
    const map = { ALL: payments.length };
    Object.values(RISK_STATUS).forEach((s) => {
      map[s] = 0;
    });
    payments.forEach((p) => {
      const norm = normalizeRiskStatus(p.status);
      map[norm] = (map[norm] || 0) + 1;
    });
    return map;
  }, [payments]);

  const filteredAndSortedPayments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const filtered = payments.filter((p) => {
      const matchesStatus =
        statusFilter === 'ALL' ||
        normalizeRiskStatus(p.status) === statusFilter;
      if (!matchesStatus) return false;
      if (!query) return true;
      return [
        p.id,
        p.invoiceNumber,
        p.supplierId,
        p.supplierName,
        p.beneficiaryName,
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(query));
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'date_asc') {
        return getTimestamp(a.createdAt) - getTimestamp(b.createdAt);
      }
      if (sortBy === 'risk_desc') {
        const scoreA = isValidNumber(a.riskScore) ? Number(a.riskScore) : -1;
        const scoreB = isValidNumber(b.riskScore) ? Number(b.riskScore) : -1;
        return scoreB - scoreA;
      }
      if (sortBy === 'risk_asc') {
        const scoreA = isValidNumber(a.riskScore) ? Number(a.riskScore) : Infinity;
        const scoreB = isValidNumber(b.riskScore) ? Number(b.riskScore) : Infinity;
        return scoreA - scoreB;
      }
      return getTimestamp(b.createdAt) - getTimestamp(a.createdAt);
    });
  }, [payments, statusFilter, searchQuery, sortBy]);

  const summaryStats = useMemo(() => {
    let totalAmount = 0;
    let flaggedAmount = 0;
    let requiresVerificationCount = 0;
    let flaggedCount = 0;
    let amountCount = 0;

    filteredAndSortedPayments.forEach((p) => {
      const status = normalizeRiskStatus(p.status);
      if (p.requiresVerification) requiresVerificationCount += 1;
      if (isValidNumber(p.amount)) {
        const amt = Number(p.amount);
        amountCount += 1;
        totalAmount += amt;
        if (status === RISK_STATUS.SUSPICIOUS || status === RISK_STATUS.HIGH_RISK) {
          flaggedAmount += amt;
        }
      }
      if (status === RISK_STATUS.SUSPICIOUS || status === RISK_STATUS.HIGH_RISK) {
        flaggedCount += 1;
      }
    });

    return {
      totalAmount: amountCount > 0 ? totalAmount : null,
      flaggedAmount: amountCount > 0 ? flaggedAmount : null,
      requiresVerificationCount,
      flaggedCount,
      amountCount,
    };
  }, [filteredAndSortedPayments]);

  const totalFiltered = filteredAndSortedPayments.length;
  const totalPages =
    totalRecords === null
      ? null
      : Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
  const safePage = currentPage;
  const hasNextPage =
    totalPages === null
      ? payments.length === PAGE_SIZE
      : safePage < totalPages;
  const pageOffset = (safePage - 1) * PAGE_SIZE;

  const hasActiveFilters =
    searchQuery.trim() !== '' || statusFilter !== 'ALL' || sortBy !== 'date_desc';

  const openReport = (payment) => {
    if (!payment?.id) return;
    navigate(`/payments/${encodeURIComponent(payment.id)}`, {
      state: { result: payment },
    });
  };

  const handleExportCsv = () => {
    if (filteredAndSortedPayments.length === 0) {
      setExportMessage('There are no matching records on this page to export.');
      return;
    }
    setExportMessage('');
    const headers = [
      'Transaction ID',
      'Supplier Name',
      'Supplier ID',
      'Invoice Number',
      'Amount (INR)',
      'Status',
      'Risk Score',
      'Requires Verification',
      'Flags Count',
      'Verification Date',
    ];
    const rows = filteredAndSortedPayments.map((p) => [
      p.id,
      p.supplierName || p.beneficiaryName || '',
      p.supplierId || '',
      p.invoiceNumber || '',
      isValidNumber(p.amount) ? Number(p.amount) : '',
      normalizeRiskStatus(p.status),
      isValidNumber(p.riskScore) ? Number(p.riskScore) : '',
      p.requiresVerification ? 'Yes' : 'No',
      Array.isArray(p.flags) ? p.flags.length : 0,
      p.createdAt || '',
    ]);

    const csv = [headers, ...rows]
      .map((row) => row.map(escapeCsvCell).join(','))
      .join('\n');

    try {
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `payeeguard-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setExportMessage(
        `CSV export started for ${filteredAndSortedPayments.length} matching record${filteredAndSortedPayments.length === 1 ? '' : 's'} on page ${safePage}.`
      );
    } catch (err) {
      setExportMessage(err.message || 'Unable to export the current page as CSV.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Investigation Ledger</p>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Payment Transactions
            </h2>
            {!loading && !error && (
              <span className="rounded-full border border-white/[0.1] bg-white/[0.06] px-2.5 py-0.5 text-xs font-semibold text-brand-200 tabular-nums">
                {totalRecords === null ? `${payments.length} on page` : `${totalRecords} total`}
              </span>
            )}
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Review backend-screened supplier payments. Search, status filters and sorting apply to
            the currently loaded page; pagination uses the total reported by the payment API.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => loadPayments({ isRefresh: true })}
            disabled={refreshing || loading}
            className="btn-secondary py-2 text-xs sm:text-sm"
            aria-label="Refresh transactions"
          >
            <RefreshCw
              className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || Boolean(error) || filteredAndSortedPayments.length === 0}
            className="btn-secondary py-2 text-xs sm:text-sm"
            title="Export matching records from the current page"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export Page CSV
          </button>
          <Link to="/payments/new" className="btn-primary py-2 text-xs sm:text-sm">
            <Send className="h-4 w-4" aria-hidden="true" />
            Verify New Payment
          </Link>
        </div>
      </section>

      {exportMessage && (
        <p
          className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-slate-300"
          role="status"
        >
          {exportMessage}
        </p>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <section className="card overflow-hidden">
        <div className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-md">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Search this page by supplier, invoice, or ID..."
                className="input-field py-2 pl-9 pr-8"
                aria-label="Search transactions on the current page"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex items-center">
                <ArrowUpDown
                  className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-slate-400"
                  aria-hidden="true"
                />
                <select
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value)}
                  aria-label="Sort transactions"
                  className="input-field w-full py-2 pl-8 pr-8 text-xs font-medium sm:w-48 sm:text-sm"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="btn-ghost py-2 text-xs"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear Filters
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_OPTIONS.map((option) => {
              const active = statusFilter === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => handleFilterChange(option.key)}
                  aria-pressed={active}
                  aria-label={`${option.label} status, ${counts[option.key] ?? 0} on current page`}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all ${
                    active
                      ? 'bg-gradient-to-r from-brand-600 to-accent-600 text-white shadow-glow'
                      : 'border border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-white/[0.16] hover:bg-white/[0.07] hover:text-white'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      active ? 'bg-white' : option.dotClass
                    }`}
                    aria-hidden="true"
                  />
                  <span>{option.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white/[0.08] text-slate-300'
                    }`}
                  >
                    {counts[option.key] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400" aria-live="polite">
              <span className="font-medium text-slate-300">Active on this page:</span>
              {searchQuery.trim() && (
                <span className="max-w-full truncate rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1">
                  Search: {searchQuery.trim()}
                </span>
              )}
              {statusFilter !== 'ALL' && (
                <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1">
                  {FILTER_OPTIONS.find((option) => option.key === statusFilter)?.label || statusFilter}
                </span>
              )}
              {sortBy !== 'date_desc' && (
                <span className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1">
                  {SORT_OPTIONS.find((option) => option.value === sortBy)?.label}
                </span>
              )}
            </div>
          )}
        </div>

        {!loading && !error && payments.length > 0 && (
          <div className="border-t border-white/[0.07] bg-white/[0.02] px-5 py-2.5 text-xs text-slate-400">
            Page totals and status counts describe the returned records only. Use page navigation
            to inspect additional backend records.
          </div>
        )}
      </section>

      {!loading && !error && payments.length > 0 && (
        <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Transaction summary">
          <div className="card p-4">
            <p className="text-xs font-medium text-slate-400">Backend Total</p>
            <p className="mt-2 text-2xl font-bold text-white tabular-nums">
              {totalRecords === null ? 'N/A' : totalRecords.toLocaleString()}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Total count reported by API</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-slate-400">Records on This Page</p>
            <p className="mt-2 text-2xl font-bold text-white tabular-nums">{payments.length}</p>
            <p className="mt-1 text-[11px] text-slate-500">Returned at offset {pageOffset}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-slate-400">Value of Matching Records</p>
            <p className="mt-2 text-xl font-bold text-white tabular-nums">
              {summaryStats.totalAmount === null
                ? 'N/A'
                : formatCurrency(summaryStats.totalAmount)}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {summaryStats.amountCount} known amount{summaryStats.amountCount === 1 ? '' : 's'} on this page
            </p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-slate-400">Flagged Records</p>
            <p className="mt-2 text-2xl font-bold text-white tabular-nums">
              {summaryStats.flaggedCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {summaryStats.flaggedAmount === null
                ? 'Exposure: N/A'
                : `Known amount: ${formatCurrency(summaryStats.flaggedAmount)}`}
            </p>
          </div>
          <div className="card p-4">
            <p className="text-xs font-medium text-slate-400">Requires Verification</p>
            <p className="mt-2 text-2xl font-bold text-white tabular-nums">
              {summaryStats.requiresVerificationCount}
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Matching records on this page</p>
          </div>
        </section>
      )}

      {/* Content States */}
      {loading ? (
        <TableSkeleton rows={6} columns={7} />
      ) : error ? (
        <ErrorState
          title="Unable to load payment transactions"
          message={error}
          onRetry={() => loadPayments()}
        />
      ) : payments.length === 0 ? (
        totalRecords === 0 ? (
          <EmptyState
            title="No payment transactions yet"
            description="The payment API reports no transactions. Submit a supplier payment request to begin the ledger."
            action={
              <Link to="/payments/new" className="btn-primary">
                <Send className="h-4 w-4" aria-hidden="true" />
                Verify New Payment
              </Link>
            }
          />
        ) : (
          <section className="card overflow-hidden">
            <EmptyState
              icon={FileSearch}
              title="No records returned for this page"
              description={
                totalRecords === null
                  ? 'The API did not return payment records or a total count for this page.'
                  : `The API reports ${totalRecords} total records, but returned none at offset ${pageOffset}.`
              }
              action={
                currentPage > 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                    className="btn-secondary"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    Previous Page
                  </button>
                ) : (
                  <Link to="/payments/new" className="btn-primary">
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Verify New Payment
                  </Link>
                )
              }
            />
            <PaginationFooter
              currentPage={safePage}
              totalPages={totalPages}
              totalRecords={totalRecords}
              matchingCount={0}
              pageRecordCount={0}
              hasNextPage={hasNextPage}
              disabled={loading || refreshing}
              onPrevious={() => setCurrentPage((page) => Math.max(1, page - 1))}
              onNext={() => setCurrentPage((page) => page + 1)}
            />
          </section>
        )
      ) : filteredAndSortedPayments.length === 0 ? (
        <section className="card overflow-hidden">
          <EmptyState
            icon={FileSearch}
            title="No matches on this page"
            description="No records returned for this page match your current search or status filter. Other pages may contain matching records."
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
          <PaginationFooter
            currentPage={safePage}
            totalPages={totalPages}
            totalRecords={totalRecords}
            matchingCount={0}
            pageRecordCount={payments.length}
            hasNextPage={hasNextPage}
            disabled={loading || refreshing}
            onPrevious={() => setCurrentPage((page) => Math.max(1, page - 1))}
            onNext={() => setCurrentPage((page) => page + 1)}
          />
        </section>
      ) : (
        <section className="card overflow-hidden">
          {refreshing && (
            <div className="border-b border-brand-400/25 bg-brand-500/10 px-5 py-2 text-xs font-medium text-brand-200">
              Refreshing transactions from backend...
            </div>
          )}

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto xl:block">
            <table className="w-full min-w-[980px] table-fixed divide-y divide-white/[0.06] text-left text-sm">
              <thead className="bg-white/[0.025]">
                <tr>
                  <th className="table-th w-[18%]">Supplier</th>
                  <th className="table-th w-[14%]">Invoice Number</th>
                  <th className="table-th w-[12%] text-right">Amount (INR)</th>
                  <th className="table-th w-[14%]">Verification Status</th>
                  <th className="table-th w-[11%]">Risk Score</th>
                  <th className="table-th w-[16%]">Verification Date</th>
                  <th className="table-th w-[15%] text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {filteredAndSortedPayments.map((payment) => {
                  const normStatus = normalizeRiskStatus(payment.status);
                  const theme = getRiskTheme(normStatus);
                  const hasScore = isValidNumber(payment.riskScore);
                  const scoreVal = hasScore
                    ? Math.min(Math.max(Number(payment.riskScore), 0), 100)
                    : null;
                  const flagCount = Array.isArray(payment.flags)
                    ? payment.flags.length
                    : 0;
                  const isHighRisk = normStatus === RISK_STATUS.HIGH_RISK;
                  const isSuspicious = normStatus === RISK_STATUS.SUSPICIOUS;
                  const canOpen = Boolean(payment.id);

                  return (
                    <tr
                      key={payment.id || payment.invoiceNumber}
                      onClick={canOpen ? () => openReport(payment) : undefined}
                      onKeyDown={
                        canOpen
                          ? (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openReport(payment);
                              }
                            }
                          : undefined
                      }
                      tabIndex={canOpen ? 0 : undefined}
                      className={`group transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400 ${
                        canOpen ? 'cursor-pointer' : ''
                      } ${
                        isHighRisk
                          ? 'bg-red-500/[0.06] hover:bg-red-500/[0.11]'
                          : isSuspicious
                            ? 'hover:bg-orange-500/[0.06]'
                            : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <td
                        className={`px-5 py-4 ${
                          isHighRisk
                            ? 'border-l-4 border-l-red-500'
                            : isSuspicious
                              ? 'border-l-4 border-l-orange-400'
                              : 'border-l-4 border-l-transparent'
                        }`}
                      >
                        <div className="font-semibold text-white">
                          {payment.supplierName || payment.beneficiaryName || '—'}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          {payment.supplierId && (
                            <span className="font-mono">{payment.supplierId}</span>
                          )}
                          {flagCount > 0 && (
                            <span className="inline-flex items-center gap-1 rounded bg-white/[0.07] px-1.5 py-0.5 text-[10.5px] font-medium text-slate-200">
                              <AlertTriangle
                                className={`h-3 w-3 ${theme.iconClass}`}
                                aria-hidden="true"
                              />
                              {flagCount} flag{flagCount === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <div className="font-mono text-xs font-semibold text-white">
                          {payment.invoiceNumber || '—'}
                        </div>
                        {payment.id && (
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {payment.id}
                          </div>
                        )}
                      </td>

                      <td className="px-5 py-4 text-right font-semibold text-white tabular-nums">
                        {formatCurrency(payment.amount)}
                      </td>

                      <td className="px-5 py-4">
                        <StatusBadge status={normStatus} />
                      </td>

                      <td className="px-5 py-4">
                        {hasScore ? (
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`w-7 text-xs font-bold tabular-nums ${theme.textClass}`}
                            >
                              {scoreVal}
                            </span>
                            <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className={`h-full rounded-full ${theme.barClass}`}
                                style={{ width: `${scoreVal}%` }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500">—</span>
                        )}
                      </td>

                      <td className="px-5 py-4 align-middle text-xs text-slate-400">
                        <div className="whitespace-nowrap font-medium text-slate-200">
                          {formatPaymentDate(payment.createdAt)}
                        </div>
                        <div className="mt-1 whitespace-nowrap font-mono text-[11px] text-slate-400">
                          {formatPaymentTime(payment.createdAt)}
                        </div>
                      </td>

                      <td className="px-5 py-4 text-right">
                        {canOpen ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openReport(payment);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-300 transition-colors hover:bg-brand-500/15 hover:text-brand-200"
                          >
                            View Report
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-xs text-slate-500">No ID</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked List */}
          <div className="divide-y divide-white/[0.06] xl:hidden">
            {filteredAndSortedPayments.map((payment) => {
              const normStatus = normalizeRiskStatus(payment.status);
              const theme = getRiskTheme(normStatus);
              const hasScore = isValidNumber(payment.riskScore);
              const scoreVal = hasScore
                ? Math.min(Math.max(Number(payment.riskScore), 0), 100)
                : null;
              const flagCount = Array.isArray(payment.flags)
                ? payment.flags.length
                : 0;
              const canOpen = Boolean(payment.id);

              return (
                <div
                  key={payment.id || payment.invoiceNumber}
                  className={`p-4 ${theme.cardBorder} ${
                    normStatus === RISK_STATUS.HIGH_RISK ? 'bg-red-500/[0.06]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">
                        {payment.supplierName || payment.beneficiaryName || '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-xs text-slate-400">
                        {payment.invoiceNumber || '—'}
                      </div>
                    </div>
                    <StatusBadge status={normStatus} showIcon={false} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-white tabular-nums">
                      {formatCurrency(payment.amount)}
                    </span>
                    <div className="flex items-center gap-3 text-slate-400">
                      {hasScore && (
                        <span className={`font-bold tabular-nums ${theme.textClass}`}>
                          Risk {scoreVal}
                        </span>
                      )}
                      {flagCount > 0 && (
                        <span>
                          {flagCount} flag{flagCount === 1 ? '' : 's'}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-xs">
                    <span className="text-right text-slate-400">
                      <span className="block whitespace-nowrap">{formatPaymentDate(payment.createdAt)}</span>
                      <span className="mt-0.5 block whitespace-nowrap font-mono text-[11px]">
                        {formatPaymentTime(payment.createdAt)}
                      </span>
                    </span>
                    {canOpen && (
                      <button
                        type="button"
                        onClick={() => openReport(payment)}
                        className="inline-flex items-center gap-1 font-semibold text-brand-300"
                      >
                        View Report
                        <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <PaginationFooter
            currentPage={safePage}
            totalPages={totalPages}
            totalRecords={totalRecords}
            matchingCount={totalFiltered}
            pageRecordCount={payments.length}
            hasNextPage={hasNextPage}
            disabled={loading || refreshing}
            onPrevious={() => setCurrentPage((page) => Math.max(1, page - 1))}
            onNext={() => setCurrentPage((page) => page + 1)}
          />
        </section>
      )}
    </div>
  );
}
