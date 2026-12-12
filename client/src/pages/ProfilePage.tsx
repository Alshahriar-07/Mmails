import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Info,
  LogOut,
  RefreshCw,
  Settings as SettingsIcon,
  ShieldCheck,
  SlidersHorizontal,
  Unplug,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiRequestError, oauthStartUrl } from '../lib/api';
import { relativeTime } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useMail } from '../context/MailContext';
import { useToast } from '../context/ToastContext';
import { Avatar } from '../components/Avatar';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { PageHeader, HeaderAction } from '../components/PageHeader';

export function ProfilePage() {
  const { me, logout } = useAuth();
  const { syncStatus, refreshStatus } = useMail();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [helpOpen, setHelpOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [disconnectOpen, setDisconnectOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  if (!me) return null;

  const account = me.account;
  const lastSync = syncStatus?.sync?.lastSyncCompletedAt;
  const displayEmail = account?.email ?? me.user.email;

  const syncNow = async () => {
    setSyncing(true);
    try {
      await api.sync.now();
      await refreshStatus();
      toast({ title: 'Sync complete', tone: 'success' });
    } catch (caught) {
      toast({ title: 'Sync failed', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const disconnect = async () => {
    setBusy('disconnect');
    try {
      await api.disconnect();
      await logout();
      navigate('/login?error=disconnected', { replace: true });
    } catch (caught) {
      toast({
        title: 'Could not disconnect',
        description: caught instanceof ApiRequestError ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusy(null);
    }
  };

  const deleteAccount = async () => {
    setBusy('delete');
    try {
      await api.deleteAccount();
      await logout();
      navigate('/login', { replace: true });
    } catch (caught) {
      toast({
        title: 'Could not delete account',
        description: caught instanceof ApiRequestError ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative h-full">
      <PageHeader
        title="You"
        subtitle={displayEmail}
        logo
        actions={
          <HeaderAction label="Settings" onClick={() => navigate('/settings')}>
            <SettingsIcon size={18} aria-hidden />
          </HeaderAction>
        }
      />

      <div className="page-scroll">
        <div className="mx-auto w-full max-w-2xl space-y-2.5 px-2.5">
          <section className="card overflow-hidden">
            <div
              className="relative h-24"
              style={{ backgroundImage: 'var(--wallpaper-app)', backgroundSize: 'cover', backgroundPosition: 'center' }}
              aria-hidden
            >
              <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(4,24,32,0.05),rgba(4,24,32,0.28))]" />
            </div>
            <div className="relative px-4 pb-4">
              <div className="-mt-9 mb-2 flex items-end justify-between gap-3">
                <Avatar
                  name={me.user.name}
                  email={displayEmail}
                  src={account?.avatarUrl ?? me.user.pictureUrl}
                  size="xl"
                  tone="brand"
                  className="ring-4 ring-[var(--solid-fill)]"
                />
                <span
                  className={`mb-1 inline-flex min-h-7 items-center gap-1.5 rounded-full px-2.5 text-[0.625rem] font-semibold uppercase tracking-[0.1em] ${
                    account?.status === 'connected'
                      ? 'bg-accent-soft text-accent'
                      : 'bg-[color-mix(in_srgb,var(--danger)_15%,transparent)] text-danger'
                  }`}
                >
                  {account?.status === 'connected' ? (
                    <CheckCircle2 size={11} aria-hidden />
                  ) : (
                    <AlertTriangle size={11} aria-hidden />
                  )}
                  {account?.status === 'needs_reauth' ? 'Reconnect needed' : account?.status ?? 'not connected'}
                </span>
              </div>

              <h2 className="display-type truncate text-[1.375rem] leading-tight text-ink">
                {me.user.name ?? 'Mmails user'}
              </h2>
              <p className="truncate text-[0.8125rem] text-ink2">{displayEmail}</p>
              {lastSync ? (
                <p className="mt-1 text-[0.6875rem] text-ink3">Last sync {relativeTime(lastSync)} ago</p>
              ) : null}

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void syncNow()}
                  loading={syncing}
                  disabled={account?.status !== 'connected'}
                  icon={<RefreshCw size={14} />}
                >
                  Sync now
                </Button>
                {account?.status === 'needs_reauth' ? (
                  <a href={oauthStartUrl()}>
                    <Button size="sm" variant="primary">
                      Reconnect Gmail
                    </Button>
                  </a>
                ) : null}
                <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">
                  <Button variant="ghost" size="sm" icon={<ExternalLink size={14} />}>
                    Google permissions
                  </Button>
                </a>
              </div>

              {syncStatus?.sync?.lastError ? (
                <p className="mt-3 rounded-[12px] bg-panel-soft px-3 py-2 text-[0.6875rem] leading-relaxed text-ink2">
                  Last sync note: {syncStatus.sync.lastError}
                </p>
              ) : null}
            </div>
          </section>

          <section className="grid grid-cols-2 gap-2.5" aria-label="Shortcuts">
            <Shortcut
              icon={<SlidersHorizontal size={18} />}
              label="Rules"
              description="Sorting & tests"
              onClick={() => navigate('/rules')}
            />
            <Shortcut
              icon={<Bookmark size={18} />}
              label="Saved"
              description="Kept for later"
              onClick={() => navigate('/saved')}
            />
            <Shortcut
              icon={<SettingsIcon size={18} />}
              label="Settings"
              description="Look, OTP, sync"
              onClick={() => navigate('/settings')}
            />
            <Shortcut
              icon={<HelpCircle size={18} />}
              label="Help"
              description="How Mmails works"
              onClick={() => setHelpOpen(true)}
            />
          </section>

          <section className="card p-4">
            <h2 className="display-type flex items-center gap-2 text-[1.0625rem] text-ink">
              <Info size={15} className="text-ink3" aria-hidden />
              About Mmails
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5 text-[0.75rem]">
              <AboutItem label="Version">{me.meta.version}</AboutItem>
              <AboutItem label="Publisher">{me.meta.publisher}</AboutItem>
              <AboutItem label="Creator">{me.meta.creator}</AboutItem>
              <AboutItem label="Gmail">
                {me.meta.googleConfigured ? 'Configured' : 'Not configured'}
              </AboutItem>
            </dl>
            <button
              type="button"
              onClick={() => setPrivacyOpen(true)}
              className="mt-3.5 inline-flex min-h-11 items-center gap-1.5 text-[0.75rem] font-medium text-accent hover:underline"
            >
              <ShieldCheck size={13} aria-hidden /> Privacy & stored data
            </button>
          </section>

          <section className="card p-4">
            <h2 className="display-type text-[1.0625rem] text-ink">Account controls</h2>
            <p className="mt-1 text-[0.75rem] leading-relaxed text-ink2">
              Disconnecting revokes Mmails&rsquo; Google access and deletes stored mail metadata. Deleting your Mmails
              account removes everything, including settings and rules.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <Button variant="secondary" size="sm" onClick={() => setDisconnectOpen(true)} icon={<Unplug size={14} />}>
                Disconnect Gmail
              </Button>
              <Button variant="danger" size="sm" onClick={() => setDeleteOpen(true)} icon={<LogOut size={14} />}>
                Delete account
              </Button>
            </div>
          </section>

          <div className="h-3" aria-hidden />
        </div>
      </div>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="Help & how Mmails works"
        footer={
          <Button variant="secondary" onClick={() => setHelpOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-4 text-[0.8125rem] leading-relaxed text-ink2">
          <div>
            <p className="font-medium text-ink">Mail is sorted automatically</p>
            <p className="mt-1">
              Confirmed Auth mail wins first, then your manual corrections, then your ordered rules, then the
              defaults (GitHub → social/updates → channels → inbox → others). Every conversation has a “Why here?”
              explanation.
            </p>
          </div>
          <div>
            <p className="font-medium text-ink">Verification codes</p>
            <p className="mt-1">
              Codes from the last few minutes appear automatically while Mmails is open. Mmails extracts them in
              memory only — never to the database, logs or notifications.
            </p>
          </div>
          <div>
            <p className="font-medium text-ink">Sending</p>
            <p className="mt-1">
              Send is held for 8 seconds so you can undo. After that Gmail delivers it. If a send times out,
              Mmails checks Gmail Sent before ever retrying.
            </p>
          </div>
          <div>
            <p className="font-medium text-ink">If something looks wrong</p>
            <p className="mt-1">
              Use “Sync now” in Settings or Home. If Gmail was disconnected or access expired, reconnect from the
              banner or this page. Errors never include tokens or message content.
            </p>
          </div>
        </div>
      </Modal>

      <Modal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        title="What Mmails stores"
        footer={
          <Button variant="secondary" onClick={() => setPrivacyOpen(false)}>
            Close
          </Button>
        }
      >
        <ul className="space-y-2 text-[0.8125rem] leading-relaxed text-ink2">
          <li>Account details: Google account ID, email, display name and avatar.</li>
          <li>Minimal message metadata: IDs, sender, recipients, subject, snippet, date, labels, category.</li>
          <li>Your settings, rules, manual corrections and saved references.</li>
          <li>Gmail OAuth tokens, AES-256-GCM encrypted at rest and never exposed to the browser.</li>
          <li className="font-medium text-ink">Not stored: full bodies, attachments, verification codes or your Google password.</li>
          <li>
            Sender logos are off by default. If you turn them on, only the sender&rsquo;s registrable domain is sent
            to DuckDuckGo to look up an icon; free-mail providers are never looked up.
          </li>
        </ul>
      </Modal>

      <Modal
        open={disconnectOpen}
        onClose={() => setDisconnectOpen(false)}
        title="Disconnect Gmail?"
        description="This signs you out and removes stored mail metadata. Your Gmail messages are untouched."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDisconnectOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={busy === 'disconnect'} onClick={() => void disconnect()}>
              Disconnect
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-ink2">
          You can reconnect any time with “Continue with Google”. Mmails will request access again.
        </p>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => {
          setDeleteOpen(false);
          setConfirmText('');
        }}
        title="Delete your Mmails account?"
        description="This permanently removes settings, rules, saved items and stored mail metadata. Gmail is not deleted."
        footer={
          <>
            <Button
              variant="ghost"
              onClick={() => {
                setDeleteOpen(false);
                setConfirmText('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={confirmText !== 'DELETE'}
              loading={busy === 'delete'}
              onClick={() => void deleteAccount()}
            >
              Delete everything
            </Button>
          </>
        }
      >
        <label className="block space-y-2 text-sm text-ink2">
          <span>Type DELETE to confirm.</span>
          <input
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            className="field"
            placeholder="DELETE"
            aria-label="Type DELETE to confirm"
          />
        </label>
      </Modal>
    </div>
  );
}

function AboutItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[0.625rem] uppercase tracking-[0.1em] text-ink3">{label}</dt>
      <dd className="mt-0.5 truncate text-ink">{children}</dd>
    </div>
  );
}

function Shortcut({
  icon,
  label,
  description,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  description: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card flex min-h-[86px] flex-col items-start gap-2 p-3 text-left transition-colors duration-150 hover:bg-panel-soft"
    >
      <span className="grid h-9 w-9 place-items-center rounded-[13px] bg-accent-soft text-accent">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[0.875rem] font-medium leading-tight text-ink">{label}</span>
        <span className="block truncate text-[0.6875rem] text-ink3">{description}</span>
      </span>
    </button>
  );
}
