import { MoreHorizontal, Paperclip, Star } from 'lucide-react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { Thread } from '../lib/api';
import { displayName, relativeTime, snippet } from '../lib/format';
import { Avatar } from './Avatar';

export function ConversationRow({
  thread,
  active,
  grouped,
  height,
  onClick,
  onMenu,
}: {
  thread: Thread;
  active: boolean;
  compact?: boolean;
  grouped?: boolean;
  height?: number;
  onClick: () => void;
  onMenu?: (position: { x: number; y: number }) => void;
}) {
  const unread = thread.unreadCount > 0;
  const name = displayName(thread.participant.name, thread.participant.email);
  const subject = thread.subject?.trim() || '(no subject)';

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onClick();
    }
  };

  const openMenu = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onMenu?.({ x: event.clientX, y: event.clientY });
  };

  const openMenuFromButton = (event: MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    onMenu?.({ x: rect.right - 8, y: rect.bottom + 4 });
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      onContextMenu={openMenu}
      aria-current={active ? 'true' : undefined}
      aria-label={`${unread ? 'Unread. ' : ''}${name}. ${subject}`}
      style={height ? { height } : undefined}
      className={`conv-row group ${unread ? 'conv-row-unread' : ''}`}
    >
      <span className="shrink-0">
        {grouped ? (
          <span className="grid h-9 w-9 place-items-center">
            <span
              className="block h-1.5 w-1.5 rounded-full"
              style={{ background: unread ? 'var(--accent)' : 'var(--border-strong)' }}
              aria-hidden
            />
          </span>
        ) : (
          <Avatar name={thread.participant.name} email={thread.participant.email} size="sm" />
        )}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="conv-row-name truncate">{name}</span>
          <span className="shrink-0 text-[0.6875rem] tabular-nums text-ink3">
            {relativeTime(thread.lastMessageAt)}
          </span>
        </div>

        <div className="mt-0.5 flex items-center gap-2">
          <p className="conv-row-subject min-w-0 flex-1">{subject}</p>
          <span className="flex shrink-0 items-center gap-1.5">
            {thread.isStarred ? <Star size={11} className="fill-current text-warning" aria-label="Starred" /> : null}
            {thread.hasAttachments ? <Paperclip size={11} className="text-ink3" aria-label="Has attachment" /> : null}
            {unread ? <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden /> : null}
          </span>
        </div>

        {thread.snippet ? (
          <p className="mt-0.5 line-clamp-1 text-[0.6875rem] leading-[1.3] text-ink3">
            {snippet(thread.snippet)}
          </p>
        ) : null}
      </div>

      {onMenu ? (
        <button
          type="button"
          onClick={openMenuFromButton}
          aria-label={`Actions for ${subject}`}
          className="relative -mr-1 grid h-9 w-8 shrink-0 place-items-center rounded-full text-ink3 opacity-60 transition-opacity duration-150 before:absolute before:-inset-y-2 before:-inset-x-1.5 before:content-[''] hover:bg-accent-soft hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 max-lg:opacity-70"
        >
          <MoreHorizontal size={15} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
