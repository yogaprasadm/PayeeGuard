import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearStoredAccessToken,
  getStoredAccessToken,
  login as loginRequest,
  storeAccessToken,
} from '../services/api';

const AuthContext = createContext(null);

const SESSION_USERNAME_KEY = 'payeeguard_session_username';
const SESSION_PROFILE_KEY = 'payeeguard_session_profile';
const SESSION_STARTED_AT_KEY = 'payeeguard_session_started_at';

function readSessionValue(key) {
  try {
    return sessionStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function readSessionProfile() {
  try {
    const stored = sessionStorage.getItem(SESSION_PROFILE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
}

function clearSessionMetadata() {
  try {
    sessionStorage.removeItem(SESSION_USERNAME_KEY);
    sessionStorage.removeItem(SESSION_PROFILE_KEY);
    sessionStorage.removeItem(SESSION_STARTED_AT_KEY);
  } catch {
    // Session storage can be unavailable in restricted browser contexts.
  }
}

function toIsoFromUnixSeconds(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return '';
  const date = new Date(numeric * 1000);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function parseSafeJwtMetadata(token) {
  if (!token || typeof token !== 'string') {
    return { isJwt: false, issuedAt: '', expiresAt: '', subject: '', name: '', email: '', role: '' };
  }
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { isJwt: false, issuedAt: '', expiresAt: '', subject: '', name: '', email: '', role: '' };
  }
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const decoded = JSON.parse(atob(padded));
    if (!decoded || typeof decoded !== 'object') {
      return { isJwt: false, issuedAt: '', expiresAt: '', subject: '', name: '', email: '', role: '' };
    }
    return {
      isJwt: true,
      issuedAt: toIsoFromUnixSeconds(decoded.iat),
      expiresAt: toIsoFromUnixSeconds(decoded.exp),
      subject: typeof decoded.sub === 'string' ? decoded.sub : '',
      name:
        typeof decoded.name === 'string'
          ? decoded.name
          : typeof decoded.display_name === 'string'
            ? decoded.display_name
            : '',
      email: typeof decoded.email === 'string' ? decoded.email : '',
      role:
        typeof decoded.role === 'string'
          ? decoded.role
          : Array.isArray(decoded.roles) && decoded.roles.length > 0
            ? decoded.roles.filter((item) => typeof item === 'string').join(', ')
            : '',
    };
  } catch {
    return { isJwt: false, issuedAt: '', expiresAt: '', subject: '', name: '', email: '', role: '' };
  }
}

export function AuthProvider({ children }) {
  const [token, setToken] = useState(getStoredAccessToken);
  const [authError, setAuthError] = useState('');
  const [username, setUsername] = useState(() => readSessionValue(SESSION_USERNAME_KEY));
  const [profile, setProfile] = useState(readSessionProfile);
  const [sessionStartedAt, setSessionStartedAt] = useState(() =>
    readSessionValue(SESSION_STARTED_AT_KEY)
  );

  useEffect(() => {
    const handleExpired = () => {
      clearSessionMetadata();
      setToken('');
      setUsername('');
      setProfile({});
      setSessionStartedAt('');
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
    const jwtMeta = parseSafeJwtMetadata(accessToken);
    const startedAt = new Date().toISOString();
    const resolvedUsername = String(credentials.username || jwtMeta.subject || '').trim();

    storeAccessToken(accessToken);
    setToken(accessToken);
    setUsername(resolvedUsername);
    setSessionStartedAt(startedAt);
    try {
      sessionStorage.setItem(SESSION_USERNAME_KEY, resolvedUsername);
      sessionStorage.setItem(SESSION_STARTED_AT_KEY, startedAt);
    } catch {
      // Authentication remains functional when session storage is unavailable.
    }

    const resultProfile =
      result?.user ||
      result?.account ||
      result?.profile ||
      result?.data?.user ||
      result?.data?.account ||
      result?.data?.profile ||
      {};
    const profileMetadata = {
      displayName:
        resultProfile.displayName ||
        resultProfile.display_name ||
        resultProfile.name ||
        jwtMeta.name ||
        '',
      email:
        resultProfile.email ||
        resultProfile.emailAddress ||
        resultProfile.email_address ||
        jwtMeta.email ||
        '',
      role:
        resultProfile.role ||
        resultProfile.accountRole ||
        resultProfile.account_role ||
        jwtMeta.role ||
        '',
      accountCreatedAt:
        resultProfile.accountCreatedAt ||
        resultProfile.account_created_at ||
        resultProfile.createdAt ||
        resultProfile.created_at ||
        '',
      lastLogin:
        resultProfile.lastLogin ||
        resultProfile.last_login ||
        resultProfile.lastLoginAt ||
        resultProfile.last_login_at ||
        '',
      authMethod:
        resultProfile.authMethod ||
        resultProfile.auth_method ||
        resultProfile.authenticationMethod ||
        resultProfile.authentication_method ||
        '',
    };
    setProfile(profileMetadata);
    try {
      sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(profileMetadata));
    } catch {
      // Authentication remains functional when session storage is unavailable.
    }
    return result;
  };

  const logout = () => {
    clearStoredAccessToken();
    clearSessionMetadata();
    setToken('');
    setUsername('');
    setProfile({});
    setSessionStartedAt('');
  };

  const sessionMeta = useMemo(() => {
    const jwtMeta = parseSafeJwtMetadata(token);
    return {
      isJwt: jwtMeta.isJwt,
      issuedAt: jwtMeta.issuedAt,
      expiresAt: jwtMeta.expiresAt,
      tokenType: token ? (jwtMeta.isJwt ? 'Bearer JWT' : 'Bearer access token') : '',
      storageScope: 'Browser session storage',
    };
  }, [token]);

  const value = useMemo(
    () => ({
      token,
      username,
      profile,
      sessionStartedAt,
      sessionMeta,
      isAuthenticated: Boolean(token),
      authError,
      setAuthError,
      login,
      logout,
    }),
    [token, username, profile, sessionStartedAt, sessionMeta, authError]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
