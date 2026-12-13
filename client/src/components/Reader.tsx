import {
  Archive,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  Forward,
  ImageOff,
  Mail,
  MailOpen,
  MoreHorizontal,
  Paperclip,
  ReplyAll,
  Search,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, ApiRequestError, type ReaderMessage, type ThreadDetail } from '../lib/api';
import { getThread, setMailboxFlag } from '../data/mail-repository';
import { CATEGORY_META } from '../lib/categories';
import { seedCompose, quoteText } from '../lib/compose-seed';
import { displayName, formatBytes, fullDateTime, snippet } from '../lib/format';
import { copyText, detectVerificationCode } from '../lib/otp';
import { useAuth } from '../context/AuthContext';
import { useMail } from '../context/MailContext';
import { useToast } from '../context/ToastContext';
import { ActionMenu, type MenuAction } from '../components/ActionMenu';
import { Avatar } from '../components/Avatar';
import { Button, IconButton } from '../components/Button';
import { Modal } from '../components/Modal';
import { EmailFrame } from '../components/EmailFrame';
import { MoveCategoryDialog } from '../components/MoveCategoryDialog';
import { WhyHereDialog } from '../components/WhyHereDialog';
import { PageHeader, HeaderAction } from '../components/PageHeader';
import { ErrorState, ReaderSkeleton } from '../components/States';

function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function clock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function isImage(mime: string): boolean {
  return mime.startsWith('image/');
}

function isVideo(mime: string): boolean {
  return mime.startsWith('video/');
}

