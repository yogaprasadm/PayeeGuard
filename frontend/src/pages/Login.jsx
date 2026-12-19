import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  LockKeyhole,
  LogIn,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const REMEMBERED_USERNAME_KEY = 'payeeguard_remembered_username';

export default function Login() {
  const { isAuthenticated, login, authError, setAuthError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({
    username:
      (() => {
        try {
          return localStorage.getItem(REMEMBERED_USERNAME_KEY) || '';
        } catch {
          return '';
        }
      })(),
    password: '',
  });
  const [rememberUsername, setRememberUsername] = useState(
    (() => {
      try {
        return Boolean(localStorage.getItem(REMEMBERED_USERNAME_KEY));
      } catch {
        return false;
      }
    })()
  );
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    return () => setAuthError('');
  }, [setAuthError]);

  if (isAuthenticated) return <Navigate to="/" replace />;

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setAuthError('');
    try {
      await login(form);
      try {
        if (rememberUsername) {
          localStorage.setItem(REMEMBERED_USERNAME_KEY, form.username);
        } else {
          localStorage.removeItem(REMEMBERED_USERNAME_KEY);
        }
      } catch {
        // Username preference is optional.
      }
      navigate(location.state?.from?.pathname || '/', { replace: true });
    } catch (err) {
      setError(err.message || 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const features = [
    {
      icon: Building2,
      title: 'Supplier Identity Protection',
      detail: 'Trusted supplier records',
    },
    {
      icon: Fingerprint,
      title: 'Intelligent Payment Verification',
      detail: 'Bank detail comparison',
    },
    {
      icon: Activity,
      title: 'Security Risk Monitoring',
      detail: 'Actionable risk signals',
    },
  ];

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#071426] text-white">
      <div
        className="pointer-events-none absolute inset-0 opacity-70"
        aria-hidden="true"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 18%, rgba(59,130,246,.18), transparent 28%), radial-gradient(circle at 88% 82%, rgba(56,189,248,.12), transparent 32%), linear-gradient(rgba(148,163,184,.025) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,.025) 1px, transparent 1px)',
          backgroundSize: 'auto, auto, 42px 42px, 42px 42px',
        }}
      />
      <div className="pointer-events-none absolute left-[8%] top-[18%] h-64 w-64 animate-pulse rounded-full bg-brand-500/10 blur-3xl" aria-hidden="true" />
      <div className="pointer-events-none absolute bottom-[8%] right-[10%] h-72 w-72 animate-pulse rounded-full bg-cyan-400/10 blur-3xl [animation-delay:1.2s]" aria-hidden="true" />

      <div className="relative mx-auto grid min-h-screen max-w-[1180px] grid-cols-1 items-center gap-10 px-5 py-8 sm:px-8 lg:grid-cols-[1.08fr_.92fr] lg:gap-16 lg:px-10">
        <section className="order-2 animate-fade-in-up lg:order-1" aria-labelledby="login-brand-title">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-brand-300/30 bg-gradient-to-br from-brand-500 to-brand-700 shadow-[0_0_30px_rgba(59,130,246,.35)]">
              <ShieldCheck className="h-7 w-7" aria-hidden="true" />
            </div>
            <div>
              <div className="text-xl font-bold tracking-tight">
                PayeeGuard <span className="text-[#38BDF8]">AI</span>
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-200/70">
                Security Suite
              </div>
            </div>
          </div>

          <h1 id="login-brand-title" className="mt-10 max-w-xl text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
            Trust Every Supplier.
            <span className="block bg-gradient-to-r from-brand-300 to-cyan-300 bg-clip-text text-transparent">
              Verify Every Payment.
            </span>
          </h1>
          <p className="mt-5 max-w-xl text-sm leading-7 text-slate-300 sm:text-base">
            Protect your organization from suspicious supplier requests, altered bank details and
            payment fraud with a focused payment-security workspace.
          </p>

          <div className="mt-7 max-w-xl overflow-hidden rounded-2xl border border-brand-300/15 bg-cyber-950/35 p-3 shadow-[0_16px_50px_rgba(2,8,23,.28)] backdrop-blur-sm sm:p-4">
            <svg
              viewBox="0 0 560 170"
              className="h-32 w-full sm:h-36"
              role="img"
              aria-label="Networked payment security monitoring illustration"
            >
              <defs>
                <linearGradient id="pg-login-line" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#60A5FA" stopOpacity=".75" />
                  <stop offset="1" stopColor="#38BDF8" stopOpacity=".2" />
                </linearGradient>
                <radialGradient id="pg-login-node">
                  <stop offset="0" stopColor="#93C5FD" />
                  <stop offset="1" stopColor="#2563EB" stopOpacity=".35" />
                </radialGradient>
              </defs>
              <g fill="none" stroke="url(#pg-login-line)" strokeWidth="1">
                <path d="M48 118L132 70L216 112L300 54L392 92L504 38" />
                <path d="M132 70L168 24M216 112L248 158M300 54L332 18M392 92L438 148M48 118L18 76" />
              </g>
              {[
                [48, 118],
                [132, 70],
                [216, 112],
                [300, 54],
                [392, 92],
                [504, 38],
                [168, 24],
                [248, 158],
                [332, 18],
                [438, 148],
                [18, 76],
              ].map(([cx, cy]) => (
                <g key={`${cx}-${cy}`}>
                  <circle cx={cx} cy={cy} r="8" fill="url(#pg-login-node)" opacity=".45" />
                  <circle cx={cx} cy={cy} r="3" fill="#93C5FD" />
                </g>
              ))}
              <g transform="translate(254 49)">
                <rect width="92" height="72" rx="14" fill="#0F1C36" stroke="#60A5FA" strokeOpacity=".45" />
                <path d="M46 12l21 8v15c0 14-8 25-21 31-13-6-21-17-21-31V20l21-8z" fill="#2563EB" fillOpacity=".28" stroke="#93C5FD" />
                <path d="M46 23l12 5v9c0 8-5 14-12 18-7-4-12-10-12-18v-9l12-5z" fill="#38BDF8" fillOpacity=".45" />
              </g>
            </svg>
          </div>

          <div className="mt-8 grid max-w-xl grid-cols-1 gap-2.5 sm:grid-cols-3">
            {features.map(({ icon: Icon, title, detail }) => (
              <div
                key={title}
                className="rounded-xl border border-white/[0.09] bg-white/[0.035] p-3 backdrop-blur-sm"
              >
                <Icon className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                <p className="mt-2 text-xs font-semibold leading-4 text-white">{title}</p>
                <p className="mt-1 text-[10.5px] leading-4 text-slate-400">{detail}</p>
              </div>
            ))}
          </div>

          <div className="mt-9 hidden max-w-xl items-center gap-3 text-xs text-slate-500 lg:flex">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-white/10" />
            <span>Enterprise payment security</span>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-white/10" />
          </div>
        </section>

        <section className="order-1 animate-fade-in-up lg:order-2" aria-labelledby="login-heading">
          <div className="mx-auto w-full max-w-[430px] rounded-3xl border border-white/[0.13] bg-[#10233D]/90 p-5 shadow-[0_24px_80px_rgba(2,8,23,.65),0_0_60px_rgba(59,130,246,.12)] backdrop-blur-xl sm:p-8">
            <div className="mb-7">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#38BDF8]">
                Secure workspace
              </p>
              <h2 id="login-heading" className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Welcome Back
              </h2>
              <p className="mt-2 text-sm text-slate-400">Sign in to your secure workspace.</p>
            </div>

            {(error || authError) && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-400/30 bg-red-500/10 px-4 py-3 text-sm leading-relaxed text-red-200"
              >
                {error || authError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label htmlFor="username" className="mb-2 block text-sm font-semibold text-slate-200">
                  Username
                </label>
                <div className="relative">
                  <UserRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="username"
                    name="username"
                    type="text"
                    autoComplete="username"
                    required
                    value={form.username}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, username: event.target.value }))
                    }
                    placeholder="Enter your username"
                    className="input-field h-12 pl-10 placeholder:text-slate-500"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-semibold text-slate-200">
                  Password
                </label>
                <div className="relative">
                  <LockKeyhole className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={form.password}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, password: event.target.value }))
                    }
                    placeholder="Enter your password"
                    className="input-field h-12 pl-10 pr-11 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <label className="flex w-fit items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={rememberUsername}
                  onChange={(event) => setRememberUsername(event.target.checked)}
                  className="h-4 w-4 rounded border-white/20 bg-cyber-900 text-brand-500 focus:ring-brand-400"
                />
                Remember username
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 via-brand-500 to-[#38BDF8] px-5 text-sm font-bold text-white shadow-[0_12px_30px_rgba(59,130,246,.28)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#10233D] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                )}
                {submitting ? 'Signing in...' : 'Sign In'}
                {!submitting && (
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                )}
              </button>
            </form>

            <div className="mt-7 flex items-center justify-center gap-2 border-t border-white/[0.08] pt-5 text-[11px] text-slate-500">
              <ShieldCheck className="h-3.5 w-3.5 text-brand-300" aria-hidden="true" />
              Protected by PayeeGuard Security.
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
