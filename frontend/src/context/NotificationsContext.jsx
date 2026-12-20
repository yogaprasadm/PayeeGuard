import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  IS_MOCK_MODE,
  getApiConnectionState,
  subscribeToApiConnectionState,
} from '../services/api';
import { normalizeRiskStatus, RISK_STATUS } from '../utils/risk';
import {
  DEFAULT_PREFERENCES,
  PREFERENCE_KEYS,
  readBooleanPreference,
} from '../utils/preferences';

const STORAGE_KEY = 'payeeguard_notifications_v1';
const NotificationsContext = createContext(null);

function readStoredNotifications() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed = JSON.parse(stored);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function notificationTimestamp(notification) {
  const time = new Date(notification.timestamp).getTime();
  return Number.isFinite(time) ? time : 0;
}

function statusCategory(status) {
  const normalized = normalizeRiskStatus(status);
  if (normalized === RISK_STATUS.HIGH_RISK) return 'HIGH_RISK';
  if (normalized === RISK_STATUS.SUSPICIOUS) return 'SUSPICIOUS';
  if (normalized === RISK_STATUS.PENDING_VERIFICATION) {
    return 'PENDING_VERIFICATION';
  }
  return null;
}

function severityForCategory(category) {
  if (category === 'HIGH_RISK') return 'critical';
  if (category === 'SUSPICIOUS' || category === 'PENDING_VERIFICATION') {
    return 'warning';
  }
  return 'information';
}

