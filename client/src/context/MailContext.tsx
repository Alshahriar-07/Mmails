import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Category, type SyncStatus } from '../lib/api';
import { useAuth } from './AuthContext';

const EMPTY_COUNTS: Record<Category, { unread: number; total: number }> = {
  inbox: { unread: 0, total: 0 },
  auth: { unread: 0, total: 0 },
  channels: { unread: 0, total: 0 },
  github: { unread: 0, total: 0 },
  others: { unread: 0, total: 0 },
};

interface MailContextValue {
  counts: Record<Category, { unread: number; total: number }>;
  syncStatus: SyncStatus | null;
  refreshCounts: () => Promise<void>;
  refreshStatus: () => Promise<void>;
}

const MailContext = createContext<MailContextValue | null>(null);

export function MailProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const accountId = me?.account?.id ?? null;
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refreshCounts = useCallback(async () => {
    if (!accountId) {
      setCounts(EMPTY_COUNTS);
      return;
    }
    try {
      const response = await api.messages.counts();
      if (mounted.current) setCounts(response.counts);
    } catch {
      // Counts are non-critical; keep the previous values.
    }
  }, [accountId]);

  const refreshStatus = useCallback(async () => {
    if (!accountId) return;
    try {
      const response = await api.sync.status();
      if (!mounted.current) return;
      setSyncStatus(response);
      setCounts(response.counts);
    } catch {
      // Status refresh failures are surfaced on the sync settings screen.
    }
  }, [accountId]);

  useEffect(() => {
    if (!accountId) return;
    void refreshStatus();
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [accountId, refreshStatus]);

  const value = useMemo(
    () => ({ counts, syncStatus, refreshCounts, refreshStatus }),
    [counts, syncStatus, refreshCounts, refreshStatus],
  );

  return <MailContext.Provider value={value}>{children}</MailContext.Provider>;
}

export function useMail() {
  const context = useContext(MailContext);
  if (!context) throw new Error('useMail must be used inside MailProvider');
  return context;
}
