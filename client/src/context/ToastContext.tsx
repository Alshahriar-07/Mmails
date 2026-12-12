import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';

export type ToastTone = 'info' | 'success' | 'error';

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  action?: { label: string; onClick: () => void };
  durationMs?: number;
}

interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<{ toast: (input: ToastInput) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback(
    (input: ToastInput) => {
      const id = nextId.current++;
      setItems((current) => [...current.slice(-2), { ...input, id }]);
      const duration = input.durationMs ?? (input.action ? 7000 : 4500);
      window.setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--nav-height)+var(--nav-bottom)+var(--safe-bottom)+16px)] z-[70] flex flex-col items-center gap-2 px-3 lg:bottom-6"
        aria-live="polite"
        aria-atomic="false"
      >
        <AnimatePresence initial={false}>
          {items.map((item) => {
            const tone = item.tone ?? 'info';
            const Icon = tone === 'success' ? CheckCircle2 : tone === 'error' ? AlertTriangle : Info;
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 12, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.98 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-[18px] border border-panel-border bg-panel-solid px-4 py-3 shadow-pop backdrop-blur-xl"
                role="status"
              >
                <Icon
                  size={18}
                  className={
                    tone === 'success' ? 'mt-0.5 text-success' : tone === 'error' ? 'mt-0.5 text-danger' : 'mt-0.5 text-accent'
                  }
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{item.title}</p>
                  {item.description ? (
                    <p className="mt-0.5 text-xs leading-relaxed text-ink2">{item.description}</p>
                  ) : null}
                </div>
                {item.action ? (
                  <button
                    type="button"
                    onClick={() => {
                      item.action?.onClick();
                      dismiss(item.id);
                    }}
                    className="min-h-11 shrink-0 rounded-full px-2.5 text-xs font-semibold text-accent transition-colors duration-150 hover:bg-accent-soft"
                  >
                    {item.action.label}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  className="icon-button h-9 w-9 shrink-0"
                  aria-label="Dismiss notification"
                >
                  <X size={14} aria-hidden />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
