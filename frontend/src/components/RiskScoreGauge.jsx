import { useEffect, useState } from 'react';
import { getRiskTheme, RISK_SCALE_BANDS } from '../utils/risk';

export default function RiskScoreGauge({ score = null, status }) {
  const numericScore = Number(score);
  const hasScore =
    score !== null && score !== undefined && score !== '' && Number.isFinite(numericScore);
  const clamped = hasScore ? Math.min(Math.max(numericScore, 0), 100) : 0;
  const theme = getRiskTheme(status);

  // Smooth mount animation toward the exact backend-provided score
  const [animatedScore, setAnimatedScore] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setAnimatedScore(hasScore ? clamped : 0);
    });
    return () => cancelAnimationFrame(id);
  }, [clamped, hasScore]);

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (animatedScore / 100) * circumference;

  return (
    <div className="flex w-full flex-col items-center">
      {/* Animated Circular Risk Score Visualization */}
      <div
        className="relative h-44 w-44"
        role="img"
        aria-label={
          hasScore
            ? `Risk score ${clamped} out of 100, status ${theme.label}`
            : 'Risk score unavailable'
        }
      >
        {/* Ambient radial glow behind gauge */}
        {hasScore && (
          <div
            className="pointer-events-none absolute inset-4 rounded-full blur-2xl"
            style={{ background: theme.glowColor }}
            aria-hidden="true"
          />
        )}

        <svg className="relative h-full w-full -rotate-90" viewBox="0 0 140 140" aria-hidden="true">
          <defs>
            <filter id="gauge-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="11"
          />
          {hasScore && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke={theme.strokeColor}
              strokeWidth="11"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              filter="url(#gauge-glow)"
              style={{
                transition: 'stroke-dashoffset 800ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            />
          )}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-4xl font-extrabold tracking-tight text-white tabular-nums print:text-navy-950">
            {hasScore ? clamped : '—'}
          </span>
          <span className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-slate-400">
            Out of 100
          </span>
        </div>
      </div>

      {/* Horizontal Severity Reference Scale */}
      <div className="mt-5 w-full max-w-[290px]">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
          <span>Severity Reference Scale</span>
          {hasScore && (
            <span className={`font-semibold tabular-nums ${theme.textClass}`}>
              Score: {clamped}
            </span>
          )}
        </div>

        <div className="relative pt-2.5">
          {/* Segmented proportional track: 0-30, 31-60, 61-80, 81-100 */}
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06] ring-1 ring-inset ring-white/[0.08]">
            {RISK_SCALE_BANDS.map((band) => (
              <div
                key={band.key}
                className={band.segmentClass}
                style={{ width: `${band.widthPct}%` }}
                title={`${band.range}: ${band.label}`}
              />
            ))}
          </div>

          {/* Animated marker pin for backend-provided score */}
          {hasScore && (
            <div
              className="pointer-events-none absolute top-0 -translate-x-1/2"
              style={{
                left: `${animatedScore}%`,
                transition: 'left 800ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              aria-hidden="true"
            >
              <div className="mx-auto h-0 w-0 border-x-[4px] border-t-[5px] border-x-transparent border-t-white" />
              <div className="mx-auto h-4 w-[2px] rounded-full bg-white shadow-[0_0_8px_rgba(255,255,255,0.8)]" />
            </div>
          )}
        </div>

        {/* Scale Legend */}
        <div className="mt-3 grid grid-cols-2 gap-1 text-center sm:grid-cols-4">
          {RISK_SCALE_BANDS.map((band) => {
            const isCurrentBand =
              hasScore && clamped >= band.min && clamped <= band.max;
            return (
              <div
                key={band.key}
                className={`rounded-md px-1 py-1 leading-tight transition-colors ${
                  isCurrentBand
                    ? 'bg-white/[0.08] ring-1 ring-inset ring-white/[0.14]'
                    : ''
                }`}
              >
                <div
                  className={`text-[10.5px] font-semibold tabular-nums ${
                    isCurrentBand ? band.textClass : 'text-slate-400'
                  }`}
                >
                  {band.range}
                </div>
                <div
                  className={`text-[10.5px] ${
                    isCurrentBand ? 'font-semibold text-white' : 'text-slate-500'
                  }`}
                >
                  {band.label}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
