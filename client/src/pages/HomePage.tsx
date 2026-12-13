import {
  Archive,
  Check,
  Mail,
  MailOpen,
  MoreHorizontal,
  RefreshCw,
  Search,
  Send,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, ApiRequestError, type Category, type RecentOtp, type Thread } from '../lib/api';
import { listThreads, setMailboxFlag } from '../data/mail-repository';
import { CATEGORY_META, CATEGORY_ORDER } from '../lib/categories';
import { displayName, relativeTime } from '../lib/format';
import { copyText } from '../lib/otp';
import { rowHeightFor, useVirtualWindow } from '../lib/use-virtual-window';
import { useAuth } from '../context/AuthContext';
import { useMail } from '../context/MailContext';
import { useToast } from '../context/ToastContext';
import { ActionMenu, type MenuAction } from '../components/ActionMenu';
import { Avatar } from '../components/Avatar';
import { Button, IconButton } from '../components/Button';
import { ConversationRow } from '../components/ConversationRow';
import { PageHeader, HeaderAction } from '../components/PageHeader';
import { MoveCategoryDialog } from '../components/MoveCategoryDialog';
import { Reader } from '../components/Reader';
import { WhyHereDialog } from '../components/WhyHereDialog';
import { EmptyState, ErrorState, ConversationSkeleton, Spinner } from '../components/States';

