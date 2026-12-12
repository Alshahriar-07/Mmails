import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from './Button';

export function Spinner({ size = 18, label = 'Loading' }: { size?: number; label?: string }) {
  return (
    <span role="status" aria-label={label} className="inline-flex">
      <span
        className="animate-spin rounded-full border-2 border-current border-t-transparent text-accent"
        style={{ width: size, height: size }}
      />
    </span>
  );
}

export function ConversationSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card mx-0 space-y-0.5 p-1" aria-hidden>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex min-h-[72px] items-center gap-3 px-2.5 py-2">
          <div className="skeleton h-9 w-9 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-4">
              <div className="skeleton h-3 w-28" />
              <div className="skeleton h-2.5 w-10" />
            </div>
            <div className="skeleton h-3 w-3/5" />
            <div className="skeleton h-2.5 w-4/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReaderSkeleton() {
  return (
    <div className="mx-auto w-full max-w-reader space-y-4 p-5" aria-hidden>
      <div className="ml-auto h-16 w-3/5 animate-pulse rounded-[17px] bg-panel" />
      <div className="h-24 w-4/5 animate-pulse rounded-[17px] bg-panel" />
      <div className="ml-auto h-12 w-2/5 animate-pulse rounded-[17px] bg-panel" />
      <div className="h-32 w-3/4 animate-pulse rounded-[17px] bg-panel" />
    </div>
  );
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  secondary,
}: {
  title: string;
  description: string;
  icon?: ReactNode;
  action?: { label: string; onClick: () => void; icon?: ReactNode };
  secondary?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-full border border-panel-border bg-panel text-ink2">
        {icon ?? <Inbox size={22} aria-hidden />}
      </div>
      <h2 className="display-type text-[1.3125rem] text-ink">{title}</h2>
      <p className="mt-1.5 max-w-sm text-[0.8125rem] leading-relaxed text-ink2">{description}</p>
      {action || secondary ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {action ? (
            <Button variant="primary" onClick={action.onClick} icon={action.icon}>
              {action.label}
            </Button>
          ) : null}
          {secondary ? (
            <Button variant="ghost" onClick={secondary.onClick}>
              {secondary.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
  action,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-16 text-center" role="alert">
      <div className="mb-3 grid h-12 w-12 place-items-center rounded-full border border-panel-border bg-panel text-danger">
        <AlertCircle size={22} aria-hidden />
      </div>
      <h2 className="display-type text-[1.3125rem] text-ink">{title}</h2>
      <p className="mt-1.5 max-w-sm text-[0.8125rem] leading-relaxed text-ink2">{message}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        {onRetry ? (
          <Button variant="secondary" onClick={onRetry} icon={<RefreshCw size={15} />}>
            Try again
          </Button>
        ) : null}
        {action ? (
          <Button variant="primary" onClick={action.onClick}>
            {action.label}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
