import {
  Archive,
  Bookmark,
  BookmarkCheck,
  Download,
  ExternalLink,
  Forward,
  Play,
  Reply,
  Rss,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  api,
  ApiRequestError,
  type Attachment,
  type ReaderMessage,
  type Thread,
  type ThreadDetail,
  type UpdateKind,
} from '../lib/api';
import { UPDATE_META } from '../lib/categories';
import { seedCompose, quoteText } from '../lib/compose-seed';
import { displayName, formatBytes, fullDateTime, relativeTime, snippet } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/Avatar';
import { PageHeader, HeaderAction } from '../components/PageHeader';
import { EmptyState, ErrorState } from '../components/States';
import { Search } from 'lucide-react';

const TABS: Array<{ value: UpdateKind | 'all'; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'social', label: 'Social' },
  { value: 'newsletters', label: 'Newsletters' },
  { value: 'promotions', label: 'Promotions' },
];

function mediaAttachments(message: ReaderMessage | null): Attachment[] {
  if (!message) return [];
  return message.attachments.filter(
    (attachment) =>
      !attachment.inline &&
      (attachment.mimeType.startsWith('image/') ||
        attachment.mimeType.startsWith('video/') ||
        attachment.mimeType === 'application/pdf') &&
      attachment.size > 12_000,
  );
}

