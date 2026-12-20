import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  ShieldCheck,
  LayoutDashboard,
  Building2,
  UserPlus,
  Send,
  History,
  FileSearch,
  Menu,
  X,
  Plus,
  Server,
  FlaskConical,
  ChevronRight,
  UserRound,
  Settings as SettingsIcon,
} from 'lucide-react';
import {
  API_BASE_URL,
  getApiConnectionState,
  IS_MOCK_MODE,
  subscribeToApiConnectionState,
} from '../services/api';
import { useAuth } from '../context/AuthContext';
import NotificationBell from './NotificationBell';

const NAV_SECTIONS = [
  {
    label: 'Overview',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    ],
  },
  {
    label: 'Verification',
    items: [
      { to: '/payments/new', label: 'Payment Verification', icon: Send },
      { to: '/payments', label: 'Transaction History', icon: History, end: true },
    ],
  },
  {
    label: 'Suppliers',
    items: [
      { to: '/suppliers', label: 'Supplier Management', icon: Building2, end: true },
      { to: '/suppliers/register', label: 'Add Supplier', icon: UserPlus },
    ],
  },
  {
    label: 'Account',
    items: [
      { to: '/profile', label: 'My Profile', icon: UserRound, end: true },
      { to: '/settings', label: 'Settings', icon: SettingsIcon, end: true },
    ],
  },
];

function readLatestCachedResult() {
  try {
    const raw = sessionStorage.getItem('payeeguard_last_result');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!parsed.id && !parsed.invoiceNumber && !parsed.status) return null;
    return parsed;
  } catch {
    return null;
  }
}

function getBreadcrumbs(pathname, cachedResult) {
  if (pathname === '/') {
    return [{ label: 'Dashboard', to: null }];
  }
  if (pathname === '/suppliers') {
    return [
      { label: 'Suppliers', to: null },
      { label: 'Trusted Registry', to: null },
    ];
  }
  if (pathname === '/suppliers/register') {
    return [
      { label: 'Suppliers', to: '/suppliers' },
      { label: 'Register Supplier', to: null },
    ];
  }
  if (pathname === '/payments') {
    return [
      { label: 'Verification', to: null },
      { label: 'Payment Transactions', to: null },
    ];
  }
  if (pathname === '/payments/new') {
    return [
      { label: 'Verification', to: '/payments' },
      { label: 'Verify a Payment', to: null },
    ];
  }
  if (pathname === '/profile') {
    return [
      { label: 'Account', to: null },
      { label: 'My Profile', to: null },
    ];
  }
  if (pathname === '/settings') {
    return [
      { label: 'Account', to: null },
      { label: 'Settings', to: null },
    ];
  }
  if (pathname === '/payments/result') {
    return [
      { label: 'Transactions', to: '/payments' },
      {
        label: cachedResult?.invoiceNumber
          ? `Report · ${cachedResult.invoiceNumber}`
          : 'Verification Report',
        to: null,
      },
    ];
  }
  if (pathname.startsWith('/payments/')) {
    const segment = decodeURIComponent(pathname.slice('/payments/'.length));
    return [
      { label: 'Transactions', to: '/payments' },
      { label: segment || 'Verification Report', to: null },
    ];
  }
  return [{ label: 'Workspace', to: null }];
}

