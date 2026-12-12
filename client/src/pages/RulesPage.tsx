import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FlaskConical,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError, type Category, type Rule } from '../lib/api';
import { CATEGORY_META, CATEGORY_ORDER } from '../lib/categories';
import { useToast } from '../context/ToastContext';
import { Button, IconButton } from '../components/Button';
import { Modal } from '../components/Modal';
import { Field, Input, Select, Switch } from '../components/Controls';
import { EmptyState, ErrorState, ConversationSkeleton } from '../components/States';
import { PageHeader, HeaderAction } from '../components/PageHeader';

type ConditionType = Rule['conditionType'];

interface FormState {
  name: string;
  conditionType: ConditionType;
  conditionValue: string;
  targetCategory: Category;
  enabled: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  conditionType: 'sender',
  conditionValue: '',
  targetCategory: 'channels',
  enabled: true,
};

const CONDITION_LABELS: Record<ConditionType, string> = {
  sender: 'Sender (email or name)',
  domain: 'Sender domain',
  subject: 'Subject contains',
  gmail_label: 'Gmail label ID',
};

export function RulesPage() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Rule | null>(null);
  const [testResult, setTestResult] = useState<{
    sampleSize: number;
    matches: Array<{ threadId: string; subject: string | null; sender: string | null; previousCategory: Category }>;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.rules.list();
      setRules(response.rules);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Could not load rules.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setTestResult(null);
    setEditorOpen(true);
  };

  const openEdit = (rule: Rule) => {
    setEditing(rule);
    setForm({
      name: rule.name,
      conditionType: rule.conditionType,
      conditionValue: rule.conditionValue,
      targetCategory: rule.targetCategory,
      enabled: rule.enabled,
    });
    setTestResult(null);
    setEditorOpen(true);
  };

  const save = async () => {
    if (!form.name.trim() || !form.conditionValue.trim()) {
      toast({ title: 'Name and value are required', tone: 'error' });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        const response = await api.rules.update(editing.id, form);
        setRules((current) => current.map((rule) => (rule.id === editing.id ? response.rule : rule)));
        toast({ title: 'Rule updated', tone: 'success' });
      } else {
        const response = await api.rules.create(form);
        setRules((current) => [...current, response.rule]);
        toast({ title: 'Rule created', tone: 'success' });
      }
      setEditorOpen(false);
      await load();
    } catch (caught) {
      toast({ title: 'Rule not saved', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const toggleEnabled = async (rule: Rule) => {
    try {
      const response = await api.rules.update(rule.id, { enabled: !rule.enabled });
      setRules((current) => current.map((item) => (item.id === rule.id ? response.rule : item)));
    } catch (caught) {
      toast({ title: 'Could not change rule', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    }
  };

  const remove = async () => {
    if (!deleteTarget) return;
    try {
      await api.rules.remove(deleteTarget.id);
      setRules((current) => current.filter((rule) => rule.id !== deleteTarget.id));
      setDeleteTarget(null);
      toast({ title: 'Rule deleted', tone: 'success' });
    } catch (caught) {
      toast({ title: 'Could not delete rule', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    }
  };

  const move = async (rule: Rule, direction: -1 | 1) => {
    const index = rules.findIndex((item) => item.id === rule.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= rules.length) return;
    const next = [...rules];
    const current = next[index];
    const swap = next[target];
    if (!current || !swap) return;
    next[index] = swap;
    next[target] = current;
    setRules(next);
    try {
      const response = await api.rules.reorder(next.map((item) => item.id));
      setRules(response.rules);
    } catch (caught) {
      toast({ title: 'Could not reorder rules', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
      await load();
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await api.rules.test({
        conditionType: form.conditionType,
        conditionValue: form.conditionValue,
        targetCategory: form.targetCategory,
      });
      setTestResult({ sampleSize: result.sampleSize, matches: result.matches });
    } catch (caught) {
      toast({ title: 'Test failed', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setTesting(false);
    }
  };

  const applyToExisting = async (rule: Rule) => {
    try {
      const result = await api.rules.apply(rule.id);
      toast({ title: 'Rules reapplied', description: `${result.updated} conversations re-checked. Manual moves were preserved.`, tone: 'success' });
    } catch (caught) {
      toast({ title: 'Could not reapply rules', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    }
  };

  return (
    <div className="relative h-full">
      <PageHeader
        title="Rules"
        subtitle="First match wins"
        onBack={() => navigate(-1)}
        backLabel="Back"
        actions={
          <HeaderAction label="New rule" onClick={openCreate} primary>
            <Plus size={19} aria-hidden />
          </HeaderAction>
        }
      />

      <div className="page-scroll">
        <div className="mx-auto w-full max-w-2xl space-y-2.5 px-2.5">
          <div className="card flex gap-2.5 p-3">
            <ShieldAlert size={15} className="mt-0.5 shrink-0 text-warning" aria-hidden />
            <div className="min-w-0 text-[0.6875rem] leading-relaxed text-ink2">
              <p className="font-semibold text-ink">Sorting priority</p>
              <p className="mt-1">
                Confirmed Auth/OTP detection → your manual corrections → these ordered rules → defaults
                (GitHub → social/updates → channels → inbox → others). Moving likely security mail out of Auth
                always asks for confirmation.
              </p>
            </div>
          </div>

          {loading ? (
            <ConversationSkeleton rows={3} />
          ) : error ? (
            <div className="card">
              <ErrorState message={error} onRetry={() => void load()} />
            </div>
          ) : rules.length === 0 ? (
            <div className="card">
              <EmptyState
                title="No rules yet"
                description="Rules let you send a sender, domain, subject phrase or Gmail label to a category automatically. Manual moves already work without rules."
                action={{ label: 'Create a rule', onClick: openCreate, icon: <Plus size={15} /> }}
              />
            </div>
          ) : (
            <>
              <div className="card space-y-1 p-1">
                {rules.map((rule, index) => {
                  const meta = CATEGORY_META[rule.targetCategory];
                  const Icon = meta.icon;
                  return (
                    <article
                      key={rule.id}
                      className={`rounded-[14px] p-2.5 transition-colors duration-150 ${
                        rule.enabled ? '' : 'opacity-60'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[11px] bg-accent-soft text-accent">
                          <Icon size={15} aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-[0.875rem] font-medium text-ink">{rule.name}</p>
                            <span className="shrink-0 text-[0.5625rem] font-semibold uppercase tracking-[0.1em] text-ink3">
                              {rule.enabled ? 'On' : 'Off'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[0.6875rem] leading-snug text-ink2">
                            {CONDITION_LABELS[rule.conditionType]}:{' '}
                            <span className="font-medium text-ink">{rule.conditionValue}</span>
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-[0.625rem] text-ink3">
                            Moves to {meta.label}
                            <ArrowRight size={9} aria-hidden />
                          </p>
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-0.5 pl-10.5">
                        <button type="button" onClick={() => openEdit(rule)} className="rule-action">
                          <Pencil size={11} aria-hidden /> Edit
                        </button>
                        <button type="button" onClick={() => void toggleEnabled(rule)} className="rule-action">
                          {rule.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button type="button" onClick={() => void applyToExisting(rule)} className="rule-action">
                          <FlaskConical size={11} aria-hidden /> Apply
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rule)}
                          className="rule-action text-ink3 hover:text-danger"
                        >
                          <Trash2 size={11} aria-hidden /> Delete
                        </button>

                        <div className="ml-auto flex items-center">
                          <IconButton
                            label="Move rule up"
                            onClick={() => void move(rule, -1)}
                            disabled={index === 0}
                            className="!h-8 !w-8 !min-h-8 !min-w-8"
                          >
                            <ChevronUp size={14} aria-hidden />
                          </IconButton>
                          <IconButton
                            label="Move rule down"
                            onClick={() => void move(rule, 1)}
                            disabled={index === rules.length - 1}
                            className="!h-8 !w-8 !min-h-8 !min-w-8"
                          >
                            <ChevronDown size={14} aria-hidden />
                          </IconButton>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
              <p className="px-2 py-2 text-center text-[0.6875rem] leading-relaxed text-ink2">
                Rules apply to new mail. Apply to existing re-checks stored mail and keeps your manual moves.
              </p>
            </>
          )}
          <div className="h-3" aria-hidden />
        </div>
      </div>

      <Modal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        title={editing ? 'Edit rule' : 'New rule'}
        description="Rules apply to future mail. Use Test to preview matches."
        footer={
          <>
            <Button variant="ghost" onClick={() => void test()} loading={testing} icon={<FlaskConical size={14} />}>
              Test
            </Button>
            <Button variant="ghost" onClick={() => setEditorOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              {editing ? 'Save rule' : 'Create rule'}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Rule name" htmlFor="rule-name">
            <Input
              id="rule-name"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              placeholder="Newsletters to Channels"
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Condition" htmlFor="rule-condition">
              <Select
                id="rule-condition"
                value={form.conditionType}
                onChange={(event) =>
                  setForm((current) => ({ ...current, conditionType: event.target.value as ConditionType }))
                }
              >
                {(Object.keys(CONDITION_LABELS) as ConditionType[]).map((type) => (
                  <option key={type} value={type}>
                    {CONDITION_LABELS[type]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Move to" htmlFor="rule-target">
              <Select
                id="rule-target"
                value={form.targetCategory}
                onChange={(event) =>
                  setForm((current) => ({ ...current, targetCategory: event.target.value as Category }))
                }
              >
                {CATEGORY_ORDER.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_META[category].label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field
            label="Value"
            htmlFor="rule-value"
            hint={
              form.conditionType === 'gmail_label'
                ? 'A Gmail label ID, e.g. CATEGORY_PROMOTIONS'
                : form.conditionType === 'domain'
                  ? 'A domain like nytimes.com'
                  : 'Text to match, case-insensitive'
            }
          >
            <Input
              id="rule-value"
              value={form.conditionValue}
              onChange={(event) => setForm((current) => ({ ...current, conditionValue: event.target.value }))}
              placeholder={form.conditionType === 'domain' ? 'example.com' : 'value to match'}
            />
          </Field>

          <Switch
            checked={form.enabled}
            onChange={(value) => setForm((current) => ({ ...current, enabled: value }))}
            label="Enabled"
            description="Disabled rules stay saved but are skipped."
          />

          {testResult ? (
            <div className="rounded-[14px] border border-line bg-panel-soft p-3">
              <p className="text-[0.75rem] font-medium text-ink">
                Tested against {testResult.sampleSize} recent conversations
              </p>
              <p className="mt-0.5 text-[0.6875rem] text-ink2">
                {form.conditionValue.trim()
                  ? `${testResult.matches.length} match${testResult.matches.length === 1 ? '' : 'es'} in the current sample.`
                  : 'Add a value to test.'}
              </p>
              {testResult.matches.length > 0 ? (
                <ul className="mt-2 space-y-1">
                  {testResult.matches.slice(0, 5).map((match) => (
                    <li key={match.threadId} className="truncate text-[0.6875rem] text-ink2">
                      {match.sender ?? 'Unknown sender'} — {match.subject ?? '(no subject)'}
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this rule?"
        description="Existing categories stay as they are. Reapply rules or use “Why here?” to review them."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void remove()}>
              Delete rule
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink2">“{deleteTarget?.name}” will be removed.</p>
      </Modal>
    </div>
  );
}
