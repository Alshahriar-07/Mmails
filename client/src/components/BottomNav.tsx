import { Bell, Bookmark, Inbox, PenLine, User } from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';

const ITEMS = [
  { to: '/', label: 'Chats', icon: Inbox, end: true },
  { to: '/updates', label: 'Updates', icon: Bell, end: false },
  { to: '/saved', label: 'Saved', icon: Bookmark, end: false },
  { to: '/profile', label: 'You', icon: User, end: false },
] as const;

const HIDDEN_PREFIXES = ['/compose', '/t/', '/search', '/settings', '/rules'];

export function BottomNav() {
  const location = useLocation();
  if (HIDDEN_PREFIXES.some((prefix) => location.pathname.startsWith(prefix))) return null;

  return (
    <div className="bottom-chrome lg:hidden">
      <nav aria-label="Primary" className="nav-pill glass-nav glass-refract-nav">
        {ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} aria-label={label} title={label} className="nav-item">
            {({ isActive }) => (
              <>
                <Icon size={17} strokeWidth={isActive ? 2 : 1.7} aria-hidden />
                <span className={isActive ? 'inline' : 'sr-only'}>{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <NavLink to="/compose" className="nav-fab" aria-label="New message" title="New message">
        <PenLine size={19} strokeWidth={1.8} aria-hidden />
      </NavLink>
    </div>
  );
}
