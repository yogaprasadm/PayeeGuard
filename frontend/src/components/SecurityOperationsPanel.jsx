import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  ClipboardCheck,
  FileCheck2,
  FlaskConical,
  Server,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import StatusBadge from './StatusBadge';
import { getRiskTheme } from '../utils/risk';

const WORKFLOW_STEPS = [
  { label: 'Supplier record lookup', icon: Building2 },
  { label: 'Bank detail comparison', icon: ArrowLeftRight },
  { label: 'Payment risk assessment', icon: ShieldAlert },
  { label: 'Independent review', icon: UserCheck },
];

const CONNECTION_STATES = {
  unknown: {
    label: 'API Not Checked',
    detail: 'No backend request has completed yet.',
    classes: 'border-slate-400/25 bg-slate-500/10 text-slate-200',
    dot: 'bg-slate-400',
    icon: Server,
  },
  checking: {
    label: 'Checking API',
    detail: 'A request to the backend is in progress.',
    classes: 'border-brand-400/25 bg-brand-500/10 text-brand-100',
    dot: 'bg-brand-300',
    icon: Server,
  },
  connected: {
    label: 'API Connected',
    detail: 'The backend endpoint responded to a request.',
    classes: 'border-emerald-400/25 bg-emerald-500/10 text-emerald-100',
    dot: 'bg-emerald-400',
    icon: Server,
  },
  unavailable: {
    label: 'API Unavailable',
    detail: 'The latest backend request could not reach the endpoint.',
    classes: 'border-red-400/25 bg-red-500/10 text-red-100',
    dot: 'bg-red-400',
    icon: AlertCircle,
  },
};

function isValidRiskScore(value) {
  return (
    value !== null &&
    value !== undefined &&
    value !== '' &&
    Number.isFinite(Number(value))
  );
}