export function NotificationsProvider({ children }) {
  const [notifications, setNotifications] = useState(readStoredNotifications);
  const [storageError, setStorageError] = useState('');
  const [loading] = useState(false);
  const apiConnectionState = useSyncExternalStore(
    subscribeToApiConnectionState,
    getApiConnectionState,
    getApiConnectionState
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(notifications));
      setStorageError('');
    } catch {
      setStorageError('Notifications could not be persisted in this browser.');
    }
  }, [notifications]);

  const upsertNotification = useCallback((notification) => {
    if (
      notification.category === 'SYSTEM' &&
      !readBooleanPreference(PREFERENCE_KEYS.general, DEFAULT_PREFERENCES.general)
    ) {
      return;
    }
    if (
      notification.category === 'SUPPLIER' &&
      !readBooleanPreference(PREFERENCE_KEYS.supplier, DEFAULT_PREFERENCES.supplier)
    ) {
      return;
    }
    setNotifications((current) => {
      if (notification.deduplicationKey) {
        const exists = current.some(
          (item) => item.deduplicationKey === notification.deduplicationKey
        );
        if (exists) return current;
      }

      const next = {
        read: false,
        severity: 'information',
        source: IS_MOCK_MODE ? 'mock' : 'live',
        ...notification,
        id:
          notification.id ||
          `${notification.deduplicationKey || 'notification'}-${Date.now()}`,
      };
      return [next, ...current].sort(
        (a, b) => notificationTimestamp(b) - notificationTimestamp(a)
      );
    });
  }, []);

  useEffect(() => {
    if (
      IS_MOCK_MODE ||
      apiConnectionState !== 'unavailable' ||
      !readBooleanPreference(PREFERENCE_KEYS.general, DEFAULT_PREFERENCES.general)
    ) return;
    upsertNotification({
      deduplicationKey: 'system-api-unavailable',
      category: 'SYSTEM',
      severity: 'critical',
      title: 'API connection unavailable',
      description: 'The latest live backend request could not reach the configured API.',
      timestamp: new Date().toISOString(),
      source: 'live',
    });
  }, [apiConnectionState, upsertNotification]);

  const ingestPaymentRecords = useCallback(
    (payments) => {
      if (!Array.isArray(payments)) return;
      payments.forEach((payment) => {
        const category = statusCategory(payment.status);
        if (!category) return;
        if (
          category === 'HIGH_RISK' &&
          !readBooleanPreference(PREFERENCE_KEYS.highRisk, DEFAULT_PREFERENCES.highRisk)
        ) return;
        if (
          category !== 'HIGH_RISK' &&
          !readBooleanPreference(
            PREFERENCE_KEYS.paymentVerification,
            DEFAULT_PREFERENCES.paymentVerification
          )
        ) return;
        const paymentId = payment.id || payment.paymentId;
        if (!paymentId) return;
        const mockPrefix = IS_MOCK_MODE ? 'Mock preview: ' : '';
        upsertNotification({
          deduplicationKey: `payment-${paymentId}-${category}`,
          category,
          severity: severityForCategory(category),
          title: `${mockPrefix}${category.replaceAll('_', ' ')} payment`,
          description: payment.invoiceNumber
            ? `Payment ${payment.invoiceNumber} from ${payment.supplierName || 'the selected supplier'} has status ${category.replaceAll('_', ' ')}.`
            : `A payment record has status ${category.replaceAll('_', ' ')}.`,
          timestamp: payment.updatedAt || payment.createdAt || new Date().toISOString(),
          paymentId,
          supplierId: payment.supplierId || null,
          supplierDestination: payment.supplierId
            ? `/suppliers?supplierId=${encodeURIComponent(payment.supplierId)}`
            : null,
          destination: `/payments/${encodeURIComponent(paymentId)}`,
          source: IS_MOCK_MODE ? 'mock' : 'live',
        });
      });
    },
    [upsertNotification]
  );

  const registerVerification = useCallback(
    (result) => {
      const category = statusCategory(result?.status);
      const paymentId = result?.id || result?.paymentId;
      if (!category || !paymentId) return;
      if (
        category === 'HIGH_RISK' &&
        !readBooleanPreference(PREFERENCE_KEYS.highRisk, DEFAULT_PREFERENCES.highRisk)
      ) return;
      if (
        category !== 'HIGH_RISK' &&
        !readBooleanPreference(
          PREFERENCE_KEYS.paymentVerification,
          DEFAULT_PREFERENCES.paymentVerification
        )
      ) return;
      const mockPrefix = IS_MOCK_MODE ? 'Mock preview: ' : '';
      upsertNotification({
        deduplicationKey: `payment-${paymentId}-${category}`,
        category,
        severity: severityForCategory(category),
        title: `${mockPrefix}${category.replaceAll('_', ' ')} payment`,
        description: result.invoiceNumber
          ? `Verification for ${result.invoiceNumber} returned ${category.replaceAll('_', ' ')}.`
          : `A verification result returned ${category.replaceAll('_', ' ')}.`,
        timestamp: result.createdAt || new Date().toISOString(),
        paymentId,
        supplierId: result.supplierId || null,
        supplierDestination: result.supplierId
          ? `/suppliers?supplierId=${encodeURIComponent(result.supplierId)}`
          : null,
        destination: `/payments/${encodeURIComponent(paymentId)}`,
        source: IS_MOCK_MODE ? 'mock' : 'live',
      });
    },
    [upsertNotification]
  );

  const registerSupplierEvent = useCallback(
    (supplier) => {
      const supplierId = supplier?.id || supplier?.supplierId;
      if (!supplierId) return;
      if (!readBooleanPreference(PREFERENCE_KEYS.supplier, DEFAULT_PREFERENCES.supplier)) {
        return;
      }
      const mockPrefix = IS_MOCK_MODE ? 'Mock preview: ' : '';
      const supplierName = supplier.supplierName || supplier.name || supplierId;
      upsertNotification({
        deduplicationKey: `supplier-registered-${supplierId}`,
        category: 'SUPPLIER',
        severity: 'information',
        title: `${mockPrefix}Supplier registered`,
        description: `${supplierName} (${supplierId}) was added to the supplier registry.`,
        timestamp: supplier.createdAt || new Date().toISOString(),
        supplierId,
        supplierDestination: `/suppliers?supplierId=${encodeURIComponent(supplierId)}`,
        source: IS_MOCK_MODE ? 'mock' : 'live',
      });
    },
    [upsertNotification]
  );

  const markAsRead = useCallback((id) => {
    setNotifications((current) =>
      current.map((item) => (item.id === id ? { ...item, read: true } : item))
    );
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((current) => current.map((item) => ({ ...item, read: true })));
  }, []);

  const removeNotification = useCallback((id) => {
    setNotifications((current) => current.filter((item) => item.id !== id));
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications]
  );

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      loading,
      storageError,
      ingestPaymentRecords,
      registerVerification,
      registerSupplierEvent,
      markAsRead,
      markAllAsRead,
      removeNotification,
    }),
    [
      notifications,
      unreadCount,
      loading,
      storageError,
      ingestPaymentRecords,
      registerVerification,
      registerSupplierEvent,
      markAsRead,
      markAllAsRead,
      removeNotification,
    ]
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error('useNotifications must be used within NotificationsProvider');
  }
  return context;
}