export function UpdatesPage() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<UpdateKind | 'all'>('all');
  const [items, setItems] = useState<Thread[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.updates(tab === 'all' ? undefined : tab);
      setItems(response.items);
    } catch (caught) {
      setError(caught instanceof ApiRequestError ? caught.message : 'Could not load Updates.');
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleSave = async (thread: Thread) => {
    setBusyId(thread.id);
    try {
      const result = await api.saved.toggle(thread.id);
      setItems((current) => current.map((item) => (item.id === thread.id ? { ...item, saved: result.saved } : item)));
      toast({ title: result.saved ? 'Saved for later' : 'Removed from saved', tone: 'success' });
    } catch (caught) {
      toast({ title: 'Could not update saved items', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const archive = async (thread: Thread) => {
    setBusyId(thread.id);
    try {
      await api.messages.archive(thread.id, true);
      setItems((current) => current.filter((item) => item.id !== thread.id));
      toast({
        title: 'Archived',
        tone: 'success',
        action: {
          label: 'Undo',
          onClick: () => {
            void api.messages.archive(thread.id, false).then(() => void load());
          },
        },
      });
    } catch (caught) {
      toast({ title: 'Could not archive', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="relative h-full">
      <PageHeader
        title="Updates"
        subtitle="Launches, newsletters and posts"
        logo
        actions={
          <HeaderAction label="Search mail" onClick={() => navigate('/search')}>
            <Search size={18} aria-hidden />
          </HeaderAction>
        }
      />

      <div className="page-scroll">
        <div className="mx-auto w-full max-w-2xl px-2.5">
          <div className="no-scrollbar -mx-0.5 mb-2 flex gap-1.5 overflow-x-auto px-0.5 py-0.5">
            {TABS.map((entry) => (
              <button
                key={entry.value}
                type="button"
                onClick={() => setTab(entry.value)}
                aria-pressed={tab === entry.value}
                className={`chip shrink-0 ${tab === entry.value ? 'chip-active' : ''}`}
              >
                {entry.label}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="space-y-2" aria-hidden>
              {[0, 1, 2].map((index) => (
                <div key={index} className="panel space-y-3 p-4">
                  <div className="flex items-center gap-3">
                    <div className="skeleton h-9 w-9 rounded-full" />
                    <div className="skeleton h-3 w-32" />
                  </div>
                  <div className="skeleton h-3 w-4/5" />
                  <div className="skeleton h-40 w-full rounded-[14px]" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="panel">
              <ErrorState message={error} onRetry={() => void load()} />
            </div>
          ) : items.length === 0 ? (
            <div className="panel">
              <EmptyState
                icon={<Rss size={22} aria-hidden />}
                title="Nothing in Updates yet"
                description="When a newsletter, social notification or promotion arrives, it shows up here instead of cluttering your inbox."
                action={{ label: 'Back to Home', onClick: () => navigate('/') }}
              />
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((thread) => (
                <UpdateCard
                  key={thread.id}
                  thread={thread}
                  busy={busyId === thread.id}
                  onSave={() => void toggleSave(thread)}
                  onArchive={() => void archive(thread)}
                />
              ))}
              <p className="px-2 py-4 text-center text-[0.6875rem] leading-relaxed text-ink2">
                Only real actions are shown: open, reply, forward, save and archive. Attachments are loaded through
                Mmails, never from tracking pixels.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function UpdateCard({
  thread,
  busy,
  onSave,
  onArchive,
}: {
  thread: Thread;
  busy: boolean;
  onSave: () => void;
  onArchive: () => void;
}) {
  const { me } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const ref = useRef<HTMLElement>(null);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [visible, setVisible] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const myEmail = me?.account?.email ?? me?.user.email ?? '';

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    setLoadingDetail(true);
    api.messages
      .get(thread.id, false)
      .then((response) => {
        if (active) setDetail(response);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingDetail(false);
      });
    return () => {
      active = false;
    };
  }, [visible, thread.id]);

  const latest = detail?.messages[detail.messages.length - 1] ?? null;
  const media = mediaAttachments(latest);
  const sender = displayName(thread.participant.name, thread.participant.email);
  const open = () => navigate(`/t/${thread.id}`, { state: { from: '/updates' } });

  const compose = async (mode: 'reply' | 'forward') => {
    let current = detail;
    if (!current) {
      try {
        current = await api.messages.get(thread.id, false);
        setDetail(current);
      } catch (caught) {
        toast({
          title: 'Could not prepare that action',
          description: caught instanceof Error ? caught.message : undefined,
          tone: 'error',
        });
        return;
      }
    }
    const message = current.messages[current.messages.length - 1];
    if (!message) return;
    const subject = thread.subject?.trim() || '(no subject)';
    const fromName = displayName(message.fromName, message.fromEmail);

    if (mode === 'forward') {
      seedCompose({
        mode,
        to: [],
        cc: [],
        bcc: [],
        subject: subject.toLowerCase().startsWith('fwd:') ? subject : `Fwd: ${subject}`,
        body: `\n\n---------- Forwarded message ----------\nFrom: ${fromName} <${message.fromEmail ?? ''}>\nDate: ${fullDateTime(
          message.date,
        )}\nSubject: ${message.subject ?? subject}\n\n${message.text ?? ''}`,
        references: message.references,
      });
    } else {
      const quoted = quoteText(fromName, fullDateTime(message.date), message.text ?? snippet(thread.snippet, ''));
      seedCompose({
        mode,
        to: message.fromEmail && message.fromEmail !== myEmail ? [message.fromEmail] : [],
        cc: [],
        bcc: [],
        subject: subject.toLowerCase().startsWith('re:') ? subject : `Re: ${subject}`,
        body: quoted,
        threadId: thread.gmailThreadId,
        inReplyTo: message.messageIdHeader,
        references: message.references,
      });
    }
    navigate('/compose');
  };

  const firstImage = media.find((item) => item.mimeType.startsWith('image/'));
  const video = media.find((item) => item.mimeType.startsWith('video/'));
  const document = media.find((item) => item.mimeType === 'application/pdf');

  return (
    <article ref={ref} className="panel overflow-hidden">
      <button type="button" onClick={open} className="flex w-full items-center gap-2.5 px-3 pb-1.5 pt-2.5 text-left">
        <Avatar name={thread.participant.name} email={thread.participant.email} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.875rem] font-medium text-ink">{sender}</span>
          <span className="block text-[0.6875rem] text-ink2">
            {relativeTime(thread.lastMessageAt)}
            {thread.updateKind ? ` · ${UPDATE_META[thread.updateKind].label}` : ''}
          </span>
        </span>
        {thread.saved ? <BookmarkCheck size={15} className="text-accent" aria-label="Saved" /> : null}
      </button>

      <button type="button" onClick={open} className="block w-full px-3 text-left">
        <span className="block text-[0.9375rem] font-semibold leading-snug text-ink">
          {thread.subject?.trim() || '(no subject)'}
        </span>
        <span className="mt-0.5 line-clamp-3 block text-[0.8125rem] leading-relaxed text-ink2">
          {snippet(thread.snippet)}
        </span>
      </button>

      {loadingDetail ? (
        <div className="mx-2.5 mt-2.5 h-36 animate-pulse rounded-[14px] bg-panel-soft" aria-hidden />
      ) : firstImage && latest ? (
        <a
          href={api.messages.attachmentUrl(thread.id, latest.gmailMessageId, firstImage.attachmentId)}
          target="_blank"
          rel="noopener noreferrer"
          className="relative mx-2.5 mt-2.5 block overflow-hidden rounded-[14px]"
        >
          <img
            src={api.messages.attachmentUrl(thread.id, latest.gmailMessageId, firstImage.attachmentId)}
            alt={firstImage.filename}
            loading="lazy"
            className="h-48 w-full object-cover"
          />
          {video ? (
            <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-[0.6875rem] font-medium text-white backdrop-blur">
              <Play size={11} aria-hidden /> Video
            </span>
          ) : null}
        </a>
      ) : video && latest ? (
        <video
          controls
          preload="metadata"
          src={api.messages.attachmentUrl(thread.id, latest.gmailMessageId, video.attachmentId)}
          className="mx-2.5 mt-2.5 max-h-64 w-[calc(100%-20px)] rounded-[14px]"
        />
      ) : document && latest ? (
        <a
          href={api.messages.attachmentUrl(thread.id, latest.gmailMessageId, document.attachmentId)}
          download
          className="mx-2.5 mt-2.5 flex items-center gap-3 rounded-[14px] border border-line bg-panel-soft px-3 py-3"
        >
          <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-accent-soft text-accent">
            <Download size={17} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.8125rem] font-medium text-ink">{document.filename}</span>
            <span className="block text-[0.6875rem] text-ink2">{formatBytes(document.size)} · PDF</span>
          </span>
        </a>
      ) : null}

      <div className="mt-2 flex items-stretch justify-around border-t border-line px-1">
        <FeedAction icon={<ExternalLink size={15} />} label="Open" onClick={open} />
        <FeedAction icon={<Reply size={15} />} label="Reply" onClick={() => void compose('reply')} disabled={busy} />
        <FeedAction icon={<Forward size={15} />} label="Forward" onClick={() => void compose('forward')} disabled={busy} />
        <FeedAction
          icon={thread.saved ? <BookmarkCheck size={15} className="text-accent" /> : <Bookmark size={15} />}
          label={thread.saved ? 'Saved' : 'Save'}
          onClick={onSave}
          disabled={busy}
        />
        <FeedAction icon={<Archive size={15} />} label="Archive" onClick={onArchive} disabled={busy} />
      </div>
    </article>
  );
}

function FeedAction({
  icon,
  label,
  onClick,
  disabled,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[12px] text-[0.6875rem] font-medium text-ink2 transition-colors hover:bg-accent-soft hover:text-ink disabled:opacity-45"
    >
      {icon}
      {label}
    </button>
  );
}
