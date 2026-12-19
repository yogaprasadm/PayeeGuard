import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCheck,
  CircleAlert,
  Info,
  ShieldAlert,
  Trash2,
  Building2,
  ExternalLink,
  X,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationsContext';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'critical', label: 'Critical' },
  { key: 'warning', label: 'Warning' },
  { key: 'information', label: 'Information' },
];

const severityStyles = {
  critical: {
    card: 'border-red-400/30 bg-cyber-900',
    icon: 'bg-red-500/15 text-red-300 ring-red-400/25',
    label: 'text-red-200 bg-red-500/15 ring-red-400/25',
  },
  warning: {
    card: 'border-amber-400/30 bg-cyber-900',
    icon: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
    label: 'text-amber-200 bg-amber-500/15 ring-amber-400/25',
  },
  information: {
    card: 'border-brand-400/30 bg-cyber-900',
    icon: 'bg-brand-500/15 text-brand-300 ring-brand-400/25',
    label: 'text-brand-200 bg-brand-500/15 ring-brand-400/25',
  },
};

function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Timestamp unavailable';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export default function NotificationCentre() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const [pendingClear, setPendingClear] = useState(null);
  const confirmRef = useRef(null);
  const clearTriggerRef = useRef(null);
  const clearDialogRef = useRef(null);
  const {
    notifications,
    unreadCount,
    loading,
    storageError,
    markAsRead,
    markAllAsRead,
    removeNotification,
  } = useNotifications();

  const filtered = useMemo(() => {
    if (filter === 'all') return notifications;
    if (filter === 'unread') return notifications.filter((item) => !item.read);
    return notifications.filter((item) => item.severity === filter);
  }, [notifications, filter]);

  const criticalCount = notifications.filter(
    (item) => item.severity === 'critical'
  ).length;

  useEffect(() => {
    if (pendingClear) confirmRef.current?.focus();
  }, [pendingClear]);

  useEffect(() => {
    if (!pendingClear) return;
    const handleDialogKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeClearDialog();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = Array.from(
        clearDialogRef.current?.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) || []
      );
      if (!focusable.length) {
        event.preventDefault();
        clearDialogRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!clearDialogRef.current?.contains(document.activeElement)) {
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
    document.addEventListener('keydown', handleDialogKeyDown);
    return () => document.removeEventListener('keydown', handleDialogKeyDown);
  }, [pendingClear]);

  const closeClearDialog = () => {
    setPendingClear(null);
    requestAnimationFrame(() => {
      if (clearTriggerRef.current?.isConnected) {
        clearTriggerRef.current.focus();
      } else {
        document.querySelector('h1')?.focus();
      }
    });
  };

  const confirmClear = () => {
    if (!pendingClear) return;
    removeNotification(pendingClear.id);
    setPendingClear(null);
  };

  return (
    <div className="space-y-6">
      <span className="sr-only" role="status" aria-live="polite">
        {notifications.length} notifications, {unreadCount} unread
      </span>
      <section className="relative overflow-hidden rounded-2xl border border-brand-300/15 bg-gradient-to-br from-cyber-850 via-navy-900 to-cyber-950 p-5 shadow-panel sm:p-6">
        <div className="relative">
          <p className="section-eyebrow">Security Monitoring</p>
          <h1 tabIndex={-1} className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
            Security Notifications
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">
            Locally registered events and system connection notices derived from available application data.
          </p>
        </div>
      </section>

      {storageError && (
        <div role="alert" className="rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {storageError}
        </div>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-label="Notification summary">
        {[
          ['Total notifications', notifications.length, 'Registered locally'],
          ['Unread', unreadCount, 'Awaiting review'],
          ['Critical', criticalCount, 'Requires immediate attention'],
        ].map(([label, value, hint]) => (
          <div key={label} className="card p-5">
            <p className="text-xs font-semibold text-slate-400">{label}</p>
            <p className="mt-2 text-3xl font-bold text-white tabular-nums">{value}</p>
            <p className="mt-1 text-[11px] text-slate-500">{hint}</p>
          </div>
        ))}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-white/[0.07] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2" aria-label="Notification filters">
            {FILTERS.map((option) => (
              <button
                type="button"
                key={option.key}
                onClick={() => setFilter(option.key)}
                aria-pressed={filter === option.key}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 ${
                  filter === option.key
                    ? 'bg-brand-500/20 text-brand-100 ring-1 ring-inset ring-brand-400/30'
                    : 'text-slate-400 hover:bg-white/[0.06] hover:text-white'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={markAllAsRead}
            disabled={unreadCount === 0}
            className="btn-secondary px-3 py-2 text-xs disabled:opacity-50"
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            Mark all as read
          </button>
        </div>

        {loading ? (
          <div className="flex min-h-64 items-center justify-center text-sm text-slate-400">
            Loading notifications...
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center px-5 py-10 text-center">
            <Bell className="h-7 w-7 text-slate-500" aria-hidden="true" />
            <p className="mt-3 text-sm font-semibold text-white">
              No notifications found
            </p>
            <p className="mt-1 text-xs text-slate-400">
              This view has no events matching the selected filter.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filtered.map((notification) => {
              const style = severityStyles[notification.severity] || severityStyles.information;
              const Icon =
                notification.severity === 'critical'
                  ? CircleAlert
                  : notification.severity === 'warning'
                    ? ShieldAlert
                    : Info;
              return (
                <article
                  key={notification.id}
                  className={`m-3 rounded-xl border p-5 transition-colors ${style.card} ${
                    notification.read ? 'border-white/[0.10]' : 'ring-1 ring-inset ring-brand-400/15'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset ${style.icon}`}>
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-white">
                          {notification.title}
                        </h2>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset ${style.label}`}>
                          {notification.severity}
                        </span>
                        {!notification.read && (
                          <span className="rounded-full bg-brand-400/15 px-2 py-0.5 text-[10px] font-semibold text-brand-200 ring-1 ring-inset ring-brand-400/20">
                            Unread
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-slate-200">
                        {notification.description}
                      </p>
                      <p className="mt-2 text-[11px] text-slate-400">
                        {notification.source === 'mock' ? 'Mock preview · ' : 'Live/local event · '}
                        {formatTimestamp(notification.timestamp)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
                    {notification.destination && (
                      <button
                        type="button"
                        onClick={() => {
                          markAsRead(notification.id);
                          navigate(notification.destination);
                        }}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        Open payment report
                      </button>
                    )}
                    {notification.supplierId && (
                      <Link
                        to={notification.supplierDestination || '/suppliers'}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Open supplier record
                      </Link>
                    )}
                    {!notification.read && (
                      <button
                        type="button"
                        onClick={() => markAsRead(notification.id)}
                        className="btn-ghost px-3 py-1.5 text-xs"
                      >
                        <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Mark as read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(event) => {
                        clearTriggerRef.current = event.currentTarget;
                        setPendingClear(notification);
                      }}
                      className="btn-ghost ml-auto px-3 py-1.5 text-xs text-red-300 hover:text-red-200"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Clear
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
      {pendingClear && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="presentation"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeClearDialog();
          }}
        >
          <div
            ref={clearDialogRef}
            tabIndex={-1}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="clear-notification-title"
            aria-describedby="clear-notification-description"
            className="w-full max-w-md rounded-2xl border border-white/[0.14] bg-cyber-900 p-5 shadow-panel"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="clear-notification-title" className="text-base font-semibold text-white">
                  Clear notification?
                </h2>
                <p id="clear-notification-description" className="mt-2 text-sm leading-relaxed text-slate-300">
                  “{pendingClear.title}” will be removed from this browser. This cannot be undone.
                </p>
              </div>
              <button
                type="button"
                onClick={closeClearDialog}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-white"
                aria-label="Close clear notification dialog"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={closeClearDialog} className="btn-secondary px-3 py-2 text-xs">
                Cancel
              </button>
              <button
                ref={confirmRef}
                type="button"
                onClick={confirmClear}
                className="btn-primary px-3 py-2 text-xs"
              >
                Clear notification
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
