import { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, ChevronRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useNotifications } from '../context/NotificationsContext';

function formatTimestamp(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Timestamp unavailable';
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

const severityDot = {
  critical: 'bg-red-400',
  warning: 'bg-amber-400',
  information: 'bg-brand-400',
};

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const buttonRef = useRef(null);
  const dialogRef = useRef(null);
  const navigate = useNavigate();
  const { notifications, unreadCount, markAsRead } = useNotifications();

  useEffect(() => {
    if (open) dialogRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [open]);

  const openNotification = (notification) => {
    markAsRead(notification.id);
    setOpen(false);
    if (notification.destination) navigate(notification.destination);
  };

  return (
    <div ref={wrapperRef} className="relative">
      <span className="sr-only" role="status" aria-live="polite">
        {unreadCount} unread notifications
      </span>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300/70"
        aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        {unreadCount ? (
          <BellRing className="h-5 w-5 text-brand-200" aria-hidden="true" />
        ) : (
          <Bell className="h-5 w-5" aria-hidden="true" />
        )}
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-cyber-950">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          ref={dialogRef}
          tabIndex={-1}
          className="fixed left-3 right-3 top-16 z-[60] max-h-[calc(100vh-5rem)] overflow-hidden rounded-2xl border border-white/[0.16] bg-cyber-900 shadow-[0_24px_70px_rgba(0,0,0,0.65)] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px]"
        >
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Notifications</h2>
              <p className="text-[11px] text-slate-400">
                {unreadCount} unread
              </p>
            </div>
          </div>
          <div className="max-h-[min(420px,calc(100vh-12rem))] overflow-y-auto p-2">
            {notifications.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <Bell className="mx-auto h-6 w-6 text-slate-500" aria-hidden="true" />
                <p className="mt-2 text-sm font-medium text-slate-200">
                  No notifications
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Payment and system events will appear here when available.
                </p>
              </div>
            ) : (
              notifications.slice(0, 8).map((notification) => (
                <button
                  type="button"
                  key={notification.id}
                  onClick={() => openNotification(notification)}
                  className={`mb-2 flex w-full gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors last:mb-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 ${
                    notification.read
                      ? 'border-white/[0.07] bg-cyber-950'
                      : 'border-brand-400/25 bg-cyber-800'
                  } hover:border-white/[0.18] hover:bg-cyber-800`}
                >
                  <span
                    className={`mt-1 h-2 w-2 shrink-0 rounded-full ${severityDot[notification.severity] || severityDot.information}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 break-words text-[13px] font-semibold leading-snug text-white">
                        {notification.title}
                      </span>
                      {!notification.read && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-300" aria-hidden="true" />
                      )}
                    </span>
                    <span className="mt-1.5 block break-words text-xs leading-relaxed text-slate-300">
                      {notification.description}
                    </span>
                    <span className="mt-1.5 block text-[11px] text-slate-400">
                      {notification.source === 'mock' ? 'Mock preview · ' : ''}
                      {formatTimestamp(notification.timestamp)}
                    </span>
                  </span>
                  {notification.destination && (
                    <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  )}
                </button>
              ))
            )}
          </div>
          <Link
            to="/notifications"
            onClick={() => setOpen(false)}
            className="flex items-center justify-center gap-1 border-t border-white/[0.08] px-4 py-3 text-xs font-semibold text-brand-200 hover:bg-white/[0.05] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300"
          >
            View All Notifications
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}