function PriorityRecord({ payment, onInspect }) {
  const theme = getRiskTheme(payment.status);
  const hasScore = isValidRiskScore(payment.riskScore);
  const score = hasScore
    ? Math.min(Math.max(Number(payment.riskScore), 0), 100)
    : null;
  const flags = Array.isArray(payment.flags) ? payment.flags : [];
  const firstTextFlag = flags.find(
    (flag) => typeof flag === 'string' && flag.trim()
  );

  return (
    <article
      className={`min-w-0 rounded-xl border border-white/[0.08] border-l-2 bg-white/[0.025] p-3 ${theme.cardBorder}`}
    >
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
        <div className="min-w-0">
          <p className="truncate font-mono text-xs font-semibold text-white" title={payment.invoiceNumber || undefined}>
            {payment.invoiceNumber || 'Invoice unavailable'}
          </p>
          <p className="mt-1 truncate text-xs text-slate-400" title={payment.supplierName || payment.beneficiaryName || undefined}>
            {payment.supplierName || payment.beneficiaryName || 'Supplier unavailable'}
          </p>
        </div>
        <div className="max-w-full justify-self-end">
          <StatusBadge status={payment.status} showIcon={false} />
        </div>
      </div>

      {firstTextFlag && (
        <p className="mt-2 line-clamp-2 text-[11px] leading-relaxed text-slate-400">
          {firstTextFlag}
          {flags.length > 1 && (
            <span className="ml-1 font-medium text-slate-300">
              (+{flags.length - 1} more)
            </span>
          )}
        </p>
      )}

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-white/[0.06] pt-2.5">
        <div>
          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
            Backend risk score
          </p>
          <p className={`mt-0.5 text-xs font-bold tabular-nums ${hasScore ? theme.textClass : 'text-slate-400'}`}>
            {score === null ? 'N/A' : `${score} / 100`}
          </p>
        </div>
        {payment.id ? (
          <button
            type="button"
            onClick={() => onInspect(payment)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-brand-200 transition-colors hover:bg-brand-400/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70"
          >
            Inspect
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <span className="text-[11px] text-slate-500">Report unavailable</span>
        )}
      </div>
    </article>
  );
}

export default function SecurityOperationsPanel({
  priorityAlerts,
  alertsUnavailable,
  isMockMode,
  apiConnectionState,
  onInspect,
}) {
  const visibleAlerts = priorityAlerts.slice(0, 3);
  const connection =
    CONNECTION_STATES[apiConnectionState] || CONNECTION_STATES.unknown;
  const ConnectionIcon = connection.icon;
  const ModeIcon = isMockMode ? FlaskConical : Server;

  return (
    <aside
      aria-labelledby="security-operations-heading"
      className="card min-w-0 overflow-hidden"
    >
      <div className="border-b border-white/[0.07] bg-gradient-to-r from-brand-500/[0.08] to-accent-500/[0.04] px-4 py-4 sm:px-5">
        <h2
          id="security-operations-heading"
          className="text-sm font-bold uppercase tracking-[0.12em] text-brand-100"
        >
          SECURITY OPERATIONS
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          Review backend-returned activity and application state.
        </p>
      </div>

      <div className="space-y-5 p-4 sm:p-5">
        <section aria-labelledby="priority-review-heading">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-orange-300" aria-hidden="true" />
              <h3 id="priority-review-heading" className="text-sm font-semibold text-white">
                Priority Review
              </h3>
            </div>
            <span className="shrink-0 rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-slate-300 tabular-nums">
              {alertsUnavailable ? 'N/A' : `${visibleAlerts.length} / ${priorityAlerts.length}`}
            </span>
          </div>

          {alertsUnavailable ? (
            <div className="rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] px-3 py-5 text-center">
              <AlertCircle className="mx-auto h-5 w-5 text-slate-500" aria-hidden="true" />
              <p className="mt-2 text-xs font-medium text-slate-200">
                Priority records unavailable
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                The available API responses did not provide records to review.
              </p>
            </div>
          ) : priorityAlerts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] px-3 py-5 text-center">
              <ShieldCheck className="mx-auto h-5 w-5 text-emerald-300" aria-hidden="true" />
              <p className="mt-2 text-xs font-medium text-slate-200">
                No priority records returned
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                No high-risk, suspicious, or pending records were included in the available data.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleAlerts.map((payment, index) => (
                <PriorityRecord
                  key={payment.id || payment.invoiceNumber || `priority-${index}`}
                  payment={payment}
                  onInspect={onInspect}
                />
              ))}
              {priorityAlerts.length > visibleAlerts.length && (
                <p className="px-1 text-[11px] text-slate-500">
                  {priorityAlerts.length - visibleAlerts.length} additional record
                  {priorityAlerts.length - visibleAlerts.length === 1 ? '' : 's'} appear in Additional Risk Alerts below.
                </p>
              )}
            </div>
          )}
        </section>

        <section
          aria-labelledby="verification-workflow-heading"
          className="border-t border-white/[0.07] pt-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 id="verification-workflow-heading" className="text-sm font-semibold text-white">
              Verification Workflow
            </h3>
            <span className="rounded-full border border-white/[0.08] bg-white/[0.035] px-2 py-0.5 text-[10px] font-medium text-slate-400">
              Process guide
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Illustrative stages, not live progress or completion indicators.
          </p>
          <ol className="relative mt-3 space-y-2.5 before:absolute before:bottom-3 before:left-[13px] before:top-3 before:w-px before:bg-gradient-to-b before:from-brand-400/35 before:to-accent-400/20">
            {WORKFLOW_STEPS.map((step, index) => {
              const Icon = step.icon;
              return (
                <li key={step.label} className="flex items-center gap-2.5">
                  <span className="relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-brand-300/15 bg-cyber-900 text-brand-200">
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="text-xs text-slate-300">
                    <span className="mr-1.5 font-mono text-[10px] text-slate-500">
                      0{index + 1}
                    </span>
                    {step.label}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        <section
          aria-labelledby="system-environment-heading"
          className="border-t border-white/[0.07] pt-4"
        >
          <h3 id="system-environment-heading" className="text-sm font-semibold text-white">
            System Environment
          </h3>
          <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3">
            <div className="flex items-center gap-2.5">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${
                  isMockMode
                    ? 'bg-yellow-500/10 text-yellow-200 ring-yellow-400/20'
                    : 'bg-brand-500/10 text-brand-200 ring-brand-400/20'
                }`}
              >
                <ModeIcon className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  Data mode
                </p>
                <p className={`text-xs font-semibold ${isMockMode ? 'text-yellow-100' : 'text-brand-100'}`}>
                  {isMockMode ? 'Mock Mode' : 'Live API'}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
              {isMockMode
                ? 'Local preview data is in use; live API responses are not used in this mode.'
                : 'Payment and supplier requests use the configured backend.'}
            </p>

            <div className="mt-3 border-t border-white/[0.06] pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                  API connection
                </p>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[10px] font-semibold ${connection.classes}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${connection.dot}`} aria-hidden="true" />
                  {connection.label}
                </span>
              </div>
              <p className="mt-1.5 flex items-center gap-1.5 text-[11px] leading-relaxed text-slate-500">
                <ConnectionIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                {connection.detail}
              </p>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="security-quick-actions-heading"
          className="border-t border-white/[0.07] pt-4"
        >
          <h3 id="security-quick-actions-heading" className="text-sm font-semibold text-white">
            Quick Actions
          </h3>
          <div className="mt-2 grid grid-cols-1 gap-1.5">
            <Link
              to="/payments/new"
              className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-brand-400/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70"
            >
              <span className="flex items-center gap-2">
                <ClipboardCheck className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
                Verify Payment
              </span>
              <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
            </Link>
            <Link
              to="/payments"
              className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-brand-400/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70"
            >
              <span className="flex items-center gap-2">
                <FileCheck2 className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
                View All Transactions
              </span>
              <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
            </Link>
            <Link
              to="/suppliers"
              className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-brand-400/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70"
            >
              <span className="flex items-center gap-2">
                <Building2 className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
                Manage Suppliers
              </span>
              <ArrowRight className="h-3 w-3 text-slate-500" aria-hidden="true" />
            </Link>
          </div>
        </section>
      </div>
    </aside>
  );
}
