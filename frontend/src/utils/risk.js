export const RISK_STATUS = {
  SAFE: 'SAFE',
  SUSPICIOUS: 'SUSPICIOUS',
  HIGH_RISK: 'HIGH_RISK',
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  UNKNOWN: 'UNKNOWN',
};

/**
 * Static reference bands for plotting the backend-provided risk score
 * on a horizontal severity scale (purely visual, no scoring logic).
 */
export const RISK_SCALE_BANDS = [
  {
    key: 'LOW',
    min: 0,
    max: 30,
    range: '0–30',
    label: 'Low',
    widthPct: 30,
    segmentClass: 'bg-emerald-500',
    textClass: 'text-emerald-300',
  },
  {
    key: 'REVIEW',
    min: 31,
    max: 60,
    range: '31–60',
    label: 'Review',
    widthPct: 30,
    segmentClass: 'bg-yellow-400',
    textClass: 'text-yellow-300',
  },
  {
    key: 'SUSPICIOUS',
    min: 61,
    max: 80,
    range: '61–80',
    label: 'Suspicious',
    widthPct: 20,
    segmentClass: 'bg-orange-500',
    textClass: 'text-orange-300',
  },
  {
    key: 'HIGH_RISK',
    min: 81,
    max: 100,
    range: '81–100',
    label: 'High Risk',
    widthPct: 20,
    segmentClass: 'bg-red-500',
    textClass: 'text-red-300',
  },
];

/**
 * Normalize backend status strings (e.g., "HIGH RISK", "high_risk", "PENDING")
 * to the exact API contract values: SAFE, SUSPICIOUS, HIGH_RISK, PENDING_VERIFICATION.
 */
export function normalizeRiskStatus(rawStatus) {
  const value = String(rawStatus || '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');

  if (value === 'SAFE' || value === 'LOW_RISK' || value === 'VERIFIED') {
    return RISK_STATUS.SAFE;
  }
  if (value === 'HIGH_RISK' || value === 'CRITICAL' || value === 'FRAUD') {
    return RISK_STATUS.HIGH_RISK;
  }
  if (value === 'SUSPICIOUS' || value === 'MEDIUM_RISK' || value === 'WARNING') {
    return RISK_STATUS.SUSPICIOUS;
  }
  if (value.includes('PENDING')) {
    return RISK_STATUS.UNKNOWN;
  }
  return RISK_STATUS.PENDING_VERIFICATION;
}

export const RISK_THEME = {
  [RISK_STATUS.SAFE]: {
    code: RISK_STATUS.SAFE,
    label: 'Safe',
    shortLabel: 'Safe',
    badgeClass:
      'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-400/30',
    codeClass: 'bg-emerald-400/15 text-emerald-200',
    dotClass: 'bg-emerald-400',
    barClass: 'bg-gradient-to-r from-emerald-500 to-teal-400',
    strokeColor: '#10B981',
    glowColor: 'rgba(16, 185, 129, 0.35)',
    bannerClass: 'bg-emerald-500/10 border-emerald-400/25 text-emerald-100',
    softBgClass: 'bg-emerald-500/10 border-emerald-400/25 text-emerald-100',
    iconClass: 'text-emerald-400',
    textClass: 'text-emerald-300',
    cardBorder: 'border-l-4 border-l-emerald-400',
  },
  [RISK_STATUS.SUSPICIOUS]: {
    code: RISK_STATUS.SUSPICIOUS,
    label: 'Suspicious',
    shortLabel: 'Suspicious',
    badgeClass:
      'bg-orange-500/15 text-orange-300 ring-1 ring-inset ring-orange-400/35',
    codeClass: 'bg-orange-400/15 text-orange-200',
    dotClass: 'bg-orange-400',
    barClass: 'bg-gradient-to-r from-orange-500 to-amber-400',
    strokeColor: '#F97316',
    glowColor: 'rgba(249, 115, 22, 0.35)',
    bannerClass: 'bg-orange-500/10 border-orange-400/30 text-orange-100',
    softBgClass: 'bg-orange-500/10 border-orange-400/25 text-orange-100',
    iconClass: 'text-orange-400',
    textClass: 'text-orange-300',
    cardBorder: 'border-l-4 border-l-orange-400',
  },
  [RISK_STATUS.HIGH_RISK]: {
    code: RISK_STATUS.HIGH_RISK,
    label: 'High Risk',
    shortLabel: 'High Risk',
    badgeClass: 'bg-red-500/15 text-red-300 ring-1 ring-inset ring-red-400/35',
    codeClass: 'bg-red-400/15 text-red-200',
    dotClass: 'bg-red-400',
    barClass: 'bg-gradient-to-r from-red-500 to-rose-400',
    strokeColor: '#EF4444',
    glowColor: 'rgba(239, 68, 68, 0.4)',
    bannerClass: 'bg-red-500/10 border-red-400/30 text-red-100',
    softBgClass: 'bg-red-500/10 border-red-400/25 text-red-100',
    iconClass: 'text-red-400',
    textClass: 'text-red-300',
    cardBorder: 'border-l-4 border-l-red-500',
  },
  [RISK_STATUS.PENDING_VERIFICATION]: {
    code: RISK_STATUS.PENDING_VERIFICATION,
    label: 'Pending Verification',
    shortLabel: 'Pending',
    badgeClass:
      'bg-yellow-500/15 text-yellow-200 ring-1 ring-inset ring-yellow-400/35',
    codeClass: 'bg-yellow-400/15 text-yellow-100',
    dotClass: 'bg-yellow-400',
    barClass: 'bg-gradient-to-r from-yellow-400 to-amber-300',
    strokeColor: '#EAB308',
    glowColor: 'rgba(234, 179, 8, 0.3)',
    bannerClass: 'bg-yellow-500/10 border-yellow-400/25 text-yellow-100',
    softBgClass: 'bg-yellow-500/10 border-yellow-400/25 text-yellow-100',
    iconClass: 'text-yellow-300',
    textClass: 'text-yellow-300',
    cardBorder: 'border-l-4 border-l-yellow-400',
  },
  [RISK_STATUS.UNKNOWN]: {
    code: RISK_STATUS.UNKNOWN,
    label: 'Status unavailable',
    shortLabel: 'Unknown',
    badgeClass:
      'bg-slate-500/15 text-slate-300 ring-1 ring-inset ring-slate-400/30',
    codeClass: 'bg-slate-400/15 text-slate-200',
    dotClass: 'bg-slate-400',
    barClass: 'bg-gradient-to-r from-slate-500 to-slate-400',
    strokeColor: '#94A3B8',
    glowColor: 'rgba(148, 163, 184, 0.25)',
    bannerClass: 'bg-slate-500/10 border-slate-400/25 text-slate-100',
    softBgClass: 'bg-slate-500/10 border-slate-400/25 text-slate-100',
    iconClass: 'text-slate-400',
    textClass: 'text-slate-300',
    cardBorder: 'border-l-4 border-l-slate-400',
  },
};

export function getRiskTheme(status) {
  return RISK_THEME[normalizeRiskStatus(status)];
}
