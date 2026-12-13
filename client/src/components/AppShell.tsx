import { AlertCircle, Clock3, WifiOff } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CATEGORY_ORDER } from '../lib/categories';
import { oauthStartUrl, type Category } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useMail } from '../context/MailContext';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { OtpWatcher } from './OtpWatcher';

function RefractionFilters() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <filter
          id="mm-refract-header"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="370"
          height="56"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href="/media/refract-header.png"
            width="370"
            height="56"
            preserveAspectRatio="none"
            result="m"
          />
          <feDisplacementMap in="SourceGraphic" in2="m" scale="36" xChannelSelector="R" yChannelSelector="G" />
        </filter>
        <filter
          id="mm-refract-nav"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          width="260"
          height="48"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href="/media/refract-nav.png"
            width="260"
            height="48"
            preserveAspectRatio="none"
            result="n"
          />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="36" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const { counts, online, pending, flushPending, flushing } = useMail();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('mmails:sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleSidebar = () => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem('mmails:sidebar-collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage failures.
      }
      return next;
    });
  };

  if (!me) return <>{children}</>;

  const paramCategory = searchParams.get('category');
  const activeCategory: Category =
    paramCategory && (CATEGORY_ORDER as string[]).includes(paramCategory)
      ? (paramCategory as Category)
      : me.settings.defaultCategory;

  const onCategory = (category: Category) => {
    if (location.pathname !== '/') {
      navigate(`/?category=${category}`);
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.set('category', category);
    setSearchParams(next, { replace: true });
  };

  const chatWallpaper = location.pathname.startsWith('/t/');

  return (
    <div className="relative flex h-[100dvh] overflow-hidden text-ink">
      <div className={`wallpaper ${chatWallpaper ? 'wallpaper-chat' : ''}`} aria-hidden />
      <RefractionFilters />

      <Sidebar
        collapsed={collapsed}
        onToggle={toggleSidebar}
        counts={counts}
        category={activeCategory}
        onCategory={onCategory}
        settings={me.settings}
        accountEmail={me.account?.email ?? me.user.email}
        accountName={me.user.name}
        avatarUrl={me.account?.avatarUrl ?? me.user.pictureUrl}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col overflow-hidden">
        {!online ? (
          <div className="flex items-center gap-2 border-b border-line bg-panel-solid px-4 py-2 text-xs text-ink2" role="status">
            <WifiOff size={14} aria-hidden />
            You are offline. Saved mail is readable and changes are held on this device.
          </div>
        ) : null}

        {pending > 0 ? (
          <div className="flex items-center gap-2 border-b border-line bg-panel-solid px-4 py-2 text-xs text-ink2" role="status">
            <Clock3 size={14} aria-hidden />
            <span className="min-w-0 flex-1 truncate">
              {pending} change{pending === 1 ? '' : 's'} waiting to sync
            </span>
            <button
              type="button"
              onClick={() => void flushPending()}
              disabled={!online || flushing}
              className="shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold text-accent hover:bg-accent-soft disabled:opacity-50"
            >
              {flushing ? 'Syncing…' : 'Sync now'}
            </button>
          </div>
        ) : null}

        {me.account?.status === 'needs_reauth' ? (
          <div className="flex flex-wrap items-center gap-2 border-b border-warning bg-panel-solid px-4 py-2.5 text-xs text-ink2">
            <AlertCircle size={14} className="text-warning" aria-hidden />
            Gmail access expired. Reconnect to keep receiving mail and verification codes.
            <a
              href={oauthStartUrl()}
              className="btn-primary ml-auto inline-flex min-h-9 items-center rounded-[12px] px-3 text-[11px] font-semibold"
            >
              Reconnect Gmail
            </a>
          </div>
        ) : null}

        <main className="relative min-h-0 flex-1 overflow-hidden">{children}</main>
        <BottomNav />
      </div>

      <OtpWatcher />
    </div>
  );
}
