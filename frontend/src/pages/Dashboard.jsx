import {
  useEffect,
  useState,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import {
  AlertCircle,
  Building2,
  CalendarDays,
  FileCheck2,
  ShieldCheck,
  ShieldAlert,
  Clock,
  ArrowRight,
  UserPlus,
  Send,
  AlertTriangle,
  RefreshCw,
  IndianRupee,
  ArrowUpRight,
  Activity,
  BarChart3,
  FlaskConical,
  Server,
} from 'lucide-react';
import {
  getApiConnectionState,
  getDashboardStats,
  getPayments,
  IS_MOCK_MODE,
  subscribeToApiConnectionState,
} from '../services/api';
import { formatCurrency } from '../utils/format';
import { normalizeRiskStatus, RISK_STATUS, getRiskTheme } from '../utils/risk';
import { PREFERENCES_CHANGED_EVENT, readPreferences } from '../utils/preferences';
import StatusBadge from '../components/StatusBadge';
import SecurityOperationsPanel from '../components/SecurityOperationsPanel';
import { useNotifications } from '../context/NotificationsContext';
import {
  DashboardSkeleton,
  EmptyState,
  ErrorState,
} from '../components/FeedbackStates';

function formatTodayDate() {
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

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

function isValidNumber(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== '' &&
    Number.isFinite(Number(value))
  );
}

function DarkTooltipCard({ children }) {
  return (
    <div className="rounded-xl border border-white/[0.14] bg-cyber-950/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-panel backdrop-blur-md">
      {children}
    </div>
  );
}

function DonutTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
  return (
    <DarkTooltipCard>
      <div className="flex items-center gap-2 font-semibold text-white">
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: item.stroke }}
        />
        {item.label}
      </div>
      <div className="mt-1 text-slate-300 tabular-nums">
        {item.count} transaction{item.count === 1 ? '' : 's'} ({item.pct}%)
      </div>
    </DarkTooltipCard>
  );
}

function RiskBarTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const item = payload[0].payload;
  return (
    <DarkTooltipCard>
      <div className="max-w-64 break-all font-mono font-semibold text-white">
        {item.fullId || item.invoice}
      </div>
      <div className="mt-0.5 text-slate-300">{item.supplier}</div>
      <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-white/10 pt-1.5 tabular-nums">
        <span className="text-slate-400">Risk Score</span>
        <span className="font-bold" style={{ color: item.color }}>
          {item.riskScore} / 100
        </span>
      </div>
      {isValidNumber(item.amount) && (
        <div className="flex items-center justify-between gap-4 tabular-nums">
          <span className="text-slate-400">Amount</span>
          <span className="font-medium text-white">
            {formatCurrency(item.amount)}
          </span>
        </div>
      )}
    </DarkTooltipCard>
  );
}

