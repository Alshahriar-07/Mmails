import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface MenuAction {
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  destructive?: boolean;
}

export function ActionMenu({
  position,
  actions,
  onClose,
  label = 'Conversation actions',
}: {
  position: { x: number; y: number } | null;
  actions: MenuAction[];
  onClose: () => void;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!position) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (ref.current && event.target instanceof Node && !ref.current.contains(event.target)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [position, onClose]);

  if (typeof document === 'undefined') return null;

  const width = 236;
  const estimatedHeight = actions.length * 44 + 16;
  const maxLeft = Math.max(8, window.innerWidth - width - 8);
  const left = position ? Math.max(8, Math.min(position.x - width, maxLeft)) : 0;
  const top = position ? Math.max(8, Math.min(position.y, window.innerHeight - estimatedHeight - 8)) : 0;

  return createPortal(
    <AnimatePresence>
      {position ? (
        <motion.div
          ref={ref}
          role="menu"
          aria-label={label}
          initial={{ opacity: 0, scale: 0.97, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.14, ease: 'easeOut' }}
          style={{ left, top, width }}
          className="fixed z-[75] overflow-hidden rounded-[18px] border border-panel-border bg-panel-solid p-1.5 shadow-pop"
        >
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              role="menuitem"
              onClick={() => {
                action.onSelect();
                onClose();
              }}
              className={`flex min-h-11 w-full items-center gap-2.5 rounded-[12px] px-2.5 text-left text-[0.8125rem] transition-colors duration-150 ${
                action.destructive
                  ? 'text-danger hover:bg-accent-soft'
                  : 'text-ink2 hover:bg-accent-soft hover:text-ink'
              }`}
            >
              <span className="shrink-0" aria-hidden>
                {action.icon}
              </span>
              {action.label}
            </button>
          ))}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
