import {
  Bell,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Inbox,
  PenLine,
  Search,
  Send,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Star,
  User,
} from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import type { Category, Settings } from '../lib/api';
import { CATEGORY_META } from '../lib/categories';
import { Brand, BrandMark } from './Brand';
import { Avatar } from './Avatar';

export function Sidebar({
  collapsed,
  onToggle,
  counts,
  category,
  onCategory,
  settings,
  accountEmail,
  accountName,
  avatarUrl,
}: {
  collapsed: boolean;
  onToggle: () => void;
  counts: Record<Category, { unread: number; total: number }>;
  category: Category;
  onCategory: (category: Category) => void;
  settings: Settings;
  accountEmail: string;
  accountName: string | null;
  avatarUrl: string | null;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const onMail = location.pathname === '/' || location.pathname.startsWith('/t/');
  const categories = settings.categoryOrder.filter((item) => settings.categoryVisibility[item]);

  return (
    <aside
      className={`relative z-10 m-2.5 mr-0 hidden shrink-0 flex-col overflow-hidden rounded-[26px] border border-panel-border bg-panel-soft shadow-glass backdrop-blur-xl transition-[width] duration-200 lg:flex ${
        collapsed ? 'w-[72px]' : 'w-[236px]'
      }`}
      aria-label="Sidebar"
    >
      <div className={`flex items-center px-3.5 pb-3 pt-4 ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {collapsed ? <BrandMark size={34} /> : <Brand />}
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={`icon-button h-9 w-9 ${collapsed ? 'hidden' : ''}`}
        >
          <ChevronLeft size={16} aria-hidden />
        </button>
      </div>

      {collapsed ? (
        <div className="flex justify-center pb-2">
          <button type="button" onClick={onToggle} aria-label="Expand sidebar" className="icon-button h-9 w-9">
            <ChevronRight size={16} aria-hidden />
          </button>
        </div>
      ) : null}

      <div className="px-2.5">
        <button
          type="button"
          onClick={() => navigate('/compose')}
          className={`btn-primary flex h-11 items-center justify-center gap-2 rounded-[14px] text-[0.8125rem] font-medium ${
            collapsed ? 'w-11 px-0' : 'w-full'
          }`}
          aria-label="New message"
        >
          <PenLine size={17} aria-hidden />
          {collapsed ? null : 'New message'}
        </button>
      </div>

      <nav className="thin-scrollbar mt-5 flex-1 overflow-y-auto px-2.5 pb-4" aria-label="Mailbox">
        <SidebarButton
          label="Chats"
          active={onMail && category === 'inbox'}
          collapsed={collapsed}
          icon={<Inbox size={17} />}
          onClick={() => onCategory('inbox')}
        />
        <SidebarLink to="/starred" label="Starred" icon={<Star size={17} />} collapsed={collapsed} />
        <SidebarLink to="/sent" label="Sent" icon={<Send size={17} />} collapsed={collapsed} />
        <SidebarLink to="/saved" label="Saved" icon={<Bookmark size={17} />} collapsed={collapsed} />
        <SidebarLink to="/updates" label="Updates" icon={<Bell size={17} />} collapsed={collapsed} />
        <SidebarLink to="/search" label="Search" icon={<Search size={17} />} collapsed={collapsed} />

        {collapsed ? null : (
          <p className="mb-1.5 mt-6 px-2.5 text-[0.625rem] font-semibold uppercase tracking-[0.14em] text-ink3">
            Categories
          </p>
        )}
        <div className="mt-2 space-y-0.5">
          {categories.map((item) => {
            const meta = CATEGORY_META[item];
            const Icon = meta.icon;
            const active = onMail && item === category;
            const unread = settings.showUnreadCounts ? counts[item]?.unread ?? 0 : 0;
            return (
              <button
                key={item}
                type="button"
                onClick={() => onCategory(item)}
                aria-current={active ? 'page' : undefined}
                title={collapsed ? meta.label : undefined}
                className={`flex min-h-11 w-full items-center rounded-[12px] text-[0.8125rem] transition-colors duration-150 ${
                  collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
                } ${active ? 'bg-accent-soft font-medium text-ink' : 'text-ink2 hover:bg-accent-soft hover:text-ink'}`}
              >
                <Icon size={16} aria-hidden />
                {collapsed ? null : (
                  <>
                    <span className="flex-1 text-left">{meta.label}</span>
                    {unread > 0 ? (
                      <span className="chip-count text-ink3">{unread > 99 ? '99+' : unread}</span>
                    ) : null}
                  </>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="border-t border-line p-2.5">
        <SidebarLink to="/settings" label="Settings" icon={<SettingsIcon size={17} />} collapsed={collapsed} />
        <SidebarLink to="/rules" label="Rules" icon={<SlidersHorizontal size={17} />} collapsed={collapsed} />
        <NavLink
          to="/profile"
          className={({ isActive }) =>
            `mt-1 flex min-h-12 items-center rounded-[14px] transition-colors duration-150 ${
              collapsed ? 'justify-center px-0' : 'gap-2.5 px-2'
            } ${isActive ? 'bg-accent-soft' : 'hover:bg-accent-soft'}`
          }
          title={accountEmail}
        >
          <Avatar name={accountName} email={accountEmail} src={avatarUrl} size="sm" />
          {collapsed ? null : (
            <span className="min-w-0">
              <span className="block truncate text-[0.8125rem] font-medium text-ink">{accountName ?? 'Your account'}</span>
              <span className="block truncate text-[0.6875rem] text-ink3">{accountEmail}</span>
            </span>
          )}
        </NavLink>
      </div>
    </aside>
  );
}

function SidebarLink({
  to,
  label,
  icon,
  collapsed,
  end,
}: {
  to: string;
  label: string;
  icon: React.ReactNode;
  collapsed: boolean;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      title={collapsed ? label : undefined}
      className={({ isActive }) =>
        `flex min-h-11 items-center rounded-[12px] text-[0.8125rem] transition-colors duration-150 ${
          collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
        } ${isActive ? 'bg-accent-soft font-medium text-ink' : 'text-ink2 hover:bg-accent-soft hover:text-ink'}`
      }
    >
      {icon}
      {collapsed ? null : label}
    </NavLink>
  );
}

function SidebarButton({
  label,
  active,
  collapsed,
  icon,
  onClick,
}: {
  label: string;
  active: boolean;
  collapsed: boolean;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? label : undefined}
      className={`flex min-h-11 w-full items-center rounded-[12px] text-[0.8125rem] transition-colors duration-150 ${
        collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'
      } ${active ? 'bg-accent-soft font-medium text-ink' : 'text-ink2 hover:bg-accent-soft hover:text-ink'}`}
    >
      {icon}
      {collapsed ? null : <span className="flex-1 text-left">{label}</span>}
    </button>
  );
}

export function ProfileShortcutIcon() {
  return <User size={16} aria-hidden />;
}