export function Reader({ threadId, onClose }: { threadId: string; onClose?: () => void }) {
  const { me } = useAuth();
  const { refreshCounts, refreshPending } = useMail();
  const location = useLocation();
  const listReturn = (location.state as { from?: string } | null)?.from;
  const { toast } = useToast();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [allowImages, setAllowImages] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const markedRead = useRef<string | null>(null);

  const settings = me?.settings;
  const accountId = me?.account?.id ?? null;
  const myEmail = me?.account?.email ?? me?.user.email ?? '';

  const load = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!options.silent) setLoading(true);
      setError(null);
      try {
        if (!accountId) throw new Error('No connected account.');
        const result = await getThread(accountId, threadId, allowImages);
        const response = result.detail;
        setDetail(response);
        setFromCache(result.source === 'cache');

        if (response.thread.unreadCount > 0 && markedRead.current !== threadId) {
          markedRead.current = threadId;
          await setMailboxFlag(accountId, 'read', threadId, false).catch(() => undefined);
          setDetail((current) =>
            current
              ? {
                  ...current,
                  thread: { ...current.thread, unreadCount: 0 },
                  messages: current.messages.map((message) => ({ ...message, isUnread: false })),
                }
              : current,
          );
          void refreshCounts();
        }
      } catch (caught) {
        setError(caught instanceof ApiRequestError ? caught.message : 'Could not open this conversation.');
      } finally {
        setLoading(false);
      }
    },
    [accountId, threadId, allowImages, refreshCounts],
  );

  useEffect(() => {
    markedRead.current = null;
    setAllowImages(false);
    setExpanded({});
    setReplyText('');
  }, [threadId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onClose) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const goBack = useCallback(() => {
    if (onClose) onClose();
    else navigate(listReturn ?? '/');
  }, [listReturn, onClose, navigate]);

  const runAction = async (
    key: string,
    action: () => Promise<unknown>,
    success: string,
    undo?: { label: string; run: () => Promise<unknown> },
  ) => {
    setBusyAction(key);
    try {
      await action();
      toast({
        title: success,
        tone: 'success',
        action: undo ? { label: undo.label, onClick: () => void undo.run().then(() => void load({ silent: true })) } : undefined,
      });
      await load({ silent: true });
      void refreshCounts();
    } catch (caught) {
      toast({
        title: 'Action failed',
        description: caught instanceof Error ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const subject = detail?.thread.subject?.trim() || '(no subject)';
  const latest = detail?.messages[detail.messages.length - 1] ?? null;
  const categoryMeta = detail ? CATEGORY_META[detail.thread.category] : null;
  const canShowImages = settings?.remoteImages === 'ask' || settings?.remoteImages === 'allow';

  const queueFlag = useCallback(
    async (op: 'read' | 'star' | 'archive' | 'trash' | 'untrash', targetId: string, value: boolean) => {
      if (!accountId) return;
      const result = await setMailboxFlag(accountId, op, targetId, value);
      if (result.queued) void refreshPending();
    },
    [accountId, refreshPending],
  );

  const startReply = (mode: 'reply' | 'replyAll' | 'forward') => {
    if (!detail || !latest) return;
    const fromName = displayName(latest.fromName, latest.fromEmail);
    const quoted = quoteText(fromName, fullDateTime(latest.date), latest.text ?? snippet(detail.thread.snippet, ''));
    const myEmailAddress = myEmail;

    if (mode === 'forward') {
      seedCompose({
        mode,
        to: [],
        cc: [],
        bcc: [],
        subject: subject.toLowerCase().startsWith('fwd:') ? subject : `Fwd: ${subject}`,
        body: `\n\n---------- Forwarded message ----------\nFrom: ${fromName} <${latest.fromEmail ?? ''}>\nDate: ${fullDateTime(
          latest.date,
        )}\nSubject: ${latest.subject ?? subject}\n\n${latest.text ?? ''}`,
        references: latest.references,
      });
    } else {
      const cc =
        mode === 'replyAll'
          ? Array.from(
              new Set(
                [...latest.to, ...latest.cc].filter(
                  (address) => address && address !== myEmailAddress && address !== latest.fromEmail,
                ),
              ),
            )
          : [];
      seedCompose({
        mode,
        to: latest.fromEmail ? [latest.fromEmail] : [],
        cc,
        bcc: [],
        subject: subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject}`,
        body: quoted,
        threadId: detail.thread.gmailThreadId,
        inReplyTo: latest.messageIdHeader,
        references: latest.references,
      });
    }
    navigate('/compose');
  };

  const openAttachmentCompose = () => {
    if (!detail || !latest) return;
    seedCompose({
      mode: 'reply',
      to: latest.fromEmail ? [latest.fromEmail] : [],
      cc: [],
      bcc: [],
      subject: subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject}`,
      body: '',
      threadId: detail.thread.gmailThreadId,
      inReplyTo: latest.messageIdHeader,
      references: latest.references,
    });
    navigate('/compose');
  };

  const sendInline = async () => {
    if (!detail || !latest || !replyText.trim() || sending) return;
    const toAddress = latest.fromEmail && latest.fromEmail !== myEmail ? latest.fromEmail : detail.thread.participant.email;
    if (!toAddress) {
      toast({ title: 'No recipient for this reply', tone: 'error' });
      return;
    }
    setSending(true);
    try {
      await api.send({
        to: [toAddress],
        cc: [],
        bcc: [],
        subject: subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject}`,
        body: replyText.trim(),
        attachments: [],
        threadId: detail.thread.gmailThreadId,
        inReplyTo: latest.messageIdHeader,
        references: latest.references,
        idempotencyKey: crypto.randomUUID(),
      });
      setReplyText('');
      toast({ title: 'Reply sent', tone: 'success' });
      await load({ silent: true });
      void refreshCounts();
    } catch (caught) {
      toast({
        title: 'Reply not sent',
        description: caught instanceof Error ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      setSending(false);
    }
  };

  const copyCode = async (messageId: string, code: string) => {
    const ok = await copyText(code);
    if (!ok) {
      toast({ title: 'Could not copy the code', tone: 'error' });
      return;
    }
    setCopiedId(messageId);
    if (settings?.otpCopyConfirmation) toast({ title: 'Code copied', tone: 'success' });
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  const menuActions = useMemo<MenuAction[]>(() => {
    if (!detail) return [];
    const thread = detail.thread;
    return [
      {
        label: thread.unreadCount > 0 ? 'Mark as read' : 'Mark as unread',
        icon: thread.unreadCount > 0 ? <MailOpen size={15} /> : <Mail size={15} />,
        onSelect: () =>
          void runAction(
            'read',
            () => queueFlag('read', thread.id, thread.unreadCount === 0),
            thread.unreadCount > 0 ? 'Marked as read' : 'Marked as unread',
          ),
      },
      {
        label: thread.isStarred ? 'Remove star' : 'Add star',
        icon: <Star size={15} />,
        onSelect: () =>
          void runAction(
            'star',
            () => queueFlag('star', thread.id, !thread.isStarred),
            thread.isStarred ? 'Star removed' : 'Conversation starred',
          ),
      },
      {
        label: 'Reply all',
        icon: <ReplyAll size={15} />,
        onSelect: () => startReply('replyAll'),
      },
      {
        label: 'Forward',
        icon: <Forward size={15} />,
        onSelect: () => startReply('forward'),
      },
      {
        label: thread.isArchived ? 'Move to inbox' : 'Archive',
        icon: <Archive size={15} />,
        onSelect: () =>
          void runAction(
            'archive',
            () => queueFlag('archive', thread.id, !thread.isArchived),
            thread.isArchived ? 'Moved to inbox' : 'Conversation archived',
            { label: 'Undo', run: () => queueFlag('archive', thread.id, thread.isArchived) },
          ),
      },
      {
        label: 'Move to trash',
        icon: <Trash2 size={15} />,
        destructive: true,
        onSelect: () => setTrashOpen(true),
      },
      {
        label: 'Why here?',
        icon: <ShieldAlert size={15} />,
        onSelect: () => setWhyOpen(true),
      },
      {
        label: 'Open in Gmail',
        icon: <ExternalLink size={15} />,
        onSelect: () => {
          window.open(
            `https://mail.google.com/mail/u/0/#all/${encodeURIComponent(thread.gmailThreadId)}`,
            '_blank',
            'noopener,noreferrer',
          );
        },
      },
    ];
  }, [detail]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) {
    return (
      <section className="relative flex h-full flex-col overflow-hidden" aria-label="Conversation">
        <PageHeader
          title="Conversation"
          onBack={goBack}
          backLabel="Back to list"
          actions={
            <HeaderAction label="Conversation actions" onClick={() => undefined}>
              <MoreHorizontal size={19} aria-hidden />
            </HeaderAction>
          }
        />
        <div className="page-scroll page-scroll-chat">
          <ReaderSkeleton />
        </div>
      </section>
    );
  }

  if (error || !detail) {
    return (
      <section className="relative flex h-full flex-col overflow-hidden" aria-label="Conversation">
        <PageHeader title="Conversation" onBack={goBack} backLabel="Back to list" />
        <div className="page-scroll page-scroll-chat">
          <div className="panel m-3">
            <ErrorState
              title="Conversation unavailable"
              message={error ?? 'This conversation could not be loaded.'}
              onRetry={() => void load()}
            />
          </div>
        </div>
      </section>
    );
  }

  const senderName = displayName(detail.thread.participant.name, detail.thread.participant.email);
  const lastDay = detail.messages.length ? dayLabel(detail.messages[detail.messages.length - 1]!.date) : '';

  return (
    <section className="relative flex h-full flex-col overflow-hidden" aria-label="Conversation">
      <PageHeader
        title={senderName}
        subtitle={detail.thread.participant.email ?? `${detail.thread.messageCount} messages`}
        onBack={goBack}
        backLabel="Back to list"
        avatar={{
          name: detail.thread.participant.name,
          email: detail.thread.participant.email,
        }}
        actions={
          <>
            <HeaderAction label="Search mail" onClick={() => navigate('/search')}>
              <Search size={18} aria-hidden />
            </HeaderAction>
            <HeaderAction
              label="Conversation actions"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                setMenuPosition({ x: rect.right, y: rect.bottom + 4 });
              }}
            >
              <MoreHorizontal size={19} aria-hidden />
            </HeaderAction>
          </>
        }
      />

      <div className="page-scroll page-scroll-chat">
        <div className="mx-auto flex min-h-full w-full max-w-reader flex-col justify-end px-3 pb-2">
          <div className="py-2 text-center text-[0.6875rem] text-ink2">{lastDay}</div>
          {fromCache ? (
            <p className="pb-1 text-center text-[0.625rem] text-ink2" role="status">
              Saved copy on this device. New replies appear after the next sync.
            </p>
          ) : null}

          <ol className="space-y-2">
            {detail.truncated ? (
              <li className="py-1 text-center text-[0.6875rem] text-ink2">
                Showing the most recent messages in this conversation.
              </li>
            ) : null}

            {detail.messages.map((message, index) => {
              const previous = index > 0 ? detail.messages[index - 1] : null;
              const groupedWithPrevious =
                Boolean(settings?.senderGrouping) &&
                previous?.fromEmail === message.fromEmail &&
                previous !== null;
              const mine = Boolean(myEmail) && message.fromEmail?.toLowerCase() === myEmail.toLowerCase();
              const code = detectVerificationCode(message.text, message.subject);
              return (
                <ChatBubble
                  key={message.id}
                  message={message}
                  thread={detail.thread}
                  mine={mine}
                  grouped={groupedWithPrevious}
                  first={index === 0}
                  subject={subject}
                  expanded={Boolean(expanded[message.id])}
                  onToggle={() => setExpanded((current) => ({ ...current, [message.id]: !current[message.id] }))}
                  canShowImages={canShowImages}
                  imagesAllowed={detail.imagesAllowed}
                  onShowImages={() => setAllowImages(true)}
                  code={code}
                  copied={copiedId === message.id}
                  onCopyCode={() => (code ? void copyCode(message.id, code) : undefined)}
                  categoryLabel={index === detail.messages.length - 1 ? categoryMeta?.label : undefined}
                  onMoveCategory={index === detail.messages.length - 1 ? () => setMoveOpen(true) : undefined}
                />
              );
            })}
          </ol>

          {detail.thread.isStarred ? (
            <p className="pt-2 text-center text-[0.625rem] text-ink2">Starred conversation</p>
          ) : null}
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-20 flex justify-center px-2.5 pb-[calc(var(--nav-bottom)+var(--safe-bottom))]">
        <div className="glass glass-refract-nav flex h-[50px] w-full max-w-[560px] items-center gap-1 rounded-[25px] p-1">
          <IconButton label="Reply with attachment" onClick={openAttachmentCompose} className="h-[42px] w-[42px] text-ink2">
            <Paperclip size={18} aria-hidden />
          </IconButton>
          <input
            value={replyText}
            onChange={(event) => setReplyText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void sendInline();
              }
            }}
            aria-label="Reply"
            placeholder="Reply"
            className="h-full min-w-0 flex-1 bg-transparent px-1 text-[0.875rem] text-ink outline-none placeholder:text-ink2"
          />
          <button
            type="button"
            onClick={() => void sendInline()}
            disabled={!replyText.trim() || sending}
            aria-label="Send reply"
            style={{ backgroundImage: 'var(--primary-gradient)' }}
            className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-full text-white shadow-primary disabled:opacity-40"
          >
            <Send size={18} aria-hidden />
          </button>
        </div>
      </div>

      <ActionMenu position={menuPosition} actions={menuActions} onClose={() => setMenuPosition(null)} />

      <MoveCategoryDialog
        open={moveOpen}
        threadId={detail.thread.id}
        currentCategory={detail.thread.category}
        onClose={() => setMoveOpen(false)}
        onMoved={() => void load({ silent: true })}
      />

      <WhyHereDialog open={whyOpen} threadId={detail.thread.id} onClose={() => setWhyOpen(false)} />

      <Modal
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        title="Move to trash?"
        description="The conversation moves to Gmail Trash. You can restore it from Gmail for 30 days."
        footer={
          <>
            <Button variant="ghost" onClick={() => setTrashOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setTrashOpen(false);
                void runAction('trash', () => queueFlag('trash', detail.thread.id, true), 'Moved to trash', {
                  label: 'Undo',
                  run: () => queueFlag('untrash', detail.thread.id, true),
                });
                goBack();
              }}
            >
              Move to trash
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink2">“{subject}” will be removed from this category.</p>
      </Modal>
    </section>
  );
}

