export const PREFERENCE_KEYS = {
  paymentVerification: 'payeeguard_notification_payment_verification',
  highRisk: 'payeeguard_notification_high_risk',
  supplier: 'payeeguard_notification_supplier',
  general: 'payeeguard_notification_general',
  compactView: 'payeeguard_compact_view',
  density: 'payeeguard_dashboard_density',
  reducedMotion: 'payeeguard_reduced_motion',
  dashboardRecentLimit: 'payeeguard_dashboard_recent_limit',
  dashboardShowAlertsBreakdown: 'payeeguard_dashboard_show_alerts_breakdown',
};

export const REMEMBERED_USERNAME_KEY = 'payeeguard_remembered_username';
export const PREFERENCES_CHANGED_EVENT = 'payeeguard:preferences-changed';

export const RECENT_LIMIT_OPTIONS = [3, 5, 6, 10];

export const DEFAULT_PREFERENCES = {
  paymentVerification: true,
  highRisk: true,
  supplier: true,
  general: true,
  compactView: false,
  density: 'comfortable',
  reducedMotion: false,
  dashboardRecentLimit: 6,
  dashboardShowAlertsBreakdown: true,
};

export function readBooleanPreference(key, defaultValue = true) {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? defaultValue : stored === 'true';
  } catch {
    return defaultValue;
  }
}

export function readDensityPreference() {
  try {
    return localStorage.getItem(PREFERENCE_KEYS.density) === 'compact'
      ? 'compact'
      : 'comfortable';
  } catch {
    return 'comfortable';
  }
}

export function readRecentLimitPreference() {
  try {
    const raw = Number(localStorage.getItem(PREFERENCE_KEYS.dashboardRecentLimit));
    return RECENT_LIMIT_OPTIONS.includes(raw)
      ? raw
      : DEFAULT_PREFERENCES.dashboardRecentLimit;
  } catch {
    return DEFAULT_PREFERENCES.dashboardRecentLimit;
  }
}

export function readPreferences() {
  return {
    paymentVerification: readBooleanPreference(
      PREFERENCE_KEYS.paymentVerification,
      DEFAULT_PREFERENCES.paymentVerification
    ),
    highRisk: readBooleanPreference(
      PREFERENCE_KEYS.highRisk,
      DEFAULT_PREFERENCES.highRisk
    ),
    supplier: readBooleanPreference(
      PREFERENCE_KEYS.supplier,
      DEFAULT_PREFERENCES.supplier
    ),
    general: readBooleanPreference(
      PREFERENCE_KEYS.general,
      DEFAULT_PREFERENCES.general
    ),
    compactView: readBooleanPreference(
      PREFERENCE_KEYS.compactView,
      DEFAULT_PREFERENCES.compactView
    ),
    density: readDensityPreference(),
    reducedMotion: readBooleanPreference(
      PREFERENCE_KEYS.reducedMotion,
      DEFAULT_PREFERENCES.reducedMotion
    ),
    dashboardRecentLimit: readRecentLimitPreference(),
    dashboardShowAlertsBreakdown: readBooleanPreference(
      PREFERENCE_KEYS.dashboardShowAlertsBreakdown,
      DEFAULT_PREFERENCES.dashboardShowAlertsBreakdown
    ),
  };
}

export function applyDisplayPreferences(preferences = readPreferences()) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density =
    preferences.density === 'compact' ? 'compact' : 'comfortable';
  document.documentElement.dataset.compactView = String(
    Boolean(preferences.compactView)
  );
  document.documentElement.dataset.reducedMotion = String(
    Boolean(preferences.reducedMotion)
  );
}

export function savePreferences(preferences) {
  localStorage.setItem(
    PREFERENCE_KEYS.paymentVerification,
    String(Boolean(preferences.paymentVerification))
  );
  localStorage.setItem(
    PREFERENCE_KEYS.highRisk,
    String(Boolean(preferences.highRisk))
  );
  localStorage.setItem(
    PREFERENCE_KEYS.supplier,
    String(Boolean(preferences.supplier))
  );
  localStorage.setItem(
    PREFERENCE_KEYS.general,
    String(Boolean(preferences.general))
  );
  localStorage.setItem(
    PREFERENCE_KEYS.compactView,
    String(Boolean(preferences.compactView))
  );
  localStorage.setItem(
    PREFERENCE_KEYS.density,
    preferences.density === 'compact' ? 'compact' : 'comfortable'
  );
  localStorage.setItem(
    PREFERENCE_KEYS.reducedMotion,
    String(Boolean(preferences.reducedMotion))
  );
  const limit = RECENT_LIMIT_OPTIONS.includes(Number(preferences.dashboardRecentLimit))
    ? Number(preferences.dashboardRecentLimit)
    : DEFAULT_PREFERENCES.dashboardRecentLimit;
  localStorage.setItem(PREFERENCE_KEYS.dashboardRecentLimit, String(limit));
  localStorage.setItem(
    PREFERENCE_KEYS.dashboardShowAlertsBreakdown,
    String(Boolean(preferences.dashboardShowAlertsBreakdown))
  );

  const normalized = {
    ...preferences,
    density: preferences.density === 'compact' ? 'compact' : 'comfortable',
    dashboardRecentLimit: limit,
  };
  applyDisplayPreferences(normalized);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PREFERENCES_CHANGED_EVENT, { detail: normalized })
    );
  }
  return normalized;
}

export function resetPreferencesToDefaults() {
  return savePreferences(DEFAULT_PREFERENCES);
}

export function readRememberedUsername() {
  try {
    return localStorage.getItem(REMEMBERED_USERNAME_KEY) || '';
  } catch {
    return '';
  }
}

export function clearRememberedUsername() {
  localStorage.removeItem(REMEMBERED_USERNAME_KEY);
}