export function HomePage({ view }: { view?: 'starred' | 'sent' }) {
  const { me } = useAuth();
  const { toast } = useToast();
  const { counts, refreshCounts, syncStatus, refreshStatus, online, pending, flushPending, refreshPending } = useMail();
  const { threadId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const settings = me?.settings;
  const paramCategory = searchParams.get('category');
  const category: Category =
    paramCategory && (CATEGORY_ORDER as string[]).includes(paramCategory)
      ? (paramCategory as Category)
      : settings?.defaultCategory ?? 'inbox';
  const listCategory: Category | undefined = view ? undefined : category;

  const [threads, setThreads] = useState<Thread[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<Thread | null>(null);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [moveThread, setMoveThread] = useState<Thread | null>(null);
  const [whyThreadId, setWhyThreadId] = useState<string | null>(null);
  const [otps, setOtps] = useState<RecentOtp[]>([]);
  const [copiedOtp, setCopiedOtp] = useState<string | null>(null);
  const requestId = useRef(0);
  const autoLoad = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const accountId = me?.account?.id ?? null;
  const pageSize = settings?.pageSize ?? 25;
  const rowHeight = rowHeightFor(settings?.density, settings?.textSize);
  const virtual = useVirtualWindow(scrollRef, listRef, threads.length, rowHeight);
  const visibleThreads = threads.slice(virtual.start, virtual.end);

  const load = useCallback(
    async (options: { page?: number; append?: boolean; silent?: boolean } = {}) => {
      const targetPage = options.page ?? 1;
      const id = ++requestId.current;
      if (!options.silent) {
        if (options.append) setLoadingMore(true);
        else setLoading(true);
      }
      setError(null);
      try {
        if (!accountId) throw new Error('No connected account.');
        const response = await listThreads(accountId, {
          category: listCategory,
          starredOnly: view === 'starred',
          sentOnly: view === 'sent',
          includeArchived: view === 'starred' || view === 'sent',
          page: targetPage,
          pageSize,
        });
        if (id !== requestId.current) return;
        setCachedAt(response.source === 'cache' ? response.cachedAt : null);
        setThreads((current) => {
          if (!options.append) return response.items;
          const seen = new Set(current.map((item) => item.id));
          return [...current, ...response.items.filter((item) => !seen.has(item.id))];
        });
        setPage(response.page);
        setHasMore(response.hasMore);
      } catch (caught) {
        if (id !== requestId.current) return;
        setError(caught instanceof ApiRequestError ? caught.message : 'Could not load this category.');
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
          autoLoad.current = false;
        }
      }
    },
    [accountId, listCategory, pageSize, view],
  );

  useEffect(() => {
    setThreads([]);
    setPage(1);
    void load({ page: 1 });
  }, [load]);

  // Refresh quietly after background sync brings new mail in.
  const lastSync = syncStatus?.sync?.lastSyncCompletedAt ?? null;
  useEffect(() => {
    if (lastSync) void load({ page: 1, silent: true });
    void refreshCounts();
  }, [lastSync, load, refreshCounts]);

  // One-tap verification code card. High-confidence codes only; never stored.
  useEffect(() => {
    if (view) return;
    let active = true;
    const fetchOtps = async () => {
      try {
        const response = await api.otp.recent();
        if (active) setOtps(response.items.slice(0, 1));
      } catch {
        // The card is an enhancement; failures stay quiet.
      }
    };
    void fetchOtps();
    const timer = window.setInterval(fetchOtps, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [view, lastSync, me?.account?.id]);

  const onCategory = (next: Category) => {
    if (threadId || view) navigate(`/?category=${next}`);
    else {
      const params = new URLSearchParams(searchParams);
      params.set('category', next);
      setSearchParams(params, { replace: true });
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    try {
      const result = await api.sync.now();
      await load({ page: 1, silent: true });
      await Promise.all([refreshCounts(), refreshStatus()]);
      toast({
        title: result.stored > 0 ? `Synced ${result.stored} message${result.stored === 1 ? '' : 's'}` : 'You are up to date',
        tone: 'success',
      });
    } catch (caught) {
      toast({
        title: 'Sync failed',
        description: caught instanceof Error ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      setSyncing(false);
    }
  };

  const loadOlder = async () => {
    setLoadingMore(true);
    try {
      const result = await api.sync.older();
      await load({ page: 1, silent: true });
      await refreshStatus();
      toast({
        title:
          result.stored > 0
            ? `Loaded ${result.stored} older message${result.stored === 1 ? '' : 's'}`
            : 'No older mail found',
        tone: 'info',
      });
    } catch (caught) {
      toast({ title: 'Could not load older mail', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setLoadingMore(false);
    }
  };

  const refreshList = useCallback(() => {
    void load({ page: 1, silent: true });
    void refreshCounts();
  }, [load, refreshCounts]);

  // Mailbox flags go through the repository: offline changes are queued.
  const flag = useCallback(
    async (thread: Thread, op: 'read' | 'star' | 'archive' | 'trash' | 'untrash', value: boolean) => {
      if (!accountId) return;
      const result = await setMailboxFlag(accountId, op, thread.id, value);
      if (result.queued) {
        toast({
          title: 'Saved on this device',
          description: 'Mmails applies this change when you are back online.',
          tone: 'info',
        });
        void refreshPending();
      }
    },
    [accountId, refreshPending, toast],
  );

  const runThreadAction = async (
    thread: Thread,
    action: () => Promise<unknown>,
    success: string,
    undo?: () => Promise<unknown>,
  ) => {
    try {
      await action();
      toast({
        title: success,
        tone: 'success',
        action: undo
          ? {
              label: 'Undo',
              onClick: () => {
                void undo().then(refreshList);
              },
            }
          : undefined,
      });
      refreshList();
      if (threadId === thread.id && !success.toLowerCase().includes('star')) {
        if (success.includes('archived') || success.includes('trash')) navigate('/');
      }
    } catch (caught) {
      toast({ title: 'Action failed', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    }
  };

  const menuActions = useMemo<MenuAction[]>(() => {
    if (!menuFor) return [];
    const unread = menuFor.unreadCount > 0;
    return [
      {
        label: unread ? 'Mark as read' : 'Mark as unread',
        icon: unread ? <MailOpen size={15} /> : <Mail size={15} />,
        onSelect: () => void runThreadAction(menuFor, () => flag(menuFor, 'read', !unread), unread ? 'Marked as read' : 'Marked as unread'),
      },
      {
        label: menuFor.isArchived ? 'Move to inbox' : 'Archive',
        icon: <Archive size={15} />,
        onSelect: () =>
          void runThreadAction(
            menuFor,
            () => flag(menuFor, 'archive', !menuFor.isArchived),
            menuFor.isArchived ? 'Moved to inbox' : 'Conversation archived',
            () => flag(menuFor, 'archive', menuFor.isArchived),
          ),
      },
      {
        label: menuFor.isStarred ? 'Remove star' : 'Add star',
        icon: <Star size={15} />,
        onSelect: () =>
          void runThreadAction(
            menuFor,
            () => flag(menuFor, 'star', !menuFor.isStarred),
            menuFor.isStarred ? 'Star removed' : 'Conversation starred',
          ),
      },
      {
        label: 'Move to category…',
        icon: <SlidersHorizontal size={15} />,
        onSelect: () => setMoveThread(menuFor),
      },
      {
        label: 'Why here?',
        icon: <ShieldCheck size={15} />,
        onSelect: () => setWhyThreadId(menuFor.id),
      },
      {
        label: 'Move to trash',
        icon: <Trash2 size={15} />,
        destructive: true,
        onSelect: () =>
          void runThreadAction(menuFor, () => flag(menuFor, 'trash', true), 'Moved to trash', () =>
            flag(menuFor, 'untrash', true),
          ),
      },
    ];
  }, [menuFor, threadId, flag]); // eslint-disable-line react-hooks/exhaustive-deps

  const stories = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ name: string | null; email: string; threadId: string }> = [];
    for (const thread of threads) {
      const email = thread.participant.email;
      if (!email || seen.has(email) || email === me?.account?.email) continue;
      seen.add(email);
      list.push({ name: thread.participant.name, email, threadId: thread.id });
      if (list.length >= 6) break;
    }
    return list;
  }, [threads, me?.account?.email]);

  const copyOtp = async (otp: RecentOtp) => {
    const ok = await copyText(otp.code);
    if (!ok) {
      toast({ title: 'Could not copy the code', tone: 'error' });
      return;
    }
    setCopiedOtp(otp.messageId);
    if (settings?.otpCopyConfirmation) {
      toast({ title: 'Code copied', tone: 'success' });
    }
    window.setTimeout(() => setCopiedOtp(null), 1800);
  };

  if (!settings || !me) return null;

  const meta = CATEGORY_META[category];
  const CategoryIcon = view === 'starred' ? Star : view === 'sent' ? Send : meta.icon;
  const pageTitle = view === 'starred' ? 'Starred' : view === 'sent' ? 'Sent' : 'Mmails';
  const unreadTotal = counts[category]?.unread ?? 0;
  const subtitle = view
    ? view === 'starred'
      ? `${threads.length} kept close`
      : 'Mail you sent'
    : unreadTotal > 0
      ? `${unreadTotal} new message${unreadTotal === 1 ? '' : 's'}`
      : 'All caught up';

  const visibleCategories = settings.categoryOrder.filter((item) => settings.categoryVisibility[item]);
  const otp = otps[0] ?? null;

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    if (!hasMore || loadingMore || autoLoad.current) return;
    const el = event.currentTarget;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 360) {
      autoLoad.current = true;
      void load({ page: page + 1, append: true });
    }
  };

  const listPane = (
    <div
      className={`relative h-full min-h-0 w-full flex-1 overflow-hidden ${threadId ? 'hidden lg:block' : 'block'} lg:m-2.5 lg:mr-0 lg:w-[400px] lg:flex-none lg:shrink-0 lg:rounded-[26px] lg:border lg:border-panel-border lg:bg-panel-soft lg:shadow-glass lg:backdrop-blur-xl`}
    >
      <PageHeader
        title={pageTitle}
        subtitle={subtitle}
        logo={!view}
        onBack={view ? () => navigate('/') : undefined}
        actions={
          <>
            {!view ? (
              <HeaderAction label="Sync now" onClick={() => void syncNow()}>
                <RefreshCw size={18} className={syncing ? 'animate-spin' : ''} aria-hidden />
              </HeaderAction>
            ) : null}
            <HeaderAction label="Search mail" onClick={() => navigate('/search')}>
              <Search size={18} aria-hidden />
            </HeaderAction>
            <HeaderAction label="Settings" onClick={() => navigate('/settings')}>
              <SettingsIcon size={18} aria-hidden />
            </HeaderAction>
          </>
        }
      />

      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="page-scroll"
      >
        <div className="space-y-2 px-2.5">
          {!online || cachedAt ? (
            <div className="card flex items-start gap-2 px-2.5 py-2 text-[0.6875rem] leading-relaxed text-ink2" role="status">
              <WifiOff size={13} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                {online
                  ? 'Showing mail saved on this device. It updates when Gmail answers.'
                  : 'You are offline. Saved conversations are readable; changes wait on this device.'}
                {cachedAt ? ` Saved ${relativeTime(cachedAt)}.` : ''}
              </span>
            </div>
          ) : null}

          {pending > 0 ? (
            <div className="card flex items-center gap-2 px-2.5 py-2 text-[0.6875rem] text-ink2" role="status">
              <span className="min-w-0 flex-1">
                {pending} change{pending === 1 ? '' : 's'} waiting to sync with Gmail.
              </span>
              <button
                type="button"
                onClick={() => void flushPending()}
                disabled={!online}
                className="min-h-9 shrink-0 rounded-full px-2.5 font-semibold text-accent hover:bg-accent-soft disabled:opacity-50"
              >
                Sync now
              </button>
            </div>
          ) : null}

          {stories.length > 0 && !view ? (
            <div className="no-scrollbar flex gap-1 overflow-x-auto px-0.5 pb-1 pt-1">
              {stories.map((story) => (
                <button
                  key={story.email}
                  type="button"
                  onClick={() => navigate(`/t/${story.threadId}?category=${category}`)}
                  className="flex w-[58px] shrink-0 flex-col items-center gap-1 rounded-[14px] px-1 py-1 text-[0.6875rem] text-ink2 transition-colors hover:bg-accent-soft"
                >
                  <Avatar name={story.name} email={story.email} size="story" />
                  <span className="w-full truncate text-center">{displayName(story.name, story.email).split(' ')[0]}</span>
                </button>
              ))}
            </div>
          ) : null}

          {otp && !view ? (
            <div className="card flex items-center gap-2.5 px-2.5 py-2">
              <button
                type="button"
                onClick={() => navigate(`/t/${otp.threadId}?category=auth`)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-[0.6875rem] text-ink2">
                  {otp.issuer} code, {relativeTime(otp.receivedAt)}
                </span>
                <span className="otp-code mt-0.5 block text-ink">{otp.code}</span>
              </button>
              <button
                type="button"
                className="chip chip-active shrink-0"
                onClick={() => void copyOtp(otp)}
                aria-label="Copy verification code"
              >
                {copiedOtp === otp.messageId ? <Check size={13} aria-hidden /> : null}
                {copiedOtp === otp.messageId ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : null}

          {!view ? (
            <div className="no-scrollbar -mx-0.5 flex gap-1.5 overflow-x-auto px-0.5 py-0.5">
              {visibleCategories.map((item) => {
                const itemMeta = CATEGORY_META[item];
                const active = item === category;
                const unread = settings.showUnreadCounts ? counts[item]?.unread ?? 0 : 0;
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onCategory(item)}
                    className={`chip shrink-0 ${active ? 'chip-active' : ''}`}
                  >
                    {item === 'inbox' ? 'All' : itemMeta.label}
                    {unread > 0 ? <span className="chip-count">{unread > 99 ? '99+' : unread}</span> : null}
                  </button>
                );
              })}
            </div>
          ) : null}

          {loading ? (
            <ConversationSkeleton rows={7} />
          ) : error ? (
            <div className="card">
              <ErrorState message={error} onRetry={() => void load()} />
            </div>
          ) : threads.length === 0 ? (
            <div className="card">
              <EmptyState
                title={
                  view === 'starred'
                    ? 'No starred conversations'
                    : view === 'sent'
                      ? 'No sent mail yet'
                      : `No mail in ${meta.label}`
                }
                description={
                  view === 'starred'
                    ? 'Star a conversation from the list or the reader to keep it here.'
                    : view === 'sent'
                      ? 'Mail you send from Mmails appears here after the next sync.'
                      : category === 'auth'
                        ? 'Verification codes, sign-in alerts and password resets land here automatically.'
                        : category === 'github'
                          ? 'GitHub notifications that are not security related appear here.'
                          : `Nothing matches ${meta.label} right now. New mail is sorted automatically.`
                }
                icon={<CategoryIcon size={22} aria-hidden />}
                action={
                  view
                    ? { label: 'View Inbox', onClick: () => onCategory('inbox') }
                    : category === 'inbox'
                      ? { label: 'Sync now', onClick: () => void syncNow(), icon: <RefreshCw size={15} /> }
                      : { label: 'View Inbox', onClick: () => onCategory('inbox') }
                }
                secondary={{ label: 'Review rules', onClick: () => navigate('/rules') }}
              />
            </div>
          ) : (
            <div
              ref={listRef}
              className="card relative"
              style={{ height: virtual.totalHeight + 8, ['--list-row-height' as string]: `${rowHeight}px` }}
            >
              {visibleThreads.map((thread, offset) => {
                const index = virtual.start + offset;
                const previous = index > 0 ? threads[index - 1] : null;
                const grouped =
                  Boolean(settings.senderGrouping) &&
                  Boolean(previous) &&
                  previous?.participant.email === thread.participant.email &&
                  Boolean(thread.participant.email);
                return (
                  <div
                    key={thread.id}
                    className="absolute inset-x-1"
                    style={{ top: 4 + index * rowHeight, height: rowHeight }}
                  >
                    <ConversationRow
                      thread={thread}
                      active={thread.id === threadId}
                      height={rowHeight}
                      grouped={grouped}
                      onClick={() =>
                        view
                          ? navigate(`/t/${thread.id}`, { state: { from: `/${view}` } })
                          : navigate(`/t/${thread.id}?category=${category}`)
                      }
                      onMenu={(position) => {
                        setMenuFor(thread);
                        setMenuPosition(position);
                      }}
                    />
                  </div>
                );
              })}
            </div>
          )}

          {!loading && threads.length > 0 ? (
            <div className="flex flex-col items-center gap-2 px-1 py-3">
              {loadingMore ? (
                <span className="inline-flex items-center gap-2 text-[0.6875rem] text-ink3">
                  <Spinner size={14} label="Loading more" /> Loading more…
                </span>
              ) : null}
              {!hasMore && !view && !syncStatus?.sync?.olderSyncExhausted ? (
                <button
                  type="button"
                  onClick={() => void loadOlder()}
                  disabled={loadingMore}
                  className="min-h-11 rounded-full px-3 text-[0.6875rem] font-medium text-accent hover:bg-accent-soft disabled:opacity-50"
                >
                  Load older mail from Gmail
                </button>
              ) : null}
              {!hasMore && (view || syncStatus?.sync?.olderSyncExhausted) ? (
                <span className="py-2 text-[0.6875rem] text-ink3">That’s everything here.</span>
              ) : null}
            </div>
          ) : null}
          <div className="h-2" aria-hidden />
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="flex h-full min-h-0">
        {listPane}
        <div className={`relative min-w-0 flex-1 ${threadId ? 'block' : 'hidden lg:block'}`}>
          {threadId ? (
            <Reader
              threadId={threadId}
              onClose={() =>
                navigate((location.state as { from?: string } | null)?.from ?? `/?category=${category}`)
              }
            />
          ) : (
            <div className="flex h-full items-center justify-center px-6 pb-16 text-center">
              <div className="panel max-w-[300px] p-6">
                <p className="text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-ink3">Mmails</p>
                <h2 className="display-type mt-2 text-[1.375rem] text-ink">Nothing open</h2>
                <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink2">
                  Choose a conversation from the list. Opening it marks it read.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      <ActionMenu
        position={menuPosition}
        actions={menuActions}
        onClose={() => {
          setMenuPosition(null);
          setMenuFor(null);
        }}
      />

      {moveThread ? (
        <MoveCategoryDialog
          open={Boolean(moveThread)}
          threadId={moveThread.id}
          currentCategory={moveThread.category}
          onClose={() => setMoveThread(null)}
          onMoved={() => refreshList()}
        />
      ) : null}

      <WhyHereDialog open={Boolean(whyThreadId)} threadId={whyThreadId} onClose={() => setWhyThreadId(null)} />
    </>
  );
}