function DataSourceBadge({ dataSource }) {
  const Icon = dataSource.Icon;
  return (
    <span
      title={dataSource.detail}
      className={`inline-flex max-w-full items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${dataSource.classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">{dataSource.label}</span>
    </span>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { ingestPaymentRecords } = useNotifications();
  const apiConnectionState = useSyncExternalStore(
    subscribeToApiConnectionState,
    getApiConnectionState,
    getApiConnectionState
  );
  const [stats, setStats] = useState(null);
  const [allPayments, setAllPayments] = useState(null);
  const [paymentsUnavailable, setPaymentsUnavailable] = useState(false);
  const [recentPayments, setRecentPayments] = useState([]);
  const [recentPaymentsUnavailable, setRecentPaymentsUnavailable] = useState(false);
  const [riskAlerts, setRiskAlerts] = useState([]);
  const [riskAlertsUnavailable, setRiskAlertsUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [dashboardPrefs, setDashboardPrefs] = useState(() => {
    const prefs = readPreferences();
    return {
      recentLimit: prefs.dashboardRecentLimit,
      showAlertsBreakdown: prefs.dashboardShowAlertsBreakdown,
    };
  });

  useEffect(() => {
    const handlePrefsChange = (event) => {
      const next = event?.detail || readPreferences();
      setDashboardPrefs({
        recentLimit: next.dashboardRecentLimit,
        showAlertsBreakdown: next.dashboardShowAlertsBreakdown,
      });
    };
    window.addEventListener(PREFERENCES_CHANGED_EVENT, handlePrefsChange);
    return () => window.removeEventListener(PREFERENCES_CHANGED_EVENT, handlePrefsChange);
  }, []);

  const todayLabel = useMemo(() => formatTodayDate(), []);

  const loadDashboard = useCallback(async ({ isRefresh = false } = {}) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError('');
    setPaymentsUnavailable(false);
    setRecentPaymentsUnavailable(false);
    setRiskAlertsUnavailable(false);

    try {
      const statsData = await getDashboardStats();
      setStats(statsData);

      let fetchedPayments = null;
      try {
        fetchedPayments = await getPayments();
        setAllPayments(fetchedPayments);
        ingestPaymentRecords(Array.isArray(fetchedPayments) ? fetchedPayments : []);
      } catch {
        setAllPayments(null);
        setPaymentsUnavailable(true);
      }

      if (Array.isArray(statsData.recentPayments)) {
        setRecentPayments(statsData.recentPayments);
      } else if (Array.isArray(fetchedPayments)) {
        setRecentPayments(fetchedPayments.slice(0, 6));
      } else {
        setRecentPayments([]);
      }
      setRecentPaymentsUnavailable(
        !Array.isArray(statsData.recentPayments) &&
          !Array.isArray(fetchedPayments)
      );

      if (Array.isArray(statsData.riskAlerts)) {
        setRiskAlerts(statsData.riskAlerts);
      } else if (Array.isArray(fetchedPayments)) {
        setRiskAlerts(
          fetchedPayments
            .filter((p) => normalizeRiskStatus(p.status) !== RISK_STATUS.SAFE)
            .slice(0, 6)
        );
      } else {
        setRiskAlerts([]);
      }
      setRiskAlertsUnavailable(
        !Array.isArray(statsData.riskAlerts) &&
          !Array.isArray(fetchedPayments)
      );
    } catch (err) {
      setError(err.message || 'Failed to load dashboard overview.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [ingestPaymentRecords]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleOpenReport = (payment) => {
    if (!payment?.id) return;
    navigate(`/payments/${encodeURIComponent(payment.id)}`, {
      state: { result: payment },
    });
  };

  // Financial totals grounded strictly in real API payment records
  const financialMetrics = useMemo(() => {
    if (!Array.isArray(allPayments)) return null;
    if (allPayments.length === 0) {
      return {
        recordCount: 0,
        totalScreened: 0,
        flaggedAmount: 0,
        pendingAmount: 0,
        flaggedCount: 0,
      };
    }

    let totalScreened = 0;
    let validAmountCount = 0;
    let flaggedAmount = 0;
    let pendingAmount = 0;
    let flaggedCount = 0;

    allPayments.forEach((payment) => {
      if (!isValidNumber(payment?.amount)) return;
      const amt = Number(payment.amount);
      totalScreened += amt;
      validAmountCount += 1;

      const status = normalizeRiskStatus(payment.status);
      if (status === RISK_STATUS.SUSPICIOUS || status === RISK_STATUS.HIGH_RISK) {
        flaggedAmount += amt;
        flaggedCount += 1;
      } else if (status === RISK_STATUS.PENDING_VERIFICATION) {
        pendingAmount += amt;
      }
    });

    if (validAmountCount === 0) return null;

    return {
      recordCount: validAmountCount,
      totalScreened,
      flaggedAmount,
      pendingAmount,
      flaggedCount,
    };
  }, [allPayments]);

  // Real backend risk scores for interactive BarChart
  const riskBarData = useMemo(() => {
    const source = Array.isArray(allPayments) && allPayments.length > 0
      ? allPayments
      : recentPayments;
    return source
      .filter((p) => isValidNumber(p?.riskScore))
      .slice(0, 8)
      .reverse()
      .map((p) => {
        const theme = getRiskTheme(p.status);
        const inv = String(p.invoiceNumber || p.id || 'TXN');
        const shortTransactionId =
          inv.length > 10 ? `${inv.slice(0, 3)}...${inv.slice(-3)}` : inv;
        return {
          id: p.id,
          raw: p,
          invoice: inv,
          fullId: p.id || inv,
          shortLabel: shortTransactionId,
          supplier: p.supplierName || p.beneficiaryName || 'Supplier',
          riskScore: Math.min(Math.max(Number(p.riskScore), 0), 100),
          amount: p.amount,
          color: theme.strokeColor,
        };
      });
  }, [allPayments, recentPayments]);

  const riskBarLegend = useMemo(() => {
    return riskBarData.reduce((items, item) => {
      const status = normalizeRiskStatus(item.raw.status);
      if (!items.some((entry) => entry.status === status)) {
        const theme = getRiskTheme(status);
        items.push({
          status,
          label: theme.label,
          color: theme.strokeColor,
        });
      }
      return items;
    }, []);
  }, [riskBarData]);

  const priorityAlerts = useMemo(() => {
    const priority = {
      [RISK_STATUS.HIGH_RISK]: 3,
      [RISK_STATUS.SUSPICIOUS]: 2,
      [RISK_STATUS.PENDING_VERIFICATION]: 1,
    };
    return [...riskAlerts]
      .filter((item) => priority[normalizeRiskStatus(item.status)] > 0)
      .sort((a, b) => {
        const statusDifference =
          priority[normalizeRiskStatus(b.status)] -
          priority[normalizeRiskStatus(a.status)];
        if (statusDifference !== 0) return statusDifference;

        const hasScoreA = isValidNumber(a.riskScore);
        const hasScoreB = isValidNumber(b.riskScore);
        if (hasScoreA !== hasScoreB) return hasScoreA ? -1 : 1;
        if (hasScoreA && hasScoreB) {
          return Number(b.riskScore) - Number(a.riskScore);
        }
        return 0;
      });
  }, [riskAlerts]);

  const additionalRiskAlerts = useMemo(() => {
    const priorityQueue = new Set(priorityAlerts.slice(0, 3));
    return priorityAlerts.filter((alert) => !priorityQueue.has(alert));
  }, [priorityAlerts]);

  const visibleRecentPayments = useMemo(() => {
    const source =
      Array.isArray(allPayments) && allPayments.length > 0
        ? allPayments
        : recentPayments;
    return source.slice(0, dashboardPrefs.recentLimit);
  }, [allPayments, recentPayments, dashboardPrefs.recentLimit]);

  const dataSource = IS_MOCK_MODE
    ? {
        label: 'Mock preview data',
        detail: 'Local sample records',
        Icon: FlaskConical,
        classes:
          'border-yellow-400/30 bg-yellow-500/10 text-yellow-100 ring-yellow-400/20',
      }
    : {
        unknown: {
          label: 'Backend not checked',
          detail: 'No API response received yet',
          classes: 'border-slate-400/20 bg-slate-500/[0.08] text-slate-200',
          Icon: Server,
        },
        checking: {
          label: 'Checking backend',
          detail: 'API request in progress',
          classes: 'border-brand-400/25 bg-brand-500/[0.08] text-brand-100',
          Icon: Server,
        },
        connected: {
          label: 'Backend responding',
          detail: 'Most recent API request received a response',
          classes:
            'border-emerald-400/25 bg-emerald-500/[0.08] text-emerald-100',
          Icon: Server,
        },
        unavailable: {
          label: 'Backend unavailable',
          detail: 'Most recent API request could not reach the endpoint',
          classes: 'border-red-400/25 bg-red-500/[0.08] text-red-100',
          Icon: AlertCircle,
        },
      }[apiConnectionState];
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="section-eyebrow">Command Center</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Payment Security Overview
            </h2>
          </div>
          <DataSourceBadge dataSource={dataSource} />
        </div>
        <DashboardSkeleton />
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="section-eyebrow">Command Center</p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Payment Security Overview
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Review supplier payment screening activity and backend-returned risk signals.
            </p>
          </div>
          <DataSourceBadge dataSource={dataSource} />
        </div>
        <ErrorState
          title="Unable to load dashboard statistics"
          message={error}
          onRetry={() => loadDashboard()}
        />
      </div>
    );
  }

  const totalSuppliers = isValidNumber(stats?.totalSuppliers)
    ? Number(stats.totalSuppliers)
    : null;
  const totalPayments = isValidNumber(stats?.totalPayments)
    ? Number(stats.totalPayments)
    : null;
  const safeCount = isValidNumber(stats?.safePayments)
    ? Number(stats.safePayments)
    : null;
  const suspiciousTotal = isValidNumber(stats?.suspiciousPayments)
    ? Number(stats.suspiciousPayments)
    : null;
  const highRiskCount = isValidNumber(stats?.highRiskPayments)
    ? Number(stats.highRiskPayments)
    : null;
  const suspiciousOnlyCount = isValidNumber(stats?.suspiciousOnlyCount)
    ? Number(stats.suspiciousOnlyCount)
    : suspiciousTotal !== null && highRiskCount !== null
      ? Math.max(suspiciousTotal - highRiskCount, 0)
      : null;
  const pendingCount = isValidNumber(stats?.pendingVerifications)
    ? Number(stats.pendingVerifications)
    : null;

  const rawSegments = [
    {
      key: RISK_STATUS.SAFE,
      label: 'Safe',
      count: safeCount,
      filter: '/payments?status=SAFE',
    },
    {
      key: RISK_STATUS.SUSPICIOUS,
      label: 'Suspicious',
      count: suspiciousOnlyCount,
      filter: '/payments?status=SUSPICIOUS',
    },
    {
      key: RISK_STATUS.HIGH_RISK,
      label: 'High Risk',
      count: highRiskCount,
      filter: '/payments?status=HIGH_RISK',
    },
    {
      key: RISK_STATUS.PENDING_VERIFICATION,
      label: 'Pending Verification',
      count: pendingCount,
      filter: '/payments?status=PENDING_VERIFICATION',
    },
  ].map((segment) => {
    const theme = getRiskTheme(segment.key);
    return {
      ...segment,
      stroke: theme.strokeColor,
      dotClass: theme.dotClass,
      textClass: theme.textClass,
    };
  });

  const hasCompleteDistribution = rawSegments.every((seg) =>
    isValidNumber(seg.count)
  );
  const reportedCategoryTotal = hasCompleteDistribution
    ? rawSegments.reduce((sum, seg) => sum + seg.count, 0)
    : null;
  const categorizedTotal =
    reportedCategoryTotal !== null &&
    (totalPayments === null || reportedCategoryTotal === totalPayments)
      ? reportedCategoryTotal
      : null;
  const distributionSegments = rawSegments.map((seg) => ({
    ...seg,
    pct:
      categorizedTotal > 0
        ? Math.round((seg.count / categorizedTotal) * 100)
        : 0,
  }));
  const chartDonutData = distributionSegments.filter(
    (seg) => isValidNumber(seg.count) && seg.count > 0
  );

  const kpiItems = [
    {
      label: 'Total Suppliers',
      value: totalSuppliers ?? 'N/A',
      hint: 'Supplier registry records',
      icon: Building2,
      iconStyle: 'from-brand-400/20 to-brand-700/15 text-brand-200 ring-brand-400/25',
      glowStyle: 'bg-brand-500/10',
      valueStyle: 'text-white',
      accentLine: 'from-brand-500/70 to-transparent',
      to: '/suppliers',
    },
    {
      label: 'Payment Requests',
      value: totalPayments ?? 'N/A',
      hint: 'Screened transactions',
      icon: FileCheck2,
      iconStyle: 'from-accent-400/20 to-accent-700/15 text-accent-200 ring-accent-400/25',
      glowStyle: 'bg-accent-500/10',
      valueStyle: 'text-white',
      accentLine: 'from-accent-500/70 to-transparent',
      to: '/payments',
    },
    {
      label: 'Safe Payments',
      value: safeCount ?? 'N/A',
      hint:
        categorizedTotal > 0
          ? `${Math.round((safeCount / categorizedTotal) * 100)}% of categorized`
          : categorizedTotal === 0
            ? 'No categorized payments'
            : 'Distribution unavailable',
      icon: ShieldCheck,
      iconStyle: 'from-emerald-400/20 to-emerald-700/15 text-emerald-200 ring-emerald-400/25',
      glowStyle: 'bg-emerald-500/10',
      valueStyle: 'text-emerald-300',
      accentLine: 'from-emerald-500/70 to-transparent',
      to: '/payments?status=SAFE',
    },
    {
      label: 'Suspicious Payments',
      value: suspiciousTotal ?? 'N/A',
      hint:
        highRiskCount !== null && suspiciousOnlyCount !== null
          ? `${highRiskCount} high risk · ${suspiciousOnlyCount} suspicious`
          : 'Risk breakdown unavailable',
      icon: ShieldAlert,
      iconStyle: 'from-orange-400/20 to-orange-700/15 text-orange-200 ring-orange-400/25',
      glowStyle: 'bg-orange-500/10',
      valueStyle: suspiciousTotal > 0 ? 'text-orange-300' : 'text-white',
      accentLine: 'from-orange-500/70 to-transparent',
      to: '/payments?status=SUSPICIOUS',
    },
    {
      label: 'Pending Verification',
      value: pendingCount ?? 'N/A',
      hint: 'Awaiting verification',
      icon: Clock,
      iconStyle: 'from-yellow-400/20 to-yellow-700/15 text-yellow-100 ring-yellow-400/25',
      glowStyle: 'bg-yellow-500/10',
      valueStyle: pendingCount > 0 ? 'text-yellow-200' : 'text-white',
      accentLine: 'from-yellow-400/70 to-transparent',
      to: '/payments?status=PENDING_VERIFICATION',
    },
  ];

  const flaggedSharePct =
    financialMetrics && financialMetrics.totalScreened > 0
      ? Math.min(
          Math.round(
            (financialMetrics.flaggedAmount / financialMetrics.totalScreened) * 100
          ),
          100
        )
      : null;

  return (
    <div className="space-y-6">
      {/* 1. Hero Header */}
      <section className="relative overflow-hidden rounded-2xl border border-brand-300/15 bg-gradient-to-br from-cyber-850 via-navy-900 to-cyber-950 p-5 shadow-panel backdrop-blur-md sm:p-7">
        <div
          className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-accent-500/10 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-20 left-1/3 h-48 w-48 rounded-full bg-brand-500/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="section-eyebrow">Payment security command center</span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300">
                <CalendarDays className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
                {todayLabel}
              </span>
            </div>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Payment Security Overview
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              Review supplier payment screening activity, inspect backend risk
              assessments, and prioritize requests that need independent verification.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-3 xl:items-end">
            <DataSourceBadge dataSource={dataSource} />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => loadDashboard({ isRefresh: true })}
                disabled={refreshing}
                className="btn-secondary py-2 text-xs sm:text-sm"
                aria-label="Refresh dashboard"
              >
                <RefreshCw
                  className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {refreshing ? 'Refreshing' : 'Refresh'}
              </button>
              <Link to="/suppliers/register" className="btn-navy py-2 text-xs sm:text-sm">
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                Add Supplier
              </Link>
              <Link to="/payments/new" className="btn-primary py-2 text-xs sm:text-sm">
                <Send className="h-4 w-4" aria-hidden="true" />
                Verify Payment
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 2. KPI Cards (5 metrics) */}
      <section
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        aria-label="Key payment security metrics"
      >
        {kpiItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              to={item.to}
              className="card card-hover group relative min-w-0 overflow-hidden p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 sm:p-5"
            >
              <div
                className={`pointer-events-none absolute -right-7 -top-8 h-24 w-24 rounded-full blur-2xl ${item.glowStyle}`}
                aria-hidden="true"
              />
              <div
                className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${item.accentLine}`}
                aria-hidden="true"
              />
              <div className="relative flex items-center justify-between gap-2">
                <span className="min-w-0 text-xs font-semibold text-slate-300 transition-colors group-hover:text-white">
                  {item.label}
                </span>
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ring-1 ring-inset ${item.iconStyle}`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
              </div>
              <div className="relative mt-3 flex items-baseline justify-between gap-2">
                <span
                  className={`min-w-0 break-words text-2xl font-extrabold leading-none tracking-tight tabular-nums sm:text-3xl ${item.valueStyle}`}
                >
                  {item.value}
                </span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 text-slate-600 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-300"
                  aria-hidden="true"
                />
              </div>
              <p className="relative mt-2 text-xs leading-relaxed text-slate-400">
                {item.hint}
              </p>
            </Link>
          );
        })}
      </section>

      <div className="grid min-w-0 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,2.35fr)_minmax(18rem,1fr)]">
        <div className="min-w-0 space-y-6">
      {/* 3. Interactive Charts Row (Recharts Donut + Risk Score BarChart) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        {/* Interactive Donut Chart */}
        <div className="card min-w-0 self-start p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="section-eyebrow">Risk Distribution</p>
              <h3 className="mt-0.5 text-base font-semibold text-white">
                Payment Status Breakdown
              </h3>
            </div>
            <span className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-200 tabular-nums">
              {categorizedTotal ?? 'N/A'} total
            </span>
          </div>

          {categorizedTotal === null ? (
            <div className="mt-5 flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] px-5 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 max-w-xs text-sm font-medium text-slate-200">
                Distribution unavailable
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                Status counts were incomplete or did not match the reported payment total.
              </p>
            </div>
          ) : categorizedTotal === 0 ? (
            <div className="mt-5 flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] px-5 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-200">
                No categorized payments
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                The backend reports zero payments across the available status categories.
              </p>
            </div>
          ) : (
            <div className="mt-4 flex min-w-0 flex-col items-center gap-4 lg:flex-row lg:items-center lg:gap-4">
              <div
                role="img"
                aria-label={`Payment status breakdown. ${distributionSegments.map((seg) => `${seg.label}: ${seg.count}${seg.pct !== null ? `, ${seg.pct}%` : ''}`).join('; ')}`}
                className="relative h-52 w-full min-w-0 shrink-0 sm:h-56 lg:h-52 lg:w-[46%]"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart
                    margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
                    role="presentation"
                    aria-hidden="true"
                  >
                    <Pie
                      data={chartDonutData}
                      dataKey="count"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius="47%"
                      outerRadius="78%"
                      paddingAngle={3}
                      stroke="rgba(5,11,24,0.9)"
                      strokeWidth={2}
                      onClick={(entry) => {
                        if (entry?.filter) navigate(entry.filter);
                      }}
                      className="cursor-pointer outline-none"
                    >
                      {chartDonutData.map((entry) => (
                        <Cell key={entry.key} fill={entry.stroke} aria-hidden="true" />
                      ))}
                    </Pie>
                    <Tooltip content={<DonutTooltip />} wrapperStyle={{ pointerEvents: 'none' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="grid w-full gap-2 lg:min-w-0 lg:flex-1">
                {distributionSegments.map((seg) => (
                  <Link
                    key={seg.key}
                    to={seg.filter}
                    aria-label={`View ${seg.count} ${seg.label.toLowerCase()} transactions (${seg.pct}%)`}
                    className="group flex min-h-12 min-w-0 items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5 text-xs transition-colors hover:border-white/[0.16] hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70"
                  >
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${seg.dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 leading-tight text-slate-200 group-hover:text-white">
                      {seg.label}
                    </span>
                    <span className={`shrink-0 text-right font-bold tabular-nums ${seg.textClass}`}>
                      {seg.count}
                      <span className="ml-1.5 font-normal text-slate-400">
                        {seg.pct}%
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Interactive Risk Score Bar Chart */}
        <div className="card flex min-w-0 flex-col p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="section-eyebrow">Threat Telemetry</p>
              <h3 className="mt-0.5 text-base font-semibold text-white">
                Recent Transaction Risk Scores
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Backend-returned scores for available payment records. Select a bar to open its report.
              </p>
            </div>
            {riskBarData.length > 0 && (
              <span className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-300 tabular-nums">
                {riskBarData.length} scored
              </span>
            )}
          </div>

          {riskBarData.length === 0 ? (
            <div className="mt-5 flex min-h-64 flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] px-5 py-10 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-slate-400">
                <BarChart3 className="h-5 w-5" aria-hidden="true" />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-200">
                Risk scores unavailable
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                No numeric risk scores were returned for the available payment records.
              </p>
            </div>
          ) : (
            <>
              <div
                className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2"
                aria-label="Risk score chart status legend"
              >
                {riskBarLegend.map((entry) => (
                  <span
                    key={entry.status}
                    className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300"
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: entry.color }}
                      aria-hidden="true"
                    />
                    {entry.label}
                  </span>
                ))}
              </div>
              <div
                role="img"
                aria-label={`Recent transaction risk scores. ${riskBarData.map((item) => `${item.invoice}: ${item.riskScore} out of 100`).join('; ')}`}
                className="mt-3 h-72 w-full min-w-0 sm:h-80"
              >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={riskBarData}
                  margin={{ top: 12, right: 16, left: 0, bottom: 64 }}
                  role="presentation"
                  aria-hidden="true"
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="rgba(148,163,184,0.12)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{
                      fill: '#CBD5E1',
                      fontSize: 10,
                      angle: -35,
                      textAnchor: 'end',
                    }}
                    height={76}
                    interval={0}
                    tickMargin={12}
                    axisLine={{ stroke: 'rgba(148,163,184,0.2)' }}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, 100]}
                    width={36}
                    tickCount={5}
                    tick={{ fill: '#CBD5E1', fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={<RiskBarTooltip />}
                    cursor={{ fill: 'rgba(59,130,246,0.08)' }}
                  />
                  <Bar
                    dataKey="riskScore"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                    onClick={(entry) => {
                      if (entry?.raw) handleOpenReport(entry.raw);
                    }}
                    className="cursor-pointer"
                  >
                    {riskBarData.map((entry) => (
                      <Cell key={entry.id || entry.invoice} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              </div>
            </>
          )}
        </div>
      </section>

      {/* 4. Financial Monitoring Exposure Banner */}
      <section className="relative overflow-hidden rounded-2xl border border-brand-400/20 bg-gradient-to-br from-navy-900 via-cyber-850 to-cyber-950 p-5 shadow-card sm:p-6">
        <div
          className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full bg-brand-500/[0.08] blur-3xl"
          aria-hidden="true"
        />
        <div className="relative space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-200 ring-1 ring-inset ring-brand-400/25">
              <IndianRupee className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="section-eyebrow">Financial Monitoring</p>
              <h3 className="mt-0.5 text-base font-semibold text-white">
                Payment Exposure
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                {financialMetrics
                  ? `Calculated from ${financialMetrics.recordCount} payment record${
                      financialMetrics.recordCount === 1 ? '' : 's'
                    } returned by GET /api/payments.`
                  : paymentsUnavailable
                    ? 'Payment records could not be retrieved from GET /api/payments.'
                    : 'Payment amounts are unavailable in the returned records.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/[0.09] bg-white/[0.035] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">
                  Screened amount
                </span>
                <IndianRupee className="h-4 w-4 text-brand-300" aria-hidden="true" />
              </div>
              <div className="mt-2 text-xl font-bold tracking-tight text-white tabular-nums">
                {financialMetrics
                  ? formatCurrency(financialMetrics.totalScreened)
                  : 'N/A'}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                {financialMetrics
                  ? `${financialMetrics.recordCount} records with amounts`
                  : 'Unavailable'}
              </p>
            </div>
            <div className="rounded-xl border border-orange-400/20 bg-orange-500/[0.07] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-orange-200">
                  Flagged exposure
                </span>
                <AlertTriangle className="h-4 w-4 text-orange-300" aria-hidden="true" />
              </div>
              <div className="mt-2 text-xl font-bold tracking-tight text-orange-100 tabular-nums">
                {financialMetrics
                  ? formatCurrency(financialMetrics.flaggedAmount)
                  : 'N/A'}
              </div>
              <p className="mt-1 text-[11px] text-orange-100/70">
                {financialMetrics
                  ? `${financialMetrics.flaggedCount} flagged record${
                      financialMetrics.flaggedCount === 1 ? '' : 's'
                    }${flaggedSharePct !== null ? ` · ${flaggedSharePct}% of screened` : ''}`
                  : 'Unavailable'}
              </p>
            </div>
            <div className="rounded-xl border border-yellow-400/20 bg-yellow-500/[0.06] p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-yellow-100">
                  Pending review
                </span>
                <Clock className="h-4 w-4 text-yellow-200" aria-hidden="true" />
              </div>
              <div className="mt-2 text-xl font-bold tracking-tight text-yellow-50 tabular-nums">
                {financialMetrics
                  ? formatCurrency(financialMetrics.pendingAmount)
                  : 'N/A'}
              </div>
              <p className="mt-1 text-[11px] text-yellow-100/70">
                {financialMetrics
                  ? 'Based on pending verification records'
                  : 'Unavailable'}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Recent Payment Activity (Table + Activity Timeline) */}
      <section className="grid grid-cols-1 gap-6 2xl:grid-cols-12 2xl:items-start">
        {/* Clean Recent Payment Table */}
        <div className="card min-w-0 self-start overflow-hidden 2xl:col-span-8">
          <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-white">
                Recent Payment Activity
              </h3>
              <p className="text-xs text-slate-400">
                Latest returned transactions · select a record to inspect its report
              </p>
            </div>
            <Link
              to="/payments"
              className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-brand-200 transition-colors hover:text-white"
            >
              View All Transactions
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          {recentPaymentsUnavailable ? (
            <div className="flex min-h-56 flex-col items-center justify-center px-5 py-10 text-center">
              <AlertCircle className="h-6 w-6 text-slate-500" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-slate-200">
                Transaction activity unavailable
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
                Neither the dashboard summary nor the payment records endpoint returned recent activity.
              </p>
            </div>
          ) : recentPayments.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No payment requests yet"
                description="Submit a supplier payment request to run verification and view activity here."
                action={
                  <Link to="/payments/new" className="btn-primary">
                    Verify New Payment
                  </Link>
                }
              />
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[860px] table-auto divide-y divide-white/[0.06] text-left text-sm">
                <thead className="bg-white/[0.025]">
                  <tr>
                    <th className="table-th min-w-[155px] whitespace-nowrap px-4">Supplier</th>
                    <th className="table-th min-w-[110px] whitespace-nowrap px-4">Invoice</th>
                    <th className="table-th min-w-[105px] whitespace-nowrap px-4 text-right">Amount</th>
                    <th className="table-th min-w-[170px] whitespace-nowrap px-4">Status</th>
                    <th className="table-th min-w-[128px] whitespace-nowrap px-4">Risk Score</th>
                    <th className="table-th min-w-[120px] whitespace-nowrap px-4 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {visibleRecentPayments.map((payment) => {
                    const theme = getRiskTheme(payment.status);
                    const hasScore = isValidNumber(payment.riskScore);
                    const scoreVal = hasScore
                      ? Math.min(Math.max(Number(payment.riskScore), 0), 100)
                      : null;
                    const canOpen = Boolean(payment.id);
                    const invoice = payment.invoiceNumber || payment.id || '—';

                    return (
                      <tr
                        key={payment.id || payment.invoiceNumber}
                        aria-label={
                          canOpen
                            ? `Open verification report for ${invoice}`
                            : undefined
                        }
                        onClick={canOpen ? () => handleOpenReport(payment) : undefined}
                        onKeyDown={
                          canOpen
                            ? (e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleOpenReport(payment);
                                }
                              }
                            : undefined
                        }
                        tabIndex={canOpen ? 0 : undefined}
                        className={`transition-colors hover:bg-white/[0.04] focus-visible:bg-white/[0.05] focus-visible:outline-none ${
                          canOpen ? 'cursor-pointer' : ''
                        }`}
                      >
                        <td className="px-4 py-3.5 align-middle">
                          <div className="max-w-[13rem] truncate font-medium text-white" title={payment.supplierName || payment.beneficiaryName}>
                            {payment.supplierName || payment.beneficiaryName || '—'}
                          </div>
                          {payment.supplierId && (
                            <div className="max-w-[13rem] truncate font-mono text-[11px] text-slate-400">
                              {payment.supplierId}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 align-middle font-mono text-xs font-medium text-slate-200">
                          <span className="block max-w-[9.5rem] truncate" title={payment.invoiceNumber || payment.id || 'Unavailable'}>
                            {invoice}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 align-middle text-right font-semibold text-white tabular-nums">
                          {formatCurrency(payment.amount)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 align-middle">
                          <div className="inline-flex max-w-full items-center">
                            <StatusBadge status={payment.status} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 align-middle">
                          {hasScore ? (
                            <div className="inline-flex min-w-[96px] items-center gap-2.5 whitespace-nowrap">
                              <span
                                className={`w-7 shrink-0 text-right text-xs font-bold tabular-nums ${theme.textClass}`}
                              >
                                {scoreVal}
                              </span>
                              <div
                                className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-white/[0.08]"
                                aria-hidden="true"
                              >
                                <div
                                  className={`h-full rounded-full ${theme.barClass}`}
                                  style={{ width: `${scoreVal}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs font-medium text-slate-400">N/A</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 align-middle text-right text-xs text-slate-400">
                          <div className="whitespace-nowrap font-medium text-slate-200">
                            {formatPaymentDate(payment.createdAt)}
                          </div>
                          <div className="mt-1 whitespace-nowrap font-mono text-[11px] text-slate-400">
                            {formatPaymentTime(payment.createdAt)}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>

              <div className="divide-y divide-white/[0.06] xl:hidden">
                {visibleRecentPayments.map((payment) => {
                  const theme = getRiskTheme(payment.status);
                  const hasScore = isValidNumber(payment.riskScore);
                  const scoreVal = hasScore
                    ? Math.min(Math.max(Number(payment.riskScore), 0), 100)
                    : null;
                  const canOpen = Boolean(payment.id);
                  const invoice = payment.invoiceNumber || payment.id || '—';

                  return (
                    <article
                      key={payment.id || payment.invoiceNumber}
                      className={`p-4 ${theme.cardBorder} ${
                        normalizeRiskStatus(payment.status) === RISK_STATUS.HIGH_RISK
                          ? 'bg-red-500/[0.035]'
                          : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-sm font-semibold text-white"
                            title={payment.supplierName || payment.beneficiaryName}
                          >
                            {payment.supplierName || payment.beneficiaryName || 'Supplier unavailable'}
                          </p>
                          {payment.supplierId && (
                            <p className="mt-0.5 truncate font-mono text-[11px] text-slate-400">
                              {payment.supplierId}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0">
                          <StatusBadge status={payment.status} showIcon={false} />
                        </div>
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Invoice
                          </p>
                          <p className="mt-1 truncate font-mono text-xs font-medium text-slate-100" title={invoice}>
                            {invoice}
                          </p>
                        </div>
                        <div className="min-w-0 text-right">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Amount
                          </p>
                          <p className="mt-1 truncate font-semibold text-white tabular-nums">
                            {formatCurrency(payment.amount)}
                          </p>
                        </div>
                        <div className="col-span-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-white/[0.06] pt-2.5">
                          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            Risk score
                          </span>
                          {hasScore ? (
                            <span className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap">
                              <span className={`min-w-[1.75rem] text-right text-xs font-bold tabular-nums ${theme.textClass}`}>
                                {scoreVal}
                              </span>
                              <span className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-white/[0.08]" aria-hidden="true">
                                <span
                                  className={`block h-full rounded-full ${theme.barClass}`}
                                  style={{ width: `${scoreVal}%` }}
                                />
                              </span>
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-slate-400">
                              N/A
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-3">
                        <span className="text-right text-[11px] text-slate-400">
                          <span className="block whitespace-nowrap">
                            {formatPaymentDate(payment.createdAt)}
                          </span>
                          <span className="mt-0.5 block whitespace-nowrap font-mono">
                            {formatPaymentTime(payment.createdAt)}
                          </span>
                        </span>
                        {canOpen ? (
                          <button
                            type="button"
                            onClick={() => handleOpenReport(payment)}
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-200 hover:text-white"
                          >
                            Open report
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-xs text-slate-500">
                            Report unavailable
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Payment Activity Timeline */}
        <div className="card flex min-w-0 flex-col overflow-hidden 2xl:col-span-4">
          <div className="flex items-center gap-3 border-b border-white/[0.07] px-5 py-4 sm:px-6">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-500/15 text-accent-200 ring-1 ring-inset ring-accent-400/25">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-white">
                Activity Timeline
              </h3>
              <p className="text-[11px] text-slate-400">
                Latest returned payment activity
              </p>
            </div>
          </div>

          <div className="flex-1 p-5">
            {recentPaymentsUnavailable ? (
              <div className="flex min-h-48 flex-col items-center justify-center text-center">
                <AlertCircle className="h-5 w-5 text-slate-500" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-slate-300">
                  Activity unavailable
                </p>
                <p className="mt-1 max-w-xs text-[11px] leading-relaxed text-slate-500">
                  No recent payment activity was returned by the available API responses.
                </p>
              </div>
            ) : recentPayments.length === 0 ? (
              <div className="flex min-h-48 flex-col items-center justify-center text-center">
                <Activity className="h-5 w-5 text-slate-500" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-slate-300">
                  No recent activity
                </p>
                <p className="mt-1 text-[11px] text-slate-500">
                  No payment records were returned.
                </p>
              </div>
            ) : (
              <ol className="relative space-y-2 border-l border-white/[0.1] pl-4">
                {recentPayments.slice(0, 5).map((item) => {
                  const theme = getRiskTheme(item.status);
                  const invoice = item.invoiceNumber || item.id || 'Payment';
                  return (
                    <li key={item.id || item.invoiceNumber} className="relative">
                      <span
                        className={`absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full ring-4 ring-cyber-850 ${theme.dotClass}`}
                        aria-hidden="true"
                      />
                      <button
                        type="button"
                        disabled={!item.id}
                        onClick={() => handleOpenReport(item)}
                        aria-label={
                          item.id
                            ? `Open report for ${invoice}`
                            : `${invoice}, report unavailable`
                        }
                        className="w-full min-w-0 rounded-xl px-3 py-3 text-left transition-colors hover:bg-white/[0.045] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70 disabled:cursor-default disabled:hover:bg-transparent"
                      >
                        <div className="flex min-w-0 items-center justify-between gap-2">
                          <span className="min-w-0 flex-1 truncate font-mono text-xs font-semibold text-white" title={invoice}>
                            {invoice}
                          </span>
                          <div className="shrink-0">
                            <StatusBadge status={item.status} showIcon={false} />
                          </div>
                        </div>
                        <div className="mt-1 truncate text-xs text-slate-400">
                          {item.supplierName || item.beneficiaryName || 'Supplier unavailable'}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px]">
                          <span className="font-semibold text-slate-200 tabular-nums">
                            {formatCurrency(item.amount)}
                          </span>
                          {isValidNumber(item.riskScore) && (
                            <span className={`font-semibold tabular-nums ${theme.textClass}`}>
                              Risk {item.riskScore}
                            </span>
                          )}
                          <span className="w-full text-[10px] text-slate-500">
                            {formatPaymentDate(item.createdAt)} · {formatPaymentTime(item.createdAt)}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </div>
      </section>

        </div>
        <SecurityOperationsPanel
          priorityAlerts={priorityAlerts}
          alertsUnavailable={riskAlertsUnavailable}
          isMockMode={IS_MOCK_MODE}
          apiConnectionState={apiConnectionState}
          onInspect={handleOpenReport}
        />
      </div>

      {/* Additional alerts not already shown in Priority Review */}
      {dashboardPrefs.showAlertsBreakdown &&
        !riskAlertsUnavailable &&
        additionalRiskAlerts.length > 0 && (
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/15 text-orange-300 ring-1 ring-inset ring-orange-400/25">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-white">
                  Additional Risk Alerts
                </h3>
                <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                  {additionalRiskAlerts.length}
                </span>
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-400">
                Other backend-returned review items not shown in the priority queue
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 p-4 sm:p-5 md:grid-cols-2 xl:grid-cols-3">
            {additionalRiskAlerts.map((alert) => {
              const theme = getRiskTheme(alert.status);
              const flags = Array.isArray(alert.flags) ? alert.flags : [];
              const primaryIssue =
                flags.length > 0
                  ? flags[0]
                  : alert.requiresVerification
                    ? 'Independent verification required'
                    : 'Flagged by verification response';
              const extraFlags = flags.length > 1 ? flags.length - 1 : 0;
              const identifier = alert.invoiceNumber || alert.id || 'Alert';
              const hasScore = isValidNumber(alert.riskScore);

              return (
                <div
                  key={alert.id || alert.invoiceNumber}
                  className={`relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 transition-all duration-200 hover:border-white/[0.18] hover:bg-white/[0.05] ${theme.cardBorder}`}
                >
                  <span
                    className={`absolute inset-y-0 left-0 w-1 ${theme.barClass}`}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate font-mono text-sm font-semibold text-white" title={identifier}>
                        {identifier}
                      </span>
                      <StatusBadge status={alert.status} showIcon={false} />
                    </div>
                    <p className="mt-1.5 truncate text-sm font-medium text-slate-200" title={alert.supplierName || alert.beneficiaryName}>
                      {alert.supplierName || alert.beneficiaryName || 'Supplier unavailable'}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      {primaryIssue}
                      {extraFlags > 0 && (
                        <span className="ml-1 font-medium text-slate-300">
                          (+{extraFlags} more)
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="mt-4 flex items-end justify-between gap-3 border-t border-white/[0.06] pt-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-white tabular-nums">
                        {formatCurrency(alert.amount)}
                      </div>
                      <div className={`mt-1 text-[11px] font-medium tabular-nums ${hasScore ? theme.textClass : 'text-slate-400'}`}>
                        Risk score {hasScore ? alert.riskScore : 'N/A'}
                      </div>
                    </div>
                    {alert.id ? (
                      <button
                        type="button"
                        onClick={() => handleOpenReport(alert)}
                        className="inline-flex items-center gap-1 font-semibold text-brand-300 hover:text-brand-200"
                      >
                        Inspect
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    ) : (
                      <span className="text-slate-500">No ID</span>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </section>
      )}
    </div>
  );
}
