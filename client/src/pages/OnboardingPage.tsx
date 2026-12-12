import { ArrowRight, Check, FolderTree, Inbox, RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { api, ApiRequestError, oauthStartUrl, type SyncStatus } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useMail } from '../context/MailContext';
import { Brand } from '../components/Brand';
import { Button } from '../components/Button';
import { Spinner } from '../components/States';

export function OnboardingPage() {
  const { me, loading: authLoading, refresh } = useAuth();
  const { refreshCounts } = useMail();
  const navigate = useNavigate();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const started = useRef(false);

  const loadStatus = useCallback(async () => {
    try {
      const response = await api.sync.status();
      setStatus(response);
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.code === 'needs_reauth') {
        setError('Gmail access expired. Reconnect your account to continue.');
      }
    }
  }, []);

  useEffect(() => {
    if (!me?.account) return;
    if (!started.current) {
      started.current = true;
      void api.sync
        .now()
        .catch((caught: unknown) => {
          setError(caught instanceof Error ? caught.message : 'Could not start syncing.');
        })
        .finally(() => void loadStatus());
    }
    const timer = window.setInterval(() => void loadStatus(), 2500);
    return () => window.clearInterval(timer);
  }, [me?.account, loadStatus]);

  const counts = status?.counts ?? null;
  const totalMessages = useMemo(() => {
    if (!counts) return 0;
    return Object.values(counts).reduce((sum, entry) => sum + entry.total, 0);
  }, [counts]);

  const initialDone = Boolean(status?.sync?.initialSyncCompletedAt);
  const usable = totalMessages > 0 || initialDone;
  const syncFailed = status?.sync?.status === 'error' || Boolean(status?.sync?.lastError);

  if (authLoading) {
    return (
      <div className="relative flex h-[100dvh] items-center justify-center bg-bg">
        <div className="wallpaper" aria-hidden />
        <Spinner label="Loading" />
      </div>
    );
  }

  if (!me) return <Navigate to="/login" replace />;
  if (!me.account) return <Navigate to="/login" replace />;

  const enter = async () => {
    await Promise.all([refresh(), refreshCounts().catch(() => undefined)]);
    navigate('/', { replace: true });
  };

  const retrySync = async () => {
    setRetrying(true);
    setError(null);
    try {
      await api.sync.now();
      await loadStatus();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Sync could not be restarted.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-bg text-ink">
      <div className="wallpaper" aria-hidden />

      <header className="relative z-10 mx-auto w-full max-w-2xl px-5 py-5">
        <Brand size={36} />
      </header>

      <main className="relative z-10 mx-auto w-full max-w-2xl flex-1 px-4 pb-12">
        <div className="glass rounded-[30px] p-5 sm:p-7">
          <p className="text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-ink3">One-time setup</p>
          <h1 className="display-type mt-1.5 text-[1.875rem] leading-tight text-ink">Getting your mail ready</h1>
          <p className="mt-2 max-w-xl text-[0.8125rem] leading-relaxed text-ink2">
            Mmails is fetching the last 30 days from Gmail, sorting it into categories and looking for recent
            verification codes. You can start reading as soon as the first conversations arrive.
          </p>

          <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-panel-soft" aria-hidden>
            <div
              className="h-full rounded-full bg-[image:var(--primary-gradient)] transition-[width] duration-500"
              style={{
                width: `${Math.min(100, 12 + (initialDone ? 60 : 0) + Math.min(28, totalMessages / 8))}%`,
                backgroundImage: 'var(--primary-gradient)',
              }}
            />
          </div>

          <ol className="mt-5 space-y-2.5">
            <Step
              complete
              title="Gmail connected"
              description={`${me.account.email} · encrypted tokens stored on the server`}
              icon={<Check size={15} aria-hidden />}
            />
            <Step
              active={!initialDone && !syncFailed}
              complete={initialDone}
              title="Fetching recent mail"
              description={
                initialDone
                  ? 'Last 30 days are synced. Older mail loads on demand.'
                  : `${totalMessages} conversation${totalMessages === 1 ? '' : 's'} organised so far`
              }
              icon={initialDone ? <Check size={15} aria-hidden /> : <RefreshCw size={15} className="animate-spin" aria-hidden />}
            />
            <Step
              complete={totalMessages > 0}
              active={totalMessages > 0 && !initialDone}
              title="Organising categories"
              description="Auth, Channels, GitHub and Others use deterministic rules you can review any time."
              icon={<FolderTree size={15} aria-hidden />}
            />
            <Step
              complete={usable}
              title="Ready to read"
              description="Codes from the last five minutes will pop up automatically while Mmails is open."
              icon={<ShieldCheck size={15} aria-hidden />}
            />
          </ol>

          {error ? (
            <div className="mt-4 rounded-[16px] border border-danger/40 bg-panel-soft px-3.5 py-3 text-[0.75rem] leading-relaxed text-ink2" role="alert">
              {error}
              <div className="mt-2 flex gap-1.5">
                <Button size="sm" variant="secondary" loading={retrying} onClick={() => void retrySync()}>
                  Try again
                </Button>
                <a href={oauthStartUrl()}>
                  <Button size="sm" variant="ghost">
                    Reconnect Gmail
                  </Button>
                </a>
              </div>
            </div>
          ) : null}

          {syncFailed && !error ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[16px] border border-warning/40 bg-panel-soft px-3.5 py-3 text-[0.75rem] text-ink2">
              <span className="min-w-0 flex-1">Sync paused: {status?.sync?.lastError ?? 'Gmail did not finish the last pass.'}</span>
              <Button size="sm" variant="secondary" loading={retrying} onClick={() => void retrySync()}>
                Retry sync
              </Button>
            </div>
          ) : null}

          <div className="mt-5 flex flex-col gap-1.5 border-t border-line pt-4 sm:flex-row sm:items-center">
            <Button
              onClick={() => void enter()}
              disabled={!usable}
              icon={<Inbox size={16} />}
              size="lg"
              className="sm:w-auto"
            >
              {usable ? 'Enter Mmails' : 'Waiting for first messages…'}
            </Button>
            <button
              type="button"
              onClick={() => navigate('/', { replace: true })}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 text-[0.75rem] font-medium text-ink2 hover:text-ink"
            >
              Skip and continue in the background
              <ArrowRight size={13} aria-hidden />
            </button>
          </div>

          <p className="mt-3 text-[0.6875rem] leading-relaxed text-ink3">
            Bodies are not stored. Messages are downloaded on demand and sanitised before they are displayed.
          </p>
        </div>
      </main>
    </div>
  );
}

function Step({
  title,
  description,
  complete,
  active,
  icon,
}: {
  title: string;
  description: string;
  complete?: boolean;
  active?: boolean;
  icon: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 rounded-[16px] border border-line bg-panel-soft px-3 py-2.5">
      <span
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-full border text-[11px] ${
          complete
            ? 'border-transparent bg-[image:var(--primary-gradient)] text-white'
            : active
              ? 'border-accent bg-accent-soft text-accent'
              : 'border-line bg-panel text-ink3'
        }`}
        style={complete ? { backgroundImage: 'var(--primary-gradient)' } : undefined}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className={`text-[0.8125rem] font-medium ${complete || active ? 'text-ink' : 'text-ink2'}`}>{title}</p>
        <p className="mt-0.5 text-[0.6875rem] leading-relaxed text-ink3">{description}</p>
      </div>
    </li>
  );
}
