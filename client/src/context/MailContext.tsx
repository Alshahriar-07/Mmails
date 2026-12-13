import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, type Category, type SyncStatus } from '../lib/api';
import { flushOutbox, pendingActions } from '../data/mail-repository';
import { isOnline } from '../data/platform';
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
  online: boolean;
  /** Queued local actions waiting to reach Gmail. */
  pending: number;
  flushing: boolean;
  refreshCounts: () => Promise<void>;
  refreshStatus: () => Promise<void>;
  refreshPending: () => Promise<void>;
  flushPending: () => Promise<void>;
}

const MailContext = createContext<MailContextValue | null>(null);

export function MailProvider({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const accountId = me?.account?.id ?? null;
  const [counts, setCounts] = useState(EMPTY_COUNTS);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [online, setOnline] = useState(isOnline);
  const [pending, setPending] = useState(0);
  const [flushing, setFlushing] = useState(false);
  const mounted = useRef(true);
  const flushingRef = useRef(false);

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

  const refreshPending = useCallback(async () => {
    if (!accountId) {
      setPending(0);
      return;
    }
    try {
      const entries = await pendingActions(accountId);
      if (mounted.current) setPending(entries.length);
    } catch {
      // Local storage may be unavailable; the banner then stays hidden.
    }
  }, [accountId]);

  const flushPending = useCallback(async () => {
    if (!accountId || flushingRef.current) return;
    flushingRef.current = true;
    setFlushing(true);
    try {
      await flushOutbox(accountId);
      await refreshPending();
      if (mounted.current) {
        void refreshCounts();
        void refreshStatus();
      }
    } finally {
      flushingRef.current = false;
      if (mounted.current) setFlushing(false);
    }
  }, [accountId, refreshCounts, refreshPending, refreshStatus]);

  useEffect(() => {
    if (!accountId) return;
    void refreshStatus();
    void refreshPending();
    const timer = window.setInterval(() => {
      void refreshStatus();
      void refreshPending();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [accountId, refreshStatus, refreshPending]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void flushPending();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushPending]);

  // A queued action can only leave the outbox once Gmail answers, so retry on a
  // slow timer while anything is pending.
  useEffect(() => {
    if (!online || pending === 0) return;
    const timer = window.setInterval(() => void flushPending(), 45_000);
    return () => window.clearInterval(timer);
  }, [online, pending, flushPending]);

  const value = useMemo(
    () => ({
      counts,
      syncStatus,
      online,
      pending,
      flushing,
      refreshCounts,
      refreshStatus,
      refreshPending,
      flushPending,
    }),
    [
      counts,
      syncStatus,
      online,
      pending,
      flushing,
      refreshCounts,
      refreshStatus,
      refreshPending,
      flushPending,
    ],
  );

  return <MailContext.Provider value={value}>{children}</MailContext.Provider>;
}

export function useMail() {
  const context = useContext(MailContext);
  if (!context) throw new Error('useMail must be used inside MailProvider');
  return context;
}
