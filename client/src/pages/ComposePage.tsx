import {
  Check,
  ExternalLink,
  Paperclip,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError, type ComposeAttachment, type ComposePayload } from '../lib/api';
import { queueSend, saveDraft } from '../data/mail-repository';
import { isOnline } from '../data/platform';
import { takeComposeSeed } from '../lib/compose-seed';
import { formatBytes, isValidEmail, parseRecipients } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Button, IconButton } from '../components/Button';
import { TextArea } from '../components/Controls';
import { Modal } from '../components/Modal';
import { PageHeader, HeaderAction } from '../components/PageHeader';

const UNDO_SECONDS = 8;
const BLOCKED_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'js', 'jse', 'vbs', 'vbe', 'wsf', 'wsh',
  'ps1', 'ps2', 'jar', 'sh', 'bash', 'app', 'dll', 'cpl', 'hta', 'lnk', 'reg', 'iso', 'img',
  'docm', 'xlsm', 'pptm',
]);

function readFileAsBase64(file: File): Promise<ComposeAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        data: String(reader.result ?? ''),
        size: file.size,
      });
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export function ComposePage() {
  const { me } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [seed] = useState(() => takeComposeSeed());

  const [to, setTo] = useState(seed?.to.join(', ') ?? '');
  const [cc, setCc] = useState(seed?.cc.join(', ') ?? '');
  const [bcc, setBcc] = useState(seed?.bcc.join(', ') ?? '');
  const [showCc, setShowCc] = useState(Boolean(seed?.cc.length));
  const [showBcc, setShowBcc] = useState(Boolean(seed?.bcc.length));
  const [subject, setSubject] = useState(seed?.subject ?? '');
  const [body, setBody] = useState(seed?.body ?? '');
  const [attachments, setAttachments] = useState<ComposeAttachment[]>([]);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [sendError, setSendError] = useState<ApiRequestError | Error | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [closeOpen, setCloseOpen] = useState(false);
  const [readingFiles, setReadingFiles] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  const maxAttachment = me?.meta.maxAttachmentBytes ?? 10 * 1024 * 1024;
  const account = me?.account;
  const accountId = account?.id ?? null;
  const modeLabel =
    seed?.mode === 'reply' ? 'Reply' : seed?.mode === 'replyAll' ? 'Reply all' : seed?.mode === 'forward' ? 'Forward' : 'New message';

  const dirty = Boolean(to || cc || bcc || subject || body || attachments.length > 0);
  const toList = parseRecipients(to);
  const ccList = parseRecipients(cc);
  const bccList = parseRecipients(bcc);
  const invalidRecipients = [...toList, ...ccList, ...bccList].filter((address) => !isValidEmail(address));

  const buildPayload = useCallback(
    (): ComposePayload => ({
      to: toList,
      cc: ccList,
      bcc: bccList,
      subject,
      body,
      attachments: attachments.map(({ filename, mimeType, data }) => ({ filename, mimeType, data })),
      threadId: seed?.threadId ?? null,
      inReplyTo: seed?.inReplyTo ?? null,
      references: seed?.references ?? null,
    }),
    [toList, ccList, bccList, subject, body, attachments, seed],
  );

  // Autosave to Gmail drafts. Invalid partial addresses pause saving rather than failing loudly.
  useEffect(() => {
    if (sent || !dirty || invalidRecipients.length > 0) return;
    setSaveState('idle');
    const timer = window.setTimeout(() => {
      setSaveState('saving');
      if (!accountId) {
        setSaveState('error');
        return;
      }
      saveDraft(accountId, buildPayload(), draftId)
        .then(({ draft }) => {
          setDraftId(draft.id);
          setLastSavedAt(draft.savedAt);
          setSaveState('saved');
        })
        .catch(() => setSaveState('error'));
    }, 1800);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [to, cc, bcc, subject, body, attachments, draftId, dirty, sent, invalidRecipients.length]);

  const performSend = useCallback(async () => {
    if (!account || !accountId) return;
    setSending(true);
    setSendError(null);
    const payload = buildPayload();
    const signature = JSON.stringify(payload);
    const key =
      attempt.current && attempt.current.signature === signature
        ? attempt.current.key
        : crypto.randomUUID();
    attempt.current = { signature, key };

    // Offline: keep the draft on this device and queue exactly one send with a
    // stable idempotency key, so a reconnect cannot duplicate the message.
    if (!isOnline()) {
      try {
        const saved = await saveDraft(accountId, payload, draftId);
        setDraftId(saved.draft.id);
        await queueSend(accountId, payload, key, saved.draft.serverDraftId);
        setSent(true);
        toast({
          title: 'Queued to send',
          description: 'Mmails sends this from Gmail when you are back online.',
          tone: 'info',
        });
        navigate('/', { replace: true });
      } catch (caught) {
        setSendError(caught instanceof Error ? caught : new Error('Could not queue the message.'));
      } finally {
        setSending(false);
      }
      return;
    }

    try {
      await api.send({ ...payload, idempotencyKey: key, draftId });
      setSent(true);
      toast({ title: 'Message sent', description: 'Delivered through Gmail.', tone: 'success' });
      navigate('/', { replace: true });
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.status === 0) {
        try {
          const saved = await saveDraft(accountId, payload, draftId);
          setDraftId(saved.draft.id);
          await queueSend(accountId, payload, key, saved.draft.serverDraftId);
          setSent(true);
          toast({
            title: 'Queued to send',
            description: 'The connection dropped. Mmails sends this when you are back online.',
            tone: 'info',
          });
          navigate('/', { replace: true });
          return;
        } catch {
          // Fall through to the normal error state; the draft is still on screen.
        }
      }
      setSendError(caught instanceof Error ? caught : new Error('Sending failed.'));
      toast({
        title: 'Message not sent',
        description: caught instanceof Error ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      setSending(false);
    }
  }, [account, accountId, buildPayload, draftId, navigate, toast]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      void performSend();
      return;
    }
    const timer = window.setTimeout(() => setCountdown((current) => (current === null ? null : current - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, performSend]);

  const startSend = () => {
    if (invalidRecipients.length > 0) {
      setSendError(new Error(`Check these addresses: ${invalidRecipients.join(', ')}`));
      return;
    }
    if (toList.length + ccList.length + bccList.length === 0) {
      setSendError(new Error('Add at least one recipient.'));
      return;
    }
    setSendError(null);
    setCountdown(UNDO_SECONDS);
  };

  const addFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setReadingFiles(true);
    try {
      const next: ComposeAttachment[] = [];
      let total = attachments.reduce((sum, item) => sum + item.size, 0);
      for (const file of Array.from(files)) {
        const extension = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
        if (BLOCKED_EXTENSIONS.has(extension)) {
          toast({ title: `“${file.name}” cannot be attached`, description: 'That file type is blocked for safety.', tone: 'error' });
          continue;
        }
        if (file.size > maxAttachment) {
          toast({ title: `“${file.name}” is too large`, description: `Limit is ${formatBytes(maxAttachment)}.`, tone: 'error' });
          continue;
        }
        if (total + file.size > 20 * 1024 * 1024) {
          toast({ title: 'Attachments exceed 20 MB', description: 'Remove a file before adding more.', tone: 'error' });
          break;
        }
        total += file.size;
        next.push(await readFileAsBase64(file));
      }
      if (next.length > 0) setAttachments((current) => [...current, ...next]);
    } catch (caught) {
      toast({ title: 'Attachment failed', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setReadingFiles(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const closeCompose = () => {
    if (sent || !dirty) {
      navigate('/');
      return;
    }
    setCloseOpen(true);
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCompose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, sent]);

  const discardDraft = async () => {
    setCloseOpen(false);
    if (draftId) await api.drafts.remove(draftId).catch(() => undefined);
    navigate('/');
  };

  const saveDraftNow = () => {
    if (!accountId) return;
    void saveDraft(accountId, buildPayload(), draftId)
      .then(({ draft, synced }) => {
        setDraftId(draft.id);
        setSaveState('saved');
        setLastSavedAt(draft.savedAt);
        toast({
          title: synced ? 'Draft saved' : 'Draft saved on this device',
          description: synced ? undefined : 'Gmail drafts update when you are back online.',
          tone: 'success',
        });
      })
      .catch((caught: unknown) => {
        setSaveState('error');
        toast({ title: 'Draft save failed', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
      });
  };

  const draftLabel =
    invalidRecipients.length > 0
      ? 'Finish the address to save'
      : saveState === 'saving'
        ? 'Saving draft…'
                  : saveState === 'saved'
          ? `${isOnline() ? 'Draft saved' : 'Draft saved on this device'}${lastSavedAt ? ` · ${new Date(lastSavedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''}`
          : saveState === 'error'
            ? 'Draft save failed — try again'
            : dirty
              ? 'Draft not saved yet'
              : '';

  const count = toList.length + ccList.length + bccList.length;

  return (
    <div className="relative h-full">
      <PageHeader
        title={modeLabel}
        subtitle={draftLabel || 'Undo Send holds for 8 seconds'}
        onBack={closeCompose}
        backLabel="Close compose"
        actions={
          <>
            <HeaderAction label="Save draft now" onClick={saveDraftNow}>
              <Check size={19} aria-hidden />
            </HeaderAction>
            <HeaderAction label="Close compose" onClick={closeCompose}>
              <X size={19} aria-hidden />
            </HeaderAction>
          </>
        }
      />

      <div className="page-scroll page-scroll-plain pb-[96px]">
        <div className="mx-auto w-full max-w-2xl space-y-2.5 px-2.5">
          <div className="card p-1">
            <div className="flex min-h-11 items-center gap-2 px-2.5">
              <span className="w-9 shrink-0 text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink3">From</span>
              <span className="truncate text-[0.8125rem] text-ink2">{account?.email ?? me?.user.email}</span>
            </div>

            <div className="hairline mx-2.5" />

            <div className="flex min-h-11 items-center gap-2 px-2.5">
              <label htmlFor="compose-to" className="w-9 shrink-0 text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink3">
                To
              </label>
              <input
                id="compose-to"
                value={to}
                onChange={(event) => setTo(event.target.value)}
                placeholder="name@example.com"
                autoComplete="off"
                inputMode="email"
                className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.875rem] text-ink placeholder:text-ink3 focus:outline-none"
                aria-invalid={invalidRecipients.length > 0}
              />
              <div className="flex shrink-0 items-center text-[0.6875rem] font-medium text-ink3">
                {!showCc ? (
                  <button type="button" className="min-h-11 rounded-full px-2 hover:text-ink" onClick={() => setShowCc(true)}>
                    Cc
                  </button>
                ) : null}
                {!showBcc ? (
                  <button type="button" className="min-h-11 rounded-full px-2 hover:text-ink" onClick={() => setShowBcc(true)}>
                    Bcc
                  </button>
                ) : null}
              </div>
            </div>

            {showCc ? (
              <>
                <div className="hairline mx-2.5" />
                <div className="flex min-h-11 items-center gap-2 px-2.5">
                  <label htmlFor="compose-cc" className="w-9 shrink-0 text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink3">
                    Cc
                  </label>
                  <input
                    id="compose-cc"
                    value={cc}
                    onChange={(event) => setCc(event.target.value)}
                    placeholder="name@example.com"
                    inputMode="email"
                    className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.875rem] text-ink placeholder:text-ink3 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowCc(false);
                      setCc('');
                    }}
                    aria-label="Remove Cc"
                    className="icon-button h-9 w-9"
                  >
                    <X size={14} aria-hidden />
                  </button>
                </div>
              </>
            ) : null}

            {showBcc ? (
              <>
                <div className="hairline mx-2.5" />
                <div className="flex min-h-11 items-center gap-2 px-2.5">
                  <label htmlFor="compose-bcc" className="w-9 shrink-0 text-[0.625rem] font-semibold uppercase tracking-[0.12em] text-ink3">
                    Bcc
                  </label>
                  <input
                    id="compose-bcc"
                    value={bcc}
                    onChange={(event) => setBcc(event.target.value)}
                    placeholder="name@example.com"
                    inputMode="email"
                    className="min-w-0 flex-1 bg-transparent py-2.5 text-[0.875rem] text-ink placeholder:text-ink3 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setShowBcc(false);
                      setBcc('');
                    }}
                    aria-label="Remove Bcc"
                    className="icon-button h-9 w-9"
                  >
                    <X size={14} aria-hidden />
                  </button>
                </div>
              </>
            ) : null}

            <div className="hairline mx-2.5" />

            <div className="px-2.5">
              <input
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="Subject"
                aria-label="Subject"
                className="w-full bg-transparent py-3 text-[0.9375rem] font-medium text-ink placeholder:font-normal placeholder:text-ink3 focus:outline-none"
              />
            </div>
          </div>

          {attachments.length > 0 ? (
            <div className="card flex flex-wrap gap-1.5 p-2">
              {attachments.map((attachment, index) => (
                <span
                  key={`${attachment.filename}-${index}`}
                  className="flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-line bg-panel-soft px-2.5 text-[0.6875rem] text-ink2"
                >
                  <Paperclip size={12} className="shrink-0" aria-hidden />
                  <span className="truncate">{attachment.filename}</span>
                  <span className="shrink-0 text-ink3">{formatBytes(attachment.size)}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                    aria-label={`Remove ${attachment.filename}`}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink3 hover:text-danger"
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          ) : null}

          <div className="card p-1">
            <TextArea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              placeholder="Write your message…"
              aria-label="Message body"
              className="!min-h-[46vh] resize-none !border-0 !bg-transparent px-3 py-3 text-[0.9375rem] leading-relaxed focus:!shadow-none"
            />
          </div>

          {sendError ? (
            <div className="card border-danger/40 p-3" role="alert">
              <p className="flex items-center gap-1.5 text-[0.8125rem] font-medium text-ink">
                <ShieldAlert size={14} className="text-danger" aria-hidden />
                {sendError instanceof ApiRequestError && sendError.checkSent
                  ? 'Delivery could not be confirmed'
                  : 'Message not sent'}
              </p>
              <p className="mt-1 text-[0.75rem] leading-relaxed text-ink2">{sendError.message}</p>
              {sendError instanceof ApiRequestError && sendError.checkSent ? (
                <a
                  href="https://mail.google.com/mail/u/0/#sent"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-flex items-center gap-1 text-[0.75rem] font-medium text-accent hover:underline"
                >
                  Check Gmail Sent <ExternalLink size={11} aria-hidden />
                </a>
              ) : null}
              <p className="mt-1.5 text-[0.6875rem] text-ink3">Your message is kept here and saved as a draft.</p>
            </div>
          ) : null}

          <div className="h-4" aria-hidden />
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-30 px-2.5 pb-[calc(var(--safe-bottom)+10px)] pt-2">
        <div className="glass glass-refract-nav mx-auto w-full max-w-2xl rounded-[26px] p-2">
          {countdown !== null ? (
            <div className="mb-2 flex items-center gap-2 px-1">
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-panel-soft">
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear"
                  style={{ width: `${(countdown / UNDO_SECONDS) * 100}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => setCountdown(null)}
                className="min-h-9 rounded-full px-2.5 text-[0.6875rem] font-semibold text-accent hover:bg-accent-soft"
              >
                Undo
              </button>
            </div>
          ) : null}

          <div className="flex items-center gap-1.5">
            <input
              ref={fileInput}
              type="file"
              multiple
              className="sr-only"
              onChange={(event) => void addFiles(event.target.files)}
              aria-label="Attach files"
            />
            <IconButton
              label="Attach files"
              onClick={() => fileInput.current?.click()}
              disabled={readingFiles || sending}
            >
              <Paperclip size={19} aria-hidden />
            </IconButton>

            <p className="min-w-0 flex-1 truncate px-1 text-[0.6875rem] text-ink2">
              {invalidRecipients.length > 0
                ? `Check: ${invalidRecipients.slice(0, 2).join(', ')}`
                : count > 0
                  ? `${count} recipient${count === 1 ? '' : 's'} · held 8s to undo`
                  : 'Add a recipient to send'}
            </p>

            <Button
              onClick={startSend}
              loading={sending || countdown !== null}
              disabled={sending || countdown !== null || count === 0}
              icon={<Send size={16} />}
              className="min-w-[92px] shrink-0"
            >
              {countdown !== null ? `${countdown}s` : 'Send'}
            </Button>
          </div>
        </div>
      </div>

      <Modal
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        title="Keep this draft?"
        description="Drafts are saved in Gmail and can be reopened later."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCloseOpen(false)}>
              Keep editing
            </Button>
            <Button variant="secondary" onClick={() => navigate('/')}>
              Keep draft
            </Button>
            <Button variant="danger" onClick={() => void discardDraft()} icon={<Trash2 size={15} />}>
              Discard
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink2">
          {saveState === 'error'
            ? 'The last draft save failed. Keeping the draft may lose recent edits — discard is permanent.'
            : 'You can close now and the draft stays in Gmail. Discarding permanently deletes it.'}
        </p>
      </Modal>
    </div>
  );
}
