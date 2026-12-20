import {
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  Clock,
  CircleHelp,
} from 'lucide-react';
import { getRiskTheme, normalizeRiskStatus, RISK_STATUS } from '../utils/risk';

const STATUS_ICONS = {
  [RISK_STATUS.SAFE]: CheckCircle2,
  [RISK_STATUS.SUSPICIOUS]: AlertTriangle,
  [RISK_STATUS.HIGH_RISK]: ShieldAlert,
  [RISK_STATUS.PENDING_VERIFICATION]: Clock,
  [RISK_STATUS.UNKNOWN]: CircleHelp,
};

export default function StatusBadge({
  status,
  size = 'sm',
  showIcon = true,
  showCode = false,
}) {
  const normalized = normalizeRiskStatus(status);
  const theme = getRiskTheme(normalized);
  const Icon = STATUS_ICONS[normalized];

  const sizeClasses =
    size === 'md'
      ? 'px-3 py-1 text-xs font-semibold gap-1.5'
      : 'px-2.5 py-0.5 text-[11px] font-semibold gap-1.5';

  return (
    <span
      title={`Verification status: ${theme.code}`}
      aria-label={`Verification status: ${theme.label} (${theme.code})`}
      className={`inline-flex items-center whitespace-nowrap rounded-full leading-tight shadow-subtle transition-colors ${theme.badgeClass} ${sizeClasses}`}
    >
      {showIcon && (
        <Icon
          className={size === 'md' ? 'h-3.5 w-3.5 shrink-0' : 'h-3 w-3 shrink-0'}
          aria-hidden="true"
        />
      )}
      <span>{theme.label}</span>
      {showCode && (
        <code
          className={`ml-0.5 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-tight ${theme.codeClass}`}
        >
          {theme.code}
        </code>
      )}
    </span>
  );
}
