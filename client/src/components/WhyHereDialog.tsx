import { Lightbulb } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, type WhyHere } from '../lib/api';
import { CATEGORY_META } from '../lib/categories';
import { Button } from './Button';
import { Modal } from './Modal';
import { Spinner } from './States';

export function WhyHereDialog({
  open,
  threadId,
  onClose,
}: {
  open: boolean;
  threadId: string | null;
  onClose: () => void;
}) {
  const [data, setData] = useState<WhyHere | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !threadId) return;
    setData(null);
    setError(null);
    api.categories
      .why(threadId)
      .then(setData)
      .catch((caught: unknown) =>
        setError(caught instanceof Error ? caught.message : 'Could not load the explanation.'),
      );
  }, [open, threadId]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Why here?"
      description="Mmails explains every category using the same rules that sort your mail."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {!data && !error ? (
        <div className="flex items-center gap-2 py-6 text-sm text-ink2">
          <Spinner size={16} /> Checking the rules…
        </div>
      ) : null}

      {data ? (
        <div className="space-y-4 text-sm">
          <div className="flex items-center gap-2.5 rounded-[16px] border border-panel-border bg-panel-soft px-3 py-2.5">
            {(() => {
              const meta = CATEGORY_META[data.currentCategory];
              const Icon = meta.icon;
              return <Icon size={16} className="text-accent" aria-hidden />;
            })()}
            <div>
              <p className="font-medium text-ink">{CATEGORY_META[data.currentCategory].label}</p>
              <p className="text-[11px] uppercase tracking-wide text-ink3">Current category</p>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-ink2">Reason</p>
            <p className="mt-1 leading-relaxed text-ink">
              {data.reason ?? 'No explanation was recorded for this conversation.'}
            </p>
          </div>

          {data.detected ? (
            <div className="rounded-xl border border-line p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-ink2">
                <Lightbulb size={13} aria-hidden /> Automatic check
              </p>
              <p className="mt-1.5 leading-relaxed text-ink2">{data.detected.reason}</p>
              <p className="mt-1 text-xs text-ink3">
                Would sort to {CATEGORY_META[data.detected.category].label}
                {data.detected.updateKind ? ` · Updates: ${data.detected.updateKind}` : ''}
              </p>
            </div>
          ) : null}

          {data.matchedRule ? (
            <div className="rounded-xl border border-line p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-ink2">Matched rule</p>
              <p className="mt-1 text-ink">{data.matchedRule.name}</p>
              <p className="text-xs text-ink3">{data.matchedRule.condition}</p>
            </div>
          ) : null}

          {data.overrides.length > 0 ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-ink2">Your corrections</p>
              <ul className="mt-1.5 space-y-1.5">
                {data.overrides.map((override) => (
                  <li key={override.id} className="rounded-[12px] bg-panel-soft px-2.5 py-2 text-xs text-ink2">
                    {override.scope === 'message' ? 'This message' : 'This conversation'} moved to{' '}
                    <span className="font-medium text-ink">{CATEGORY_META[override.category].label}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {data.securitySensitive ? (
            <p className="rounded-[14px] border border-warning/60 bg-panel-soft p-3 text-xs leading-relaxed text-ink2">
              This message looks security related. Mmails warns before moving it out of Auth.
            </p>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
