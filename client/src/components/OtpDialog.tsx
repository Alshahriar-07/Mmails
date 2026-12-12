import { Check, Copy, KeyRound } from 'lucide-react';
import { useState } from 'react';
import type { RecentOtp } from '../lib/api';
import { relativeTime } from '../lib/format';
import { Button } from './Button';
import { Modal } from './Modal';

export function OtpDialog({
  items,
  onCopy,
  onDismiss,
  onClose,
  copyConfirmation,
}: {
  items: RecentOtp[];
  onCopy: (item: RecentOtp) => Promise<void> | void;
  onDismiss: (item: RecentOtp) => void;
  onClose: () => void;
  copyConfirmation: boolean;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (item: RecentOtp) => {
    await onCopy(item);
    if (copyConfirmation) {
      setCopiedId(item.messageId);
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  };

  return (
    <Modal
      open={items.length > 0}
      onClose={onClose}
      title="Verification codes"
      description="Recent codes stay in memory only. Mmails never saves or logs them."
      footer={
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      }
    >
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.messageId} className="rounded-[16px] border border-panel-border bg-panel-soft p-3.5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-accent-soft text-accent">
                <KeyRound size={17} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-medium text-ink">{item.issuer}</p>
                  <p className="text-[11px] text-ink3">{relativeTime(item.receivedAt)}</p>
                </div>
                {item.subject ? <p className="truncate text-xs text-ink2">{item.subject}</p> : null}
                <p
                  className="mt-2 select-all font-mono text-2xl font-semibold tracking-[0.22em] text-ink"
                  aria-label="Verification code"
                >
                  {item.code}
                </p>
                {item.expiresInMinutes ? (
                  <p className="mt-1 text-[11px] text-ink3">Code is valid for about {item.expiresInMinutes} minutes.</p>
                ) : null}
              </div>
            </div>
            <div className="mt-3 flex items-center justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => onDismiss(item)}>
                Dismiss
              </Button>
              <Button
                size="sm"
                onClick={() => void handleCopy(item)}
                icon={copiedId === item.messageId ? <Check size={15} /> : <Copy size={15} />}
              >
                {copiedId === item.messageId ? 'Copied' : 'Copy code'}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
