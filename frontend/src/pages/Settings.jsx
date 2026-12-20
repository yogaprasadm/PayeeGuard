import { useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import {
  Bell,
  Building2,
  CheckCircle2,
  Clock,
  FlaskConical,
  Info,
  KeyRound,
  LayoutDashboard,
  LayoutList,
  LockKeyhole,
  LogOut,
  MonitorCog,
  Palette,
  RotateCcw,
  Save,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationsContext';
import {
  getApiConnectionState,
  IS_MOCK_MODE,
  subscribeToApiConnectionState,
} from '../services/api';
import {
  clearRememberedUsername,
  DEFAULT_PREFERENCES,
  readPreferences,
  readRememberedUsername,
  RECENT_LIMIT_OPTIONS,
  resetPreferencesToDefaults,
  savePreferences as persistPreferences,
} from '../utils/preferences';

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

function arePreferencesEqual(a, b) {
  return (
    a.paymentVerification === b.paymentVerification &&
    a.highRisk === b.highRisk &&
    a.supplier === b.supplier &&
    a.general === b.general &&
    a.compactView === b.compactView &&
    a.density === b.density &&
    a.reducedMotion === b.reducedMotion &&
    Number(a.dashboardRecentLimit) === Number(b.dashboardRecentLimit) &&
    a.dashboardShowAlertsBreakdown === b.dashboardShowAlertsBreakdown
  );
}

function PreferenceToggle({
  checked,
  label,
  description,
  icon: Icon,
  onChange,
  disabled = false,
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4 transition-colors hover:border-white/[0.13] ${
        disabled ? 'opacity-60' : ''
      }`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">{label}</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            {description}
          </p>
        </div>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full ring-1 ring-inset transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 disabled:cursor-not-allowed ${
          checked
            ? 'bg-brand-500 ring-brand-400/50'
            : 'bg-slate-700 ring-white/10'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-[22px]' : 'translate-x-0.5'
          }`}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}

function SectionHeading({ icon: Icon, title, description }) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </div>
      <div>
        <h2 className="text-lg font-semibold text-white">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-slate-400">{description}</p>
        )}
      </div>
    </div>
  );
}

function InfoCard({ icon: Icon, label, value, hint, accent = false, children }) {
  return (
    <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
      <div>
        <Icon
          className={`h-4 w-4 ${accent ? 'text-emerald-400' : 'text-brand-300'}`}
          aria-hidden="true"
        />
        <p className="mt-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
          {label}
        </p>
        <p
          className={`mt-1 break-words text-sm font-semibold ${
            accent ? 'text-emerald-300' : 'text-slate-100'
          }`}
        >
          {value}
        </p>
        {hint && (
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{hint}</p>
        )}
      </div>
      {children}
    </div>
  );
}

