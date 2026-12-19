import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearStoredAccessToken,
  getStoredAccessToken,
  login as loginRequest,
  storeAccessToken,
} from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(getStoredAccessToken);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    const handleExpired = () => {
      setToken('');
      setAuthError('Your session has expired. Please sign in again.');
    };
    window.addEventListener('payeeguard:auth-expired', handleExpired);
    return () =>
      window.removeEventListener('payeeguard:auth-expired', handleExpired);
  }, []);

  const login = async (credentials) => {
    setAuthError('');
    const result = await loginRequest(credentials);
    const accessToken = result.accessToken || '';
    if (!accessToken) throw new Error('Login response did not include an access token.');
    storeAccessToken(accessToken);
    setToken(accessToken);
    return result;
  };

  const logout = () => {
    clearStoredAccessToken();
    setToken('');
  };

  const value = useMemo(
    () => ({
      token,
      isAuthenticated: Boolean(token),
      authError,
      setAuthError,
      login,
      logout,
    }),
    [token, authError]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
