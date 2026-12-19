export default function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  accent = 'blue',
  onClick,
}) {
  const accentStyles = {
    navy: 'bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25',
    blue: 'bg-brand-500/15 text-brand-300 ring-1 ring-inset ring-brand-400/25',
    purple: 'bg-accent-500/15 text-accent-300 ring-1 ring-inset ring-accent-400/25',
    green: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/25',
    orange: 'bg-orange-500/15 text-orange-300 ring-1 ring-inset ring-orange-400/25',
    red: 'bg-red-500/15 text-red-300 ring-1 ring-inset ring-red-400/25',
    yellow: 'bg-yellow-500/15 text-yellow-200 ring-1 ring-inset ring-yellow-400/25',
  };

  const Container = onClick ? 'button' : 'div';

  return (
    <Container
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`card flex w-full min-w-0 items-start justify-between gap-3 p-4 text-left sm:p-5 ${
        onClick ? 'card-hover cursor-pointer' : ''
      }`}
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold text-slate-300">{title}</p>
        <p className="mt-2 break-words text-2xl font-bold leading-none tracking-tight text-white tabular-nums sm:text-3xl">
          {value}
        </p>
        {subtitle && (
          <p className="mt-2 text-xs leading-relaxed text-slate-400">{subtitle}</p>
        )}
      </div>
      {Icon && (
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${accentStyles[accent] || accentStyles.blue}`}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
    </Container>
  );
}
