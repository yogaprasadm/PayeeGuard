import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bell,
  CalendarClock,
  Clock,
  FlaskConical,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  Server,
  Settings as SettingsIcon,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationsContext';
import {
  getApiConnectionState,
  getPaymentsPage,
  IS_MOCK_MODE,
  subscribeToApiConnectionState,
} from '../services/api';
import { formatCurrency } from '../utils/format';
import StatusBadge from '../components/StatusBadge';

function available(value) {
  if (typeof value === 'string') return value.trim() ? value.trim() : 'Not available';
  return value === null || value === undefined ? 'Not available' : String(value);
}

function hasValue(value) {
  return typeof value === 'string' ? Boolean(value.trim()) : value !== null && value !== undefined;
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not available'
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

function getInitials(displayName, username) {
  const source = (displayName || username || '').trim();
  if (!source) return '';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function DetailItem({ icon: Icon, label, value, hint, accent = false, muted = false }) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 transition-colors hover:border-white/[0.13]">
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </div>
      <p
        className={`mt-2 break-words text-sm font-semibold ${
          accent
            ? 'text-emerald-300'
            : muted
              ? 'text-slate-400'
              : 'text-slate-100'
        }`}
      >
        {value}
      </p>
      {hint && (
        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{hint}</p>
      )}
    </div>
  );
}

function apiConnectionSummary(state) {
  if (IS_MOCK_MODE) {
    return {
      label: 'Mock fallback mode',
      detail: 'Using local preview data instead of a live API.',
      classes: 'bg-yellow-500/15 text-yellow-200 ring-yellow-400/30',
      Icon: FlaskConical,
    };
  }
  const map = {
    connected: {
      label: 'API connected',
      detail: 'Latest request reached the configured backend.',
      classes: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30',
      Icon: Server,
    },
    checking: {
      label: 'Checking API',
      detail: 'A backend request is currently in progress.',
      classes: 'bg-brand-500/15 text-brand-200 ring-brand-400/30',
      Icon: Server,
    },
    unavailable: {
      label: 'API unavailable',
      detail: 'The latest live backend request could not connect.',
      classes: 'bg-red-500/15 text-red-300 ring-red-400/30',
      Icon: Server,
    },
    unknown: {
      label: 'Not checked yet',
      detail: 'No live backend request has completed in this session.',
      classes: 'bg-slate-500/15 text-slate-300 ring-slate-400/25',
      Icon: Server,
    },
  };
  return map[state] || map.unknown;
}

