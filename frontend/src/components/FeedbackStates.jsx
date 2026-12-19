import { AlertCircle, RefreshCw, ShieldCheck, Loader2 } from 'lucide-react';

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="section-eyebrow mb-1">{eyebrow}</p>}
        <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
          {title}
        </h2>
        {description && (
          <p className="mt-1 max-w-2xl text-sm text-slate-400">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex w-full flex-wrap items-center gap-2.5 sm:w-auto sm:shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

export function LoadingState({ message = 'Loading security data...' }) {
  return (
    <div
      className="card flex flex-col items-center justify-center px-6 py-16 text-center"
      role="status"
      aria-label={message}
    >
      <div className="relative flex h-12 w-12 items-center justify-center">
        <div className="absolute inset-0 rounded-full bg-brand-500/20 blur-md" aria-hidden="true" />
        <Loader2 className="relative h-7 w-7 animate-spin text-brand-300" aria-hidden="true" />
      </div>
      <p className="mt-4 text-sm font-medium text-slate-300">{message}</p>
    </div>
  );
}

export function CardSkeleton({ lines = 3, showHeader = true, className = '' }) {
  const widths = ['w-full', 'w-5/6', 'w-2/3', 'w-4/5', 'w-1/2'];
  return (
    <div
      className={`card p-5 ${className}`}
      role="status"
      aria-label="Loading content"
    >
      {showHeader && (
        <div className="mb-4 flex items-center justify-between">
          <div className="space-y-2">
            <div className="skeleton-bar h-4 w-36" />
            <div className="skeleton-bar h-3 w-52 opacity-70" />
          </div>
          <div className="skeleton-bar h-9 w-9 rounded-lg opacity-70" />
        </div>
      )}
      <div className="space-y-2.5">
        {Array.from({ length: lines }).map((_, idx) => (
          <div
            key={idx}
            className={`skeleton-bar h-3.5 ${widths[idx % widths.length]}`}
          />
        ))}
      </div>
      <span className="sr-only">Loading...</span>
    </div>
  );
}

export function TableSkeleton({ rows = 5, columns = 6, showToolbar = false }) {
  const cellWidths = ['w-28', 'w-36', 'w-24', 'w-20', 'w-16', 'w-24'];
  return (
    <div
      className="space-y-4"
      role="status"
      aria-label="Loading table data"
    >
      {showToolbar && (
        <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="skeleton-bar h-9 w-full sm:w-72" />
          <div className="flex flex-wrap gap-2">
            <div className="skeleton-bar h-7 w-16 rounded-full" />
            <div className="skeleton-bar h-7 w-20 rounded-full" />
            <div className="skeleton-bar h-7 w-24 rounded-full" />
          </div>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="border-b border-white/[0.06] bg-white/[0.02] px-5 py-3">
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
          >
            {Array.from({ length: columns }).map((_, idx) => (
              <div key={idx} className="skeleton-bar h-3 w-16" />
            ))}
          </div>
        </div>
        <div className="divide-y divide-white/[0.05]">
          {Array.from({ length: rows }).map((_, rowIdx) => (
            <div
              key={rowIdx}
              className="grid items-center gap-4 px-5 py-4"
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: columns }).map((_, colIdx) => (
                <div
                  key={colIdx}
                  className={`skeleton-bar h-3.5 max-w-full ${
                    cellWidths[(colIdx + rowIdx) % cellWidths.length]
                  } ${colIdx === columns - 1 ? 'justify-self-end rounded-full' : ''}`}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <span className="sr-only">Loading table...</span>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div
      className="space-y-6"
      role="status"
      aria-label="Loading dashboard"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div key={idx} className="card p-5">
            <div className="flex items-center justify-between">
              <div className="skeleton-bar h-3 w-20" />
              <div className="skeleton-bar h-8 w-8 rounded-lg" />
            </div>
            <div className="skeleton-bar mt-4 h-8 w-14" />
            <div className="skeleton-bar mt-2 h-2.5 w-24 opacity-70" />
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <CardSkeleton lines={4} />
        </div>
        <div className="lg:col-span-5">
          <CardSkeleton lines={4} />
        </div>
      </div>

      <TableSkeleton rows={5} columns={6} />
      <span className="sr-only">Loading dashboard metrics...</span>
    </div>
  );
}

export function EmptyState({ icon: Icon = ShieldCheck, title, description, action }) {
  return (
    <div className="card flex flex-col items-center justify-center px-6 py-14 text-center">
      <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-brand-400/20 bg-gradient-to-br from-brand-500/15 to-accent-500/15 text-brand-300 shadow-glow">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-white">{title}</h3>
      {description && (
        <p className="mt-1.5 max-w-sm text-sm text-slate-400">{description}</p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Unable to load data',
  message = 'Something went wrong while communicating with the server.',
  onRetry,
}) {
  return (
    <div
      className="card border-red-400/30 bg-red-500/[0.07] px-5 py-10 text-center sm:px-6"
      role="alert"
    >
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-red-400/30 bg-red-500/15 text-red-400">
        <AlertCircle className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-red-200">{title}</h3>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-red-200/80">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="btn-secondary mt-5 border-red-400/30 bg-red-500/10 text-red-100 hover:bg-red-500/20"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Try Again
        </button>
      )}
    </div>
  );
}
