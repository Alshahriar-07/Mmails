import { AlertTriangle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, ApiRequestError, type Category } from '../lib/api';
import { CATEGORY_META, CATEGORY_ORDER } from '../lib/categories';
import { useToast } from '../context/ToastContext';
import { Button } from './Button';
import { Modal } from './Modal';
import { SegmentedControl, Switch } from './Controls';

type Scope = 'thread' | 'message' | 'sender' | 'domain';

export function MoveCategoryDialog({
  open,
  threadId,
  currentCategory,
  gmailMessageId,
  onClose,
  onMoved,
}: {
  open: boolean;
  threadId: string;
  currentCategory: Category;
  gmailMessageId?: string;
  onClose: () => void;
  onMoved: (threadId: string, category: Category) => void;
}) {
  const { toast } = useToast();
  const [target, setTarget] = useState<Category>(currentCategory);
  const [scope, setScope] = useState<Scope>('thread');
  const [applyToExisting, setApplyToExisting] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTarget(currentCategory === 'inbox' ? 'auth' : 'inbox');
      setScope('thread');
      setApplyToExisting(true);
      setWarning(null);
      setError(null);
    }
  }, [open, currentCategory]);

  const submit = async (acknowledgeSecurity: boolean) => {
    setSaving(true);
    setError(null);
    try {
      const result = await api.categories.move({
        threadId,
        category: target,
        scope,
        gmailMessageId,
        acknowledgeSecurity,
        applyToExistingMail: (scope === 'sender' || scope === 'domain') && applyToExisting,
      });
      onMoved(threadId, result.category);
      onClose();
      toast({
        title: `Moved to ${CATEGORY_META[result.category].label}`,
        description:
          scope === 'sender'
            ? 'A sender rule now keeps future mail here.'
            : scope === 'domain'
              ? 'A domain rule now keeps future mail here.'
              : undefined,
        tone: 'success',
        action: {
          label: 'Undo',
          onClick: () => {
            void api.categories
              .undo(result.overrideId)
              .then(() => {
                onMoved(threadId, currentCategory);
                toast({ title: 'Move undone', tone: 'info' });
              })
              .catch((caught: unknown) =>
                toast({
                  title: 'Could not undo',
                  description: caught instanceof Error ? caught.message : undefined,
                  tone: 'error',
                }),
              );
          },
        },
      });
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.securityWarning && !acknowledgeSecurity) {
        setWarning(caught.message);
      } else {
        setError(caught instanceof Error ? caught.message : 'Could not move this conversation.');
      }
    } finally {
      setSaving(false);
    }
  };

  const scopeOptions: Array<{ value: Scope; label: string }> = [
    { value: 'thread', label: 'Conversation' },
    ...(gmailMessageId ? [{ value: 'message' as Scope, label: 'This message' }] : []),
    { value: 'sender', label: 'Sender' },
    { value: 'domain', label: 'Domain' },
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Move to category"
      description="Manual moves always win over automatic classification."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => void submit(false)}
            loading={saving}
            disabled={target === currentCategory}
          >
            {warning ? 'Move anyway' : 'Move'}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {CATEGORY_ORDER.map((category) => {
          const meta = CATEGORY_META[category];
          const Icon = meta.icon;
          const active = target === category;
          return (
            <button
              key={category}
              type="button"
              onClick={() => setTarget(category)}
              aria-pressed={active}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-[13px] transition-colors duration-150 ${
                active
                  ? 'border-accent bg-accent-soft font-medium text-accent'
                  : 'border-line bg-surface text-ink2 hover:bg-surface2'
              }`}
            >
              <Icon size={16} aria-hidden />
              {meta.label}
            </button>
          );
        })}
      </div>

      <div className="mt-5 space-y-3">
        <p className="text-xs font-medium uppercase tracking-wide text-ink2">Apply to</p>
        <SegmentedControl options={scopeOptions} value={scope} onChange={setScope} label="Move scope" />
        {scope === 'sender' || scope === 'domain' ? (
          <Switch
            checked={applyToExisting}
            onChange={setApplyToExisting}
            label="Apply to existing mail"
            description={
              scope === 'domain'
                ? 'Reclassify stored messages from this domain too.'
                : 'Reclassify stored messages from this sender too.'
            }
          />
        ) : null}
        {scope === 'message' ? (
          <p className="text-xs leading-relaxed text-ink3">
            Only this message changes; the conversation keeps its other messages.
          </p>
        ) : null}
      </div>

      {warning ? (
        <div className="mt-4 flex gap-2.5 rounded-xl border border-warning bg-surface2 p-3" role="alert">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-warning" aria-hidden />
          <div>
            <p className="text-xs font-medium text-ink">This looks like security mail</p>
            <p className="mt-1 text-xs leading-relaxed text-ink2">
              Moving it out of Auth hides it from the OTP experience and automatic code popups. You can still
              read it in its new category.
            </p>
          </div>
        </div>
      ) : null}

      {error ? <p className="mt-3 text-xs text-danger">{error}</p> : null}
    </Modal>
  );
}