export default function Settings() {
  const { isAuthenticated, username, sessionStartedAt, sessionMeta, logout } =
    useAuth();
  const { notifications, unreadCount } = useNotifications();
  const apiConnectionState = useSyncExternalStore(
    subscribeToApiConnectionState,
    getApiConnectionState,
    getApiConnectionState
  );

  const [savedPreferences, setSavedPreferences] = useState(readPreferences);
  const [preferences, setPreferences] = useState(savedPreferences);
  const [rememberedUsername, setRememberedUsername] = useState(
    readRememberedUsername
  );
  const [feedback, setFeedback] = useState(null);

  const hasUnsavedChanges = useMemo(
    () => !arePreferencesEqual(preferences, savedPreferences),
    [preferences, savedPreferences]
  );

  const isAtDefaults = useMemo(
    () => arePreferencesEqual(preferences, DEFAULT_PREFERENCES),
    [preferences]
  );

  const setPreference = (key, value) => {
    setPreferences((current) => ({ ...current, [key]: value }));
    setFeedback(null);
  };

  const handleSave = () => {
    try {
      const normalized = persistPreferences(preferences);
      setSavedPreferences(normalized);
      setPreferences(normalized);
      setFeedback({
        tone: 'success',
        message: 'Preferences saved and applied to this browser.',
      });
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Preferences could not be saved in this browser.',
      });
    }
  };

  const handleReset = () => {
    try {
      const defaults = resetPreferencesToDefaults();
      setSavedPreferences(defaults);
      setPreferences(defaults);
      setFeedback({
        tone: 'success',
        message: 'Preferences reset to defaults and applied.',
      });
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Preferences could not be reset in this browser.',
      });
    }
  };

  const handleClearRememberedUsername = () => {
    try {
      clearRememberedUsername();
      setRememberedUsername('');
      setFeedback({
        tone: 'success',
        message: 'Saved login username cleared from this browser.',
      });
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not clear the saved login username in this browser.',
      });
    }
  };

  const apiLabel = IS_MOCK_MODE
    ? 'Mock fallback mode'
    : {
        connected: 'Connected',
        checking: 'Checking',
        unavailable: 'Unavailable',
        unknown: 'Not checked yet',
      }[apiConnectionState] || 'Not checked yet';

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="section-eyebrow">Account Management</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Settings
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-400">
            Configure notifications, workspace display, and dashboard preferences stored locally in this browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasUnsavedChanges && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300" aria-hidden="true" />
              Unsaved changes
            </span>
          )}
          <button
            type="button"
            onClick={handleReset}
            disabled={isAtDefaults && !hasUnsavedChanges}
            className="btn-secondary px-3 py-2 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset defaults
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!hasUnsavedChanges}
            className="btn-primary px-3.5 py-2 text-xs"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            Save preferences
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            feedback.tone === 'success'
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-200'
              : 'border-red-400/25 bg-red-500/10 text-red-200'
          }`}
        >
          {feedback.tone === 'success' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <LockKeyhole className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Notifications & Display */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card space-y-4 p-5 sm:p-6">
          <SectionHeading
            icon={Bell}
            title="Notification Preferences"
            description="Controls which newly generated events are recorded in the Notification Centre."
          />
          <PreferenceToggle
            checked={preferences.paymentVerification}
            onChange={(value) => setPreference('paymentVerification', value)}
            label="Payment verification notifications"
            description="Records suspicious and pending verification alerts from payment checks and dashboard refreshes."
            icon={ShieldCheck}
          />
          <PreferenceToggle
            checked={preferences.highRisk}
            onChange={(value) => setPreference('highRisk', value)}
            label="High-risk payment alerts"
            description="Records critical alerts when a payment verification is classified as HIGH RISK."
            icon={ShieldAlert}
          />
          <PreferenceToggle
            checked={preferences.supplier}
            onChange={(value) => setPreference('supplier', value)}
            label="Supplier-related notifications"
            description="Records an alert when a new supplier is added through Add Supplier."
            icon={Building2}
          />
          <PreferenceToggle
            checked={preferences.general}
            onChange={(value) => setPreference('general', value)}
            label="General notifications"
            description="Records system notices such as live API connection unavailability."
            icon={Bell}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-4 py-3 text-xs text-slate-400">
            <span>
              Currently stored: <strong className="text-slate-200">{notifications.length}</strong> total ·{' '}
              <strong className="text-brand-200">{unreadCount}</strong> unread
            </span>
            <Link
              to="/notifications"
              className="font-semibold text-brand-300 hover:text-brand-200"
            >
              Manage alerts →
            </Link>
          </div>
        </section>

        <section className="card space-y-4 p-5 sm:p-6">
          <SectionHeading
            icon={Palette}
            title="Display Preferences"
            description="Customize workspace spacing and motion while preserving the dark cybersecurity theme."
          />

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
                  <Palette className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">Theme</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Dark cybersecurity theme (only supported theme).
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-brand-500/15 px-2.5 py-1 text-[11px] font-semibold text-brand-200 ring-1 ring-inset ring-brand-400/25">
                Dark Active
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-500/10 text-brand-300 ring-1 ring-inset ring-brand-400/20">
                <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-white">Workspace density</p>
                <p className="mt-1 text-xs text-slate-400">
                  Adjusts card padding and vertical section spacing across pages.
                </p>
              </div>
            </div>
            <div
              className="mt-3 grid grid-cols-2 gap-2"
              role="radiogroup"
              aria-label="Workspace density"
            >
              {[
                { value: 'comfortable', label: 'Comfortable' },
                { value: 'compact', label: 'Compact' },
              ].map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={preferences.density === option.value}
                  onClick={() => setPreference('density', option.value)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 ${
                    preferences.density === option.value
                      ? 'border-brand-400/45 bg-brand-500/15 text-brand-200'
                      : 'border-white/[0.08] bg-white/[0.025] text-slate-400 hover:border-white/[0.18] hover:text-slate-200'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <PreferenceToggle
            checked={preferences.compactView}
            onChange={(value) => setPreference('compactView', value)}
            label="Compact table rows"
            description="Reduces horizontal and vertical padding inside data tables when saved."
            icon={LayoutList}
          />

          <PreferenceToggle
            checked={preferences.reducedMotion}
            onChange={(value) => setPreference('reducedMotion', value)}
            label="Reduced motion"
            description="Minimizes animations and transitions across the workspace for accessibility."
            icon={Sparkles}
          />
        </section>
      </div>

      {/* Dashboard Preferences */}
      <section className="card space-y-4 p-5 sm:p-6">
        <SectionHeading
          icon={LayoutDashboard}
          title="Dashboard Preferences"
          description="Applied directly to the Dashboard page after saving."
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-4">
            <p className="text-sm font-semibold text-white">
              Recent payment activity rows
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Maximum number of rows shown in the Recent Payment Activity table on the Dashboard (limited by records returned by the API).
            </p>
            <div
              className="mt-3 grid grid-cols-4 gap-2"
              role="radiogroup"
              aria-label="Recent payment activity rows"
            >
              {RECENT_LIMIT_OPTIONS.map((limit) => (
                <button
                  key={limit}
                  type="button"
                  role="radio"
                  aria-checked={Number(preferences.dashboardRecentLimit) === limit}
                  onClick={() => setPreference('dashboardRecentLimit', limit)}
                  className={`rounded-lg border px-2 py-2 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 ${
                    Number(preferences.dashboardRecentLimit) === limit
                      ? 'border-brand-400/45 bg-brand-500/15 text-brand-200'
                      : 'border-white/[0.08] bg-white/[0.025] text-slate-400 hover:border-white/[0.18] hover:text-slate-200'
                  }`}
                >
                  {limit} rows
                </button>
              ))}
            </div>
          </div>

          <PreferenceToggle
            checked={preferences.dashboardShowAlertsBreakdown}
            onChange={(value) =>
              setPreference('dashboardShowAlertsBreakdown', value)
            }
            label="Show additional risk alerts queue"
            description="Shows secondary review items beneath Priority Review on the Dashboard. Primary high-priority alerts always remain visible."
            icon={ShieldAlert}
          />
        </div>
      </section>

      {/* Security & Session Information */}
      <section className="card space-y-5 p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <SectionHeading
            icon={LockKeyhole}
            title="Security & Session Information"
            description="Live status of your current session and browser-level sign-in data."
          />
          {isAuthenticated && (
            <button
              type="button"
              onClick={logout}
              className="btn-secondary w-fit shrink-0 px-3 py-2 text-xs hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign out now
            </button>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <InfoCard
            icon={MonitorCog}
            label="Session protection"
            value={isAuthenticated ? 'Protected session active' : 'Session inactive'}
            hint={username ? `Signed in as ${username}` : 'No active username stored.'}
            accent={isAuthenticated}
          />
          <InfoCard
            icon={Clock}
            label="Session started"
            value={formatDate(sessionStartedAt)}
            hint={
              sessionMeta?.expiresAt
                ? `Token expires: ${formatDate(sessionMeta.expiresAt)}`
                : 'Stored in browser sessionStorage until sign-out or tab close.'
            }
          />
          <InfoCard
            icon={IS_MOCK_MODE ? FlaskConical : Server}
            label="Backend mode & status"
            value={apiLabel}
            hint={
              IS_MOCK_MODE
                ? 'Requests use local preview data.'
                : 'Reflects the latest completed backend API request.'
            }
          />
          <InfoCard
            icon={KeyRound}
            label="Remembered login username"
            value={rememberedUsername || 'None saved'}
            hint="Optional convenience setting from the Sign In page."
          >
            {rememberedUsername && (
              <button
                type="button"
                onClick={handleClearRememberedUsername}
                className="btn-ghost w-fit px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/10 hover:text-red-200"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear saved username
              </button>
            )}
          </InfoCard>
          <InfoCard
            icon={LockKeyhole}
            label="Automatic idle logout"
            value="Not available"
            hint="No configurable idle-timeout policy is exposed by the backend."
          />
          <InfoCard
            icon={KeyRound}
            label="Password management"
            value="Not available"
            hint="No password-change API endpoint is exposed in the current backend."
          />
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-brand-400/15 bg-brand-500/[0.06] px-4 py-3 text-xs leading-relaxed text-slate-300">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-300" aria-hidden="true" />
          <p>
            Preferences on this page are stored locally in your browser (<span className="font-mono text-brand-200">localStorage</span>) because no backend user-preferences API currently exists. No passwords or access tokens are stored in preferences.
          </p>
        </div>
      </section>
    </div>
  );
}