function SidebarNavItem({ to, label, subtitle, icon: Icon, end }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70 ${
          isActive
            ? 'bg-gradient-to-r from-brand-500/20 via-brand-500/10 to-accent-500/10 text-white ring-1 ring-inset ring-brand-400/25'
            : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <span
              className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-gradient-to-b from-brand-400 to-accent-400 shadow-[0_0_10px_rgba(96,165,250,0.8)]"
              aria-hidden="true"
            />
          )}
          <Icon
            className={`h-4 w-4 shrink-0 transition-colors ${
              isActive
                ? 'text-brand-300'
                : 'text-slate-500 group-hover:text-slate-200'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="truncate leading-snug">{label}</div>
            {subtitle && (
              <div className="truncate font-mono text-[10.5px] font-normal text-slate-400">
                {subtitle}
              </div>
            )}
          </div>
        </>
      )}
    </NavLink>
  );
}

export default function AppLayout({ children }) {
  const { logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [cachedResult, setCachedResult] = useState(() => readLatestCachedResult());
  const sidebarRef = useRef(null);
  const closeMenuButtonRef = useRef(null);
  const menuButtonRef = useRef(null);
  const apiConnectionState = useSyncExternalStore(
    subscribeToApiConnectionState,
    getApiConnectionState,
    getApiConnectionState
  );
  const location = useLocation();

  const isPaymentVerificationPage = location.pathname === '/payments/new';
  const breadcrumbs = getBreadcrumbs(location.pathname, cachedResult);

  useEffect(() => {
    setCachedResult(readLatestCachedResult());
    setSidebarOpen(false);
    if (sidebarOpen) menuButtonRef.current?.focus();
  }, [location.pathname, location.key]);

  useEffect(() => {
    if (sidebarOpen) closeMenuButtonRef.current?.focus();
  }, [sidebarOpen]);

  useEffect(() => {
    if (!sidebarOpen) return;

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSidebarOpen(false);
        menuButtonRef.current?.focus();
        return;
      }

      if (event.key === 'Tab') {
        const sidebar = sidebarRef.current;
        const focusable = sidebar?.querySelectorAll(
          'a[href], button:not([disabled])'
        );
        if (!focusable?.length) {
          event.preventDefault();
          return;
        }

        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!sidebar.contains(document.activeElement)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const closeMobileSidebar = () => {
    setSidebarOpen(false);
    menuButtonRef.current?.focus();
  };
  const openMobileSidebar = () => {
    setSidebarOpen(true);
  };

  const apiConnection = {
    unknown: {
      label: 'API Not Checked',
      compactLabel: 'Not checked',
      detail: 'No backend request has completed yet.',
      classes: 'bg-slate-500/15 text-slate-300 ring-slate-400/25',
      dotClass: 'bg-slate-400',
    },
    checking: {
      label: 'Checking API',
      compactLabel: 'Checking',
      detail: 'A request to the backend is in progress.',
      classes: 'bg-brand-500/15 text-brand-200 ring-brand-400/25',
      dotClass: 'bg-brand-300',
    },
    connected: {
      label: 'API Connected',
      compactLabel: 'Connected',
      detail: 'The backend endpoint responded to a request.',
      classes: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30',
      dotClass: 'bg-emerald-400',
    },
    unavailable: {
      label: 'API Unavailable',
      compactLabel: 'Unavailable',
      detail: 'The latest backend request could not reach the endpoint.',
      classes: 'bg-red-500/15 text-red-300 ring-red-400/30',
      dotClass: 'bg-red-400',
    },
  }[apiConnectionState];
  const apiTooltip = IS_MOCK_MODE
    ? API_BASE_URL
      ? `Mock fallback is enabled. Requests use local preview data instead of ${API_BASE_URL}.`
      : 'Running on temporary static mock fallback. Configure VITE_API_URL to connect to the Python backend.'
    : `${apiConnection.detail} Configured endpoint: ${API_BASE_URL}`;

  const latestReportPath = cachedResult?.id
    ? `/payments/${encodeURIComponent(cachedResult.id)}`
    : '/payments/result';

  return (
    <div className="cyber-canvas min-h-screen text-slate-100 lg:flex">
      {/* Mobile backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm transition-opacity lg:hidden"
          onClick={closeMobileSidebar}
          aria-hidden="true"
        />
      )}

      {/* Obsidian Cyber Sidebar */}
      <aside
        ref={sidebarRef}
        className={`fixed inset-y-0 left-0 z-40 flex w-[264px] shrink-0 flex-col border-r border-white/[0.08] bg-cyber-950/95 shadow-panel backdrop-blur-xl transition-[transform,visibility] duration-200 ease-out lg:sticky lg:top-0 lg:bottom-auto lg:h-screen lg:visible lg:translate-x-0 ${
          sidebarOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'
        }`}
        aria-label="Sidebar"
        role={sidebarOpen ? 'dialog' : undefined}
        aria-modal={sidebarOpen ? 'true' : undefined}
      >
        {/* Brand Block */}
        <div className="border-b border-white/[0.07] px-5 py-5">
          <div className="flex items-start justify-between gap-2">
            <Link
              to="/"
              className="group flex items-center gap-3 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/70"
            >
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-accent-600 text-white shadow-glow ring-1 ring-inset ring-white/20">
                <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[15.5px] font-bold tracking-tight text-white">
                  PayeeGuard{' '}
                  <span className="bg-gradient-to-r from-brand-300 to-accent-300 bg-clip-text text-transparent">
                    AI
                  </span>
                </div>
                <div className="text-[10.5px] font-medium uppercase tracking-[0.12em] text-brand-300/70">
                  Security Suite
                </div>
              </div>
            </Link>
            {sidebarOpen && (
              <button
                type="button"
                ref={closeMenuButtonRef}
                className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-brand-300/70 lg:hidden"
                onClick={closeMobileSidebar}
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
            Trust Every Supplier. Verify Every Payment.
          </p>
        </div>

        {/* Navigation Sections */}
        <nav
          id="primary-navigation"
          className="flex-1 space-y-6 overflow-y-auto px-3.5 py-5"
          aria-label="Primary navigation"
        >
          {NAV_SECTIONS.map((section) => (
            <div key={section.label}>
              <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                {section.label}
              </div>
              <div className="space-y-1">
                {section.items.map((item) => (
                  <SidebarNavItem
                    key={item.to}
                    to={item.to}
                    label={item.label}
                    icon={item.icon}
                    end={item.end}
                  />
                ))}
              </div>
            </div>
          ))}

          {cachedResult && (
            <div>
              <div className="glow-divider mb-5" />
              <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
                Investigation
              </div>
              <SidebarNavItem
                to={latestReportPath}
                label="Latest Verification Report"
                subtitle={cachedResult.invoiceNumber || cachedResult.id}
                icon={FileSearch}
              />
            </div>
          )}
        </nav>

        {/* Compact Environment Status Footer */}
        <div className="border-t border-white/[0.07] p-4">
          <div
            className="flex items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 py-2.5 backdrop-blur-sm"
            title={apiTooltip}
          >
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                IS_MOCK_MODE
                  ? 'bg-yellow-500/15 text-yellow-300 ring-1 ring-inset ring-yellow-400/25'
                  : `${apiConnection.classes} ring-1 ring-inset`
              }`}
            >
              {IS_MOCK_MODE ? (
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Server className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-white">
                {IS_MOCK_MODE ? 'Mock Fallback Mode' : apiConnection.label}
              </div>
              <div className="truncate text-[10.5px] text-slate-400">
                {IS_MOCK_MODE ? 'Local preview data' : apiConnection.detail}
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="rounded-lg px-2 py-1 text-[10.5px] font-semibold text-slate-400 hover:bg-white/[0.08] hover:text-white"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Frosted Glass Top Header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-white/[0.07] bg-cyber-950/75 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              ref={menuButtonRef}
              className="-ml-1 rounded-lg p-2 text-slate-300 hover:bg-white/[0.08] hover:text-white lg:hidden"
              onClick={openMobileSidebar}
              aria-label="Open navigation menu"
              aria-expanded={sidebarOpen}
              aria-controls="primary-navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              <Link
                to="/"
                className="hidden shrink-0 font-medium text-slate-400 transition-colors hover:text-white sm:inline"
              >
                PayeeGuard AI
              </Link>
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <div
                    key={`${crumb.label}-${idx}`}
                    className={`${
                      isLast ? 'flex' : 'hidden sm:flex'
                    } min-w-0 items-center gap-1.5`}
                  >
                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 text-slate-600 ${
                        'hidden sm:inline'
                      }`}
                      aria-hidden="true"
                    />
                    {crumb.to && !isLast ? (
                      <Link
                        to={crumb.to}
                        className="truncate text-slate-400 transition-colors hover:text-white"
                      >
                        {crumb.label}
                      </Link>
                    ) : (
                      <span
                        className={`truncate ${
                          isLast ? 'font-semibold text-white' : 'text-slate-400'
                        }`}
                        aria-current={isLast ? 'page' : undefined}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <NotificationBell />
            <span
              title={apiTooltip}
              className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ring-1 ring-inset backdrop-blur-sm lg:inline-flex ${
                IS_MOCK_MODE
                  ? 'bg-yellow-500/15 text-yellow-200 ring-yellow-400/30'
                  : apiConnection.classes
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  IS_MOCK_MODE
                    ? 'bg-yellow-400 shadow-[0_0_6px_rgba(250,204,21,0.8)]'
                    : apiConnection.dotClass
                }`}
                aria-hidden="true"
              />
              <span>
                {IS_MOCK_MODE ? 'Mock Mode' : apiConnection.label}
              </span>
            </span>

            {!isPaymentVerificationPage && (
              <Link
                to="/payments/new"
                aria-label="Verify Payment"
                className="btn-primary px-3 py-1.5 text-xs sm:text-[13px]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Verify Payment</span>
                <span className="sm:hidden">Verify</span>
              </Link>
            )}
          </div>
        </header>

        {/* Main Content Container */}
        <main className="w-full flex-1 animate-fade-in-up px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
