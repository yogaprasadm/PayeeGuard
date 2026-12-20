import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import AppLayout from './components/AppLayout';
import { NotificationsProvider } from './context/NotificationsContext';
import { AuthProvider, useAuth } from './context/AuthContext';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const RegisterSupplier = lazy(() => import('./pages/RegisterSupplier'));
const SubmitPayment = lazy(() => import('./pages/SubmitPayment'));
const VerificationResult = lazy(() => import('./pages/VerificationResult'));
const PaymentHistory = lazy(() => import('./pages/PaymentHistory'));
const SupplierManagement = lazy(() => import('./pages/SupplierManagement'));
const NotificationCentre = lazy(() => import('./pages/NotificationCentre'));
const Profile = lazy(() => import('./pages/Profile'));
const Settings = lazy(() => import('./pages/Settings'));
const Login = lazy(() => import('./pages/Login'));

function PageLoadingFallback() {
  return (
    <div
      className="card flex min-h-64 items-center justify-center p-8 text-sm text-slate-300"
      role="status"
      aria-live="polite"
    >
      <span className="inline-flex items-center gap-2.5">
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-brand-300/30 border-t-brand-300"
          aria-hidden="true"
        />
        Loading page...
      </span>
    </div>
  );
}

function ProtectedRoutes() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return (
    <AppLayout>
      <Suspense fallback={<PageLoadingFallback />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/suppliers" element={<SupplierManagement />} />
          <Route path="/suppliers/register" element={<RegisterSupplier />} />
          <Route path="/payments" element={<PaymentHistory />} />
          <Route path="/payments/new" element={<SubmitPayment />} />
          <Route path="/payments/result" element={<VerificationResult />} />
          <Route path="/payments/:id" element={<VerificationResult />} />
          <Route path="/notifications" element={<NotificationCentre />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <NotificationsProvider>
        <BrowserRouter>
          <Suspense fallback={<PageLoadingFallback />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/*" element={<ProtectedRoutes />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </NotificationsProvider>
    </AuthProvider>
  );
}
