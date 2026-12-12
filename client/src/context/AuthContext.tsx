import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiRequestError, type MeResponse, type Settings } from '../lib/api';
import { applyAppearance, resolveTheme, systemPrefersDark } from '../lib/appearance';

interface AuthState {
  loading: boolean;
  me: MeResponse | null;
  error: string | null;
  refresh: () => Promise<MeResponse | null>;
  updateSettings: (next: Settings) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await api.me();
      setMe(response);
      setError(null);
      return response;
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 401) {
        setMe(null);
        setError(null);
        return null;
      }
      setError(caught instanceof Error ? caught.message : 'Could not load your account.');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const updateSettings = useCallback((next: Settings) => {
    setMe((current) => (current ? { ...current, settings: next } : current));
  }, []);

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined);
    setMe(null);
  }, []);

  // Apply appearance tokens whenever settings change or the system theme flips.
  useEffect(() => {
    if (!me) return;
    const settings = me.settings;
    let resolved = resolveTheme(settings.theme);
    applyAppearance(settings, resolved);

    if (settings.theme !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      resolved = systemPrefersDark() ? 'dark' : 'light';
      applyAppearance(settings, resolved);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [me]);

  const value = useMemo<AuthState>(
    () => ({ loading, me, error, refresh, updateSettings, logout }),
    [loading, me, error, refresh, updateSettings, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export function useSettings(): Settings {
  const { me } = useAuth();
  if (!me) throw new Error('Settings are only available when signed in');
  return me.settings;
}