function ChatBubble({
  message,
  thread,
  mine,
  grouped,
  first,
  subject,
  expanded,
  onToggle,
  canShowImages,
  imagesAllowed,
  onShowImages,
  code,
  copied,
  onCopyCode,
  categoryLabel,
  onMoveCategory,
}: {
  message: ReaderMessage;
  thread: ThreadDetail['thread'];
  mine: boolean;
  grouped: boolean;
  first: boolean;
  subject: string;
  expanded: boolean;
  onToggle: () => void;
  canShowImages: boolean;
  imagesAllowed: boolean;
  onShowImages: () => void;
  code: string | null;
  copied: boolean;
  onCopyCode: () => void;
  categoryLabel?: string;
  onMoveCategory?: () => void;
}) {
  const sender = displayName(message.fromName, message.fromEmail);
  const text = message.text?.trim() ?? '';
  const hasHtml = Boolean(message.html);
  const longText = text.length > 420;
  const showExpand = hasHtml || longText;

  return (
    <li className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
      {!mine && !grouped ? (
        <span className="mb-1 ml-2 flex items-center gap-1.5 text-[0.6875rem] text-ink2">
          {sender}
          {message.isUnread ? <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden /> : null}
        </span>
      ) : null}

      <div className={`bubble ${mine ? 'bubble-me' : ''} ${expanded ? '!max-w-[94%]' : ''}`}>
        {first && subject !== '(no subject)' && !mine ? (
          <p className="mb-1 text-[0.875rem] font-semibold leading-snug">{subject}</p>
        ) : null}

        {mine ? (
          <p className="whitespace-pre-wrap text-[0.875rem] leading-relaxed">{text || 'Sent message'}</p>
        ) : (
          <>
            {!hasHtml && !text ? (
              <p className="text-[0.8125rem] italic text-ink2">This message has no displayable content.</p>
            ) : null}

            {text ? (
              <p
                className={`whitespace-pre-wrap text-[0.875rem] leading-relaxed ${
                  !expanded && longText ? 'line-clamp-6' : ''
                }`}
              >
                {text}
              </p>
            ) : null}

            {code ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[12px] border border-panel-border bg-[var(--panel-fill-soft)] px-2.5 py-2">
                <span className="otp-code text-ink">{code}</span>
                <button type="button" className="chip chip-active ml-auto" onClick={onCopyCode}>
                  {copied ? <Check size={13} aria-hidden /> : null}
                  {copied ? 'Copied' : 'Copy code'}
                </button>
              </div>
            ) : null}
          </>
        )}

        {message.hasBlockedImages && !imagesAllowed ? (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-[10px] bg-[var(--panel-fill-soft)] px-2 py-1.5 text-[0.6875rem] text-ink2">
            <ImageOff size={12} aria-hidden />
            Images blocked.
            {canShowImages ? (
              <button type="button" onClick={onShowImages} className="font-medium text-accent hover:underline">
                Show
              </button>
            ) : null}
          </div>
        ) : null}

        {message.bodyError ? (
          <p className="mt-2 text-[0.6875rem] text-ink2">The body could not be loaded from Gmail right now.</p>
        ) : null}

        {expanded && message.html ? (
          <div className="-mx-1 mt-2 overflow-hidden rounded-[12px] bg-white/90 p-1 text-[#0b2630]">
            <EmailFrame documentHtml={message.html} title={`Email from ${sender}`} />
          </div>
        ) : null}

        {message.attachments.length > 0 ? (
          <div className="mt-2 space-y-1.5 border-t border-line pt-2">
            <p className="flex items-center gap-1.5 text-[0.625rem] font-medium uppercase tracking-[0.12em] text-ink2">
              <Paperclip size={11} aria-hidden /> {message.attachments.length} attachment
              {message.attachments.length === 1 ? '' : 's'}
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {message.attachments.map((attachment) => {
                const href = api.messages.attachmentUrl(thread.id, message.gmailMessageId, attachment.attachmentId);
                if (isImage(attachment.mimeType)) {
                  return (
                    <li key={attachment.attachmentId} className="w-[calc(50%-4px)] min-w-[110px]">
                      <a href={href} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-[12px]">
                        <img
                          src={href}
                          alt={attachment.filename}
                          loading="lazy"
                          className="h-24 w-full object-cover"
                        />
                      </a>
                    </li>
                  );
                }
                if (isVideo(attachment.mimeType)) {
                  return (
                    <li key={attachment.attachmentId} className="w-full">
                      <video controls preload="metadata" className="max-h-64 w-full rounded-[12px]" src={href} />
                    </li>
                  );
                }
                return (
                  <li key={attachment.attachmentId}>
                    <a
                      href={href}
                      download
                      className="inline-flex max-w-[240px] items-center gap-2 rounded-[10px] border border-panel-border bg-[var(--panel-fill-soft)] px-2.5 py-1.5 text-[0.6875rem] text-ink2 hover:text-ink"
                    >
                      <Download size={12} className="shrink-0" aria-hidden />
                      <span className="truncate">{attachment.filename}</span>
                      <span className="shrink-0 text-ink3">{formatBytes(attachment.size)}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}

        <div className={`mt-1.5 flex items-center gap-2 text-[0.625rem] ${mine ? 'text-white/80' : 'text-ink2'}`}>
          <span>{clock(message.date)}</span>
          {message.isStarred ? <Star size={10} className="fill-current text-warning" aria-hidden /> : null}
          {message.cc.length > 0 ? (
            <span className="inline-flex items-center gap-1" title={`Cc: ${message.cc.join(', ')}`}>
              <Users size={10} aria-hidden /> cc
            </span>
          ) : null}
          {showExpand ? (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={expanded}
              className={`ml-auto inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[0.625rem] font-medium ${
                mine ? 'text-white/90 hover:bg-white/15' : 'text-accent hover:bg-accent-soft'
              }`}
            >
              {expanded ? 'Hide full message' : 'Full message'}
              <ChevronDown size={11} className={expanded ? 'rotate-180' : ''} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      {categoryLabel && onMoveCategory ? (
        <button
          type="button"
          onClick={onMoveCategory}
          className="mt-1 inline-flex min-h-8 items-center gap-1 rounded-full px-2 text-[0.625rem] text-ink2 hover:bg-accent-soft hover:text-ink"
        >
          <CategoryMetaIcon label={categoryLabel} />
          {categoryLabel}
        </button>
      ) : null}
    </li>
  );
}

function CategoryMetaIcon({ label }: { label: string }) {
  return <ShieldAlert size={10} aria-label={label} />;
}

export function ReaderExternalLink() {
  return <ExternalLink size={14} aria-hidden />;
}