export default function Profile() {
  const {
    isAuthenticated,
    username,
    profile,
    sessionStartedAt,
    sessionMeta,
    logout,
  } = useAuth();
  const { notifications, unreadCount } = useNotifications();
  const apiConnectionState = useSyncExternalStore(
    subscribeToApiConnectionState,
    getApiConnectionState,
    getApiConnectionState
  );

  const [recentVerifications, setRecentVerifications] = useState([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState('');

  const loadWorkspaceActivity = async () => {
    setActivityLoading(true);
    setActivityError('');
    try {
      const page = await getPaymentsPage({ limit: 5, offset: 0 });
      setRecentVerifications(Array.isArray(page?.payments) ? page.payments : []);
    } catch (err) {
      setRecentVerifications([]);
      setActivityError(
        err?.message || 'Unable to load recent workspace verification records.'
      );
    } finally {
      setActivityLoading(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated) {
      setActivityLoading(false);
      return;
    }
    loadWorkspaceActivity();
  }, [isAuthenticated]);

  const displayName = hasValue(profile?.displayName) ? profile.displayName.trim() : '';
  const email = hasValue(profile?.email) ? profile.email.trim() : '';
  const accountRole = hasValue(profile?.role) ? profile.role.trim() : '';
  const accountCreatedAt = formatDate(profile?.accountCreatedAt);
  const lastLogin = formatDate(profile?.lastLogin);
  const sessionStartFormatted = formatDate(sessionStartedAt);
  const tokenIssuedFormatted = formatDate(sessionMeta?.issuedAt);
  const tokenExpiresFormatted = formatDate(sessionMeta?.expiresAt);
  const authMethod = hasValue(profile?.authMethod)
    ? profile.authMethod.trim()
    : sessionMeta?.tokenType || 'Bearer access token';

  const initials = useMemo(
    () => getInitials(displayName, username),
    [displayName, username]
  );

  const criticalAlertCount = useMemo(
    () => notifications.filter((item) => item.severity === 'critical').length,
    [notifications]
  );

  const connection = apiConnectionSummary(apiConnectionState);
  const ConnectionIcon = connection.Icon;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Account Management</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Account Overview
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Review the identity, authentication, session, and workspace activity data currently exposed to this session.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className={`inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ${
              isAuthenticated
                ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25'
                : 'bg-slate-500/15 text-slate-300 ring-slate-400/25'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                isAuthenticated ? 'bg-emerald-400' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            {isAuthenticated ? 'Authenticated' : 'Session inactive'}
          </div>
          <Link to="/settings" className="btn-secondary px-3 py-2 text-xs">
            <SettingsIcon className="h-3.5 w-3.5" aria-hidden="true" />
            Manage Settings
          </Link>
        </div>
      </div>

      {/* Hero Identity & Account Details */}
      <section className="card overflow-hidden">
        <div className="border-b border-white/[0.07] bg-gradient-to-r from-brand-500/12 via-cyber-850/60 to-accent-500/[0.08] px-5 py-6 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500/30 to-accent-500/20 text-lg font-bold tracking-wide text-brand-100 ring-1 ring-inset ring-brand-300/30">
                {initials || <UserRound className="h-8 w-8" aria-hidden="true" />}
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-300/85">
                  PayeeGuard Account
                </p>
                <h2 className="mt-1 truncate text-xl font-bold text-white sm:text-2xl">
                  {displayName || available(username)}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="truncate font-mono text-slate-300">
                    @{available(username)}
                  </span>
                  {accountRole ? (
                    <span className="rounded-full bg-brand-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-brand-200 ring-1 ring-inset ring-brand-400/25">
                      {accountRole}
                    </span>
                  ) : (
                    <span className="rounded-full bg-white/[0.05] px-2.5 py-0.5 text-[11px] font-medium text-slate-400 ring-1 ring-inset ring-white/[0.08]">
                      Role not provided
                    </span>
                  )}
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${connection.classes}`}
                  >
                    <ConnectionIcon className="h-3 w-3" aria-hidden="true" />
                    {connection.label}
                  </span>
                </div>
                {!displayName && (
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    No separate display name was returned by the authentication service; showing session username.
                  </p>
                )}
              </div>
            </div>

            {isAuthenticated && (
              <button
                type="button"
                onClick={logout}
                className="btn-secondary w-fit shrink-0 px-3.5 py-2 text-xs text-slate-200 hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            )}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-white">Account Information</h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Fields populated directly from the active session and login response. Missing values indicate data not exposed by the backend.
            </p>
          </div>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem
              icon={KeyRound}
              label="Username"
              value={available(username)}
              muted={!hasValue(username)}
            />
            <DetailItem
              icon={UserRound}
              label="Display name"
              value={displayName || 'Not available'}
              muted={!displayName}
            />
            <DetailItem
              icon={Mail}
              label="Email address"
              value={email || 'Not available'}
              muted={!email}
              hint={!email ? 'Not returned by login response.' : undefined}
            />
            <DetailItem
              icon={ShieldCheck}
              label="Account role"
              value={accountRole || 'Not available'}
              muted={!accountRole}
              hint={!accountRole ? 'No role claim provided.' : undefined}
            />
            <DetailItem
              icon={Activity}
              label="Account status"
              value={isAuthenticated ? 'Authenticated' : 'Session inactive'}
              accent={isAuthenticated}
            />
            <DetailItem
              icon={CalendarClock}
              label="Account created"
              value={accountCreatedAt}
              muted={accountCreatedAt === 'Not available'}
            />
            <DetailItem
              icon={LogIn}
              label="Last login (backend)"
              value={lastLogin}
              muted={lastLogin === 'Not available'}
              hint={
                lastLogin === 'Not available'
                  ? 'No historical login timestamp returned by the server.'
                  : undefined
              }
            />
            <DetailItem
              icon={Clock}
              label="Current session started"
              value={sessionStartFormatted}
              muted={sessionStartFormatted === 'Not available'}
              hint={
                sessionStartFormatted !== 'Not available'
                  ? 'Observed when you signed in on this browser tab.'
                  : 'Recorded on the next sign-in.'
              }
            />
          </div>
        </div>
      </section>

      {/* Security & Authentication + Browser Notification Summary */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="card p-5 sm:p-6 lg:col-span-7">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-300 ring-1 ring-inset ring-emerald-400/20">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Security & Authentication</h2>
              <p className="mt-1 text-sm text-slate-400">
                Active session protection and token metadata without exposing credentials.
              </p>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <DetailItem
              icon={ShieldCheck}
              label="Authentication status"
              value={isAuthenticated ? 'Authenticated' : 'Not authenticated'}
              accent={isAuthenticated}
            />
            <DetailItem
              icon={Activity}
              label="Session state"
              value={isAuthenticated ? 'Active' : 'Inactive'}
              accent={isAuthenticated}
            />
            <DetailItem
              icon={KeyRound}
              label="Authentication method"
              value={authMethod}
            />
            <DetailItem
              icon={Server}
              label="API connection"
              value={connection.label}
              hint={connection.detail}
            />
            <DetailItem
              icon={CalendarClock}
              label="Token issued"
              value={tokenIssuedFormatted}
              muted={tokenIssuedFormatted === 'Not available'}
              hint={
                !sessionMeta?.isJwt
                  ? 'Opaque token format does not expose timestamps client-side.'
                  : undefined
              }
            />
            <DetailItem
              icon={Clock}
              label="Token expires"
              value={tokenExpiresFormatted}
              muted={tokenExpiresFormatted === 'Not available'}
              hint={
                sessionMeta?.isJwt && tokenExpiresFormatted !== 'Not available'
                  ? 'Read from the token expiry claim; enforced by the backend.'
                  : 'Expiry is enforced by the backend.'
              }
            />
          </div>

          <p className="mt-4 rounded-xl border border-brand-400/15 bg-brand-500/[0.06] px-4 py-3 text-xs leading-relaxed text-slate-300">
            Tokens are kept in browser <span className="font-mono text-brand-200">sessionStorage</span> and automatically cleared when you sign out or receive a 401 session-expired response. Passwords and raw access tokens are never rendered on this page.
          </p>
        </section>

        <section className="card flex flex-col p-5 sm:p-6 lg:col-span-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
              <Bell className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Session Alerts Snapshot</h2>
              <p className="mt-1 text-sm text-slate-400">
                Workspace events currently stored in this browser.
              </p>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-center">
              <p className="text-2xl font-bold text-white tabular-nums">{notifications.length}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Stored</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-center">
              <p className="text-2xl font-bold text-brand-200 tabular-nums">{unreadCount}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Unread</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-center">
              <p className="text-2xl font-bold text-red-300 tabular-nums">{criticalAlertCount}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Critical</p>
            </div>
          </div>

          <div className="mt-4 flex-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-4">
            <p className="text-xs font-semibold text-slate-200">Account login history</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              No dedicated user-specific login-history or audit-log API is exposed by the current backend.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/notifications" className="btn-secondary flex-1 px-3 py-2 text-xs">
              Open Notifications
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Link to="/settings" className="btn-ghost px-3 py-2 text-xs">
              Alert Settings
            </Link>
          </div>
        </section>
      </div>

      {/* Workspace Verification Activity (real data from /api/payments) */}
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Recent Workspace Activity
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Latest payment verifications returned by <span className="font-mono text-slate-300">/api/payments</span>. Note: records are workspace-level because the API does not associate individual users with payments.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadWorkspaceActivity}
              disabled={activityLoading}
              className="btn-ghost px-3 py-1.5 text-xs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${activityLoading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
            <Link to="/payments" className="btn-secondary px-3 py-1.5 text-xs">
              View All
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {activityLoading ? (
          <div className="flex min-h-36 items-center justify-center gap-2 p-6 text-sm text-slate-400">
            <RefreshCw className="h-4 w-4 animate-spin text-brand-300" aria-hidden="true" />
            Loading recent workspace verifications...
          </div>
        ) : activityError ? (
          <div className="flex flex-col items-center justify-center gap-2 px-5 py-8 text-center">
            <AlertCircle className="h-6 w-6 text-amber-300" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-100">Activity unavailable</p>
            <p className="max-w-md text-xs leading-relaxed text-slate-400">{activityError}</p>
          </div>
        ) : recentVerifications.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <p className="text-sm font-medium text-slate-200">No verification records yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Payment verifications submitted in this workspace will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {recentVerifications.map((payment) => (
              <div
                key={payment.id || payment.invoiceNumber}
                className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-white/[0.025] sm:flex-row sm:items-center sm:justify-between sm:px-6"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-white">
                      {payment.invoiceNumber || payment.id || 'Verification record'}
                    </span>
                    <StatusBadge status={payment.status} size="sm" />
                  </div>
                  <p className="mt-1 truncate text-xs text-slate-400">
                    {payment.supplierName || payment.beneficiaryName || 'Supplier not specified'}
                    {payment.amount !== null && payment.amount !== undefined
                      ? ` · ${formatCurrency(payment.amount)}`
                      : ''}
                    {payment.createdAt ? ` · ${formatDate(payment.createdAt)}` : ''}
                  </p>
                </div>
                {payment.id && (
                  <Link
                    to={`/payments/${encodeURIComponent(payment.id)}`}
                    className="btn-ghost w-fit shrink-0 px-3 py-1.5 text-xs text-brand-200 hover:text-white"
                  >
                    Open Report
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
