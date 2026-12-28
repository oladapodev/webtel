import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AdminConfig } from '../shared/contract.ts';
import { ApiError, configureApi, fetchAdminConfig } from './api.ts';
import { queryKeys } from './cache.ts';

type AuthStatus = 'checking' | 'authenticated' | 'signed-out';

interface AuthContextValue {
  token: string | null;
  status: AuthStatus;
  notice: string | null;
  signIn: (token: string, remember: boolean) => Promise<void>;
  signOut: () => void;
}

const STORAGE_KEY = 'webtel-admin';
const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredToken(): string {
  try {
    return sessionStorage.getItem(STORAGE_KEY) || localStorage.getItem(STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function clearStoredToken(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

function storeToken(token: string, remember: boolean): void {
  try {
    if (remember) {
      localStorage.setItem(STORAGE_KEY, token);
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, token);
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {}
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [initialToken] = useState(() => readStoredToken());
  const [token, setToken] = useState<string | null>(initialToken || null);
  const [status, setStatus] = useState<AuthStatus>(() =>
    initialToken ? 'checking' : 'signed-out',
  );
  const [notice, setNotice] = useState<string | null>(null);
  const tokenRef = useRef<string>(initialToken);
  tokenRef.current = token ?? '';

  const clearAuth = useCallback(
    (message: string | null) => {
      tokenRef.current = '';
      clearStoredToken();
      queryClient.clear();
      setToken(null);
      setStatus('signed-out');
      setNotice(message);
    },
    [queryClient],
  );

  configureApi({
    getToken: () => tokenRef.current,
    onUnauthorized: () => {
      clearAuth('Your password was not accepted. Please sign in again.');
    },
  });

  useEffect(() => {
    if (status !== 'checking') return;
    let cancelled = false;
    void (async () => {
      try {
        const config = await fetchAdminConfig();
        if (cancelled) return;
        queryClient.setQueryData<AdminConfig>(queryKeys.config, config);
        setStatus('authenticated');
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) return;
        setStatus('authenticated');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status, queryClient]);

  const signIn = useCallback(
    async (candidate: string, remember: boolean) => {
      let config: AdminConfig;
      try {
        config = await fetchAdminConfig({ token: candidate, suppressUnauthorized: true });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          throw new ApiError(401, 'Your password was not accepted. Please sign in again.');
        }
        throw error;
      }
      tokenRef.current = candidate;
      storeToken(candidate, remember);
      queryClient.setQueryData<AdminConfig>(queryKeys.config, config);
      setToken(candidate);
      setNotice(null);
      setStatus('authenticated');
    },
    [queryClient],
  );

  const signOut = useCallback(() => {
    clearAuth(null);
  }, [clearAuth]);

  const value = useMemo<AuthContextValue>(
    () => ({ token, status, notice, signIn, signOut }),
    [token, status, notice, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
