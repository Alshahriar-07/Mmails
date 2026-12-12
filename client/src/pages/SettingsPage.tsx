import {
  Bell,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  KeyRound,
  Lock,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  api,
  type Category,
  type RemoteImagePolicy,
  type Settings,
  type ThemeMode,
} from '../lib/api';
import { CATEGORY_META, CATEGORY_ORDER } from '../lib/categories';
import { relativeTime } from '../lib/format';
import {
  clearSenderLogoCache,
  getSenderLogoPreference,
  setSenderLogoPreference,
} from '../lib/sender-logos';
import { useAuth } from '../context/AuthContext';
import { useMail } from '../context/MailContext';
import { useToast } from '../context/ToastContext';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { SegmentedControl, Select, SettingRow, Switch } from '../components/Controls';
import { PageHeader } from '../components/PageHeader';

export function SettingsPage() {
  const { me, updateSettings, logout } = useAuth();
  const { syncStatus, refreshStatus } = useMail();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [busy, setBusy] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [logosEnabled, setLogosEnabled] = useState(getSenderLogoPreference);
  const [logoConsentOpen, setLogoConsentOpen] = useState(false);

  useEffect(() => {
    const onChange = () => setLogosEnabled(getSenderLogoPreference());
    window.addEventListener('mmails:sender-logos', onChange);
    return () => window.removeEventListener('mmails:sender-logos', onChange);
  }, []);

  if (!me) return null;
  const settings = me.settings;

  const update = async (patch: Partial<Settings>, key?: string) => {
    const previous = settings;
    updateSettings({ ...settings, ...patch });
    if (key) setBusy(key);
    try {
      const response = await api.settings.update(patch);
      updateSettings(response.settings);
    } catch (caught) {
      updateSettings(previous);
      toast({
        title: 'Setting not saved',
        description: caught instanceof Error ? caught.message : undefined,
        tone: 'error',
      });
    } finally {
      if (key) setBusy(null);
    }
  };

  const moveCategory = (category: Category, direction: -1 | 1) => {
    const order = [...settings.categoryOrder];
    const index = order.indexOf(category);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    const current = order[index];
    const swap = order[target];
    if (!current || !swap) return;
    order[index] = swap;
    order[target] = current;
    void update({ categoryOrder: order }, 'order');
  };

  const toggleVisibility = (category: Category, visible: boolean) => {
    void update(
      { categoryVisibility: { ...settings.categoryVisibility, [category]: visible } },
      `visibility-${category}`,
    );
  };

  const resetAll = async () => {
    setBusy('reset');
    try {
      const response = await api.settings.reset();
      updateSettings(response.settings);
      setResetOpen(false);
      toast({ title: 'Settings reset to defaults', tone: 'success' });
    } catch (caught) {
      toast({ title: 'Could not reset settings', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    try {
      const result = await api.sync.now();
      await refreshStatus();
      toast({
        title: result.stored > 0 ? `Synced ${result.stored} message${result.stored === 1 ? '' : 's'}` : 'Already up to date',
        tone: 'success',
      });
    } catch (caught) {
      toast({ title: 'Sync failed', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    } finally {
      setSyncing(false);
    }
  };

  const requestBrowserNotifications = async (enabled: boolean) => {
    if (!enabled) {
      void update({ notificationsBrowser: false }, 'browser-notifications');
      return;
    }
    if (typeof Notification === 'undefined') {
      toast({ title: 'Notifications are not supported in this browser', tone: 'error' });
      return;
    }
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      await update({ notificationsBrowser: true }, 'browser-notifications');
      toast({ title: 'Browser notifications enabled', description: 'Codes are never included in notifications.', tone: 'success' });
    } else {
      await update({ notificationsBrowser: false }, 'browser-notifications');
      toast({ title: 'Browser notifications were not allowed', description: 'You can change this in your browser settings.', tone: 'info' });
    }
  };

  const clearLocalCache = () => {
    try {
      localStorage.removeItem('mmails:recent-searches');
      sessionStorage.removeItem('mmails:compose');
    } catch {
      // Ignore.
    }
    toast({ title: 'Local cache cleared', description: 'Recent searches and compose hand-offs were removed.', tone: 'success' });
  };

  const disconnect = async () => {
    try {
      await api.disconnect();
      await logout();
      navigate('/login?error=disconnected', { replace: true });
    } catch (caught) {
      toast({ title: 'Could not disconnect', description: caught instanceof Error ? caught.message : undefined, tone: 'error' });
    }
  };

  const enableLogos = () => {
    setSenderLogoPreference(true);
    setLogosEnabled(true);
    setLogoConsentOpen(false);
    toast({ title: 'Sender logos on', description: 'Only company domains are looked up, and only once per domain.', tone: 'success' });
  };

  const disableLogos = () => {
    setSenderLogoPreference(false);
    setLogosEnabled(false);
    toast({ title: 'Sender logos off', description: 'Letter avatars are used for every sender.', tone: 'info' });
  };

  return (
    <div className="relative h-full">
      <PageHeader title="Settings" subtitle="Saves as you go" onBack={() => navigate(-1)} backLabel="Back" />

      <div className="page-scroll">
        <div className="mx-auto w-full max-w-2xl space-y-2.5 px-2.5">
          <Section icon={<Palette size={16} />} title="Appearance" description="Theme, type and motion">
            <SettingRow title="Theme" description="System follows your device setting live.">
              <SegmentedControl<ThemeMode>
                label="Theme"
                value={settings.theme}
                onChange={(value) => void update({ theme: value }, 'theme')}
                options={[
                  { value: 'light', label: 'Light' },
                  { value: 'dark', label: 'Dark' },
                  { value: 'system', label: 'System' },
                ]}
              />
            </SettingRow>

            <SettingRow title="Text size" description="Scales the whole interface and list rows.">
              <SegmentedControl
                label="Text size"
                value={settings.textSize}
                onChange={(value) => void update({ textSize: value }, 'text-size')}
                options={[
                  { value: 'small', label: 'Small' },
                  { value: 'default', label: 'Default' },
                  { value: 'large', label: 'Large' },
                ]}
              />
            </SettingRow>

            <SettingRow title="List density" description="Comfortable gives rows more breathing room.">
              <SegmentedControl
                label="Density"
                value={settings.density}
                onChange={(value) => void update({ density: value }, 'density')}
                options={[
                  { value: 'comfortable', label: 'Comfortable' },
                  { value: 'compact', label: 'Compact' },
                ]}
              />
            </SettingRow>

            <Switch
              checked={settings.reducedMotion}
              onChange={(value) => void update({ reducedMotion: value }, 'motion')}
              label="Reduce motion"
              description="Turns off entrances and transitions on top of your system preference."
            />

            <div className="pt-1">
              <Button variant="secondary" size="sm" onClick={() => setResetOpen(true)} icon={<RotateCcw size={14} />}>
                Reset to defaults
              </Button>
            </div>
          </Section>

          <Section icon={<SlidersHorizontal size={16} />} title="Inbox" description="Defaults, page size and categories">
            <SettingRow title="Default category" description="Shown when Home opens.">
              <Select
                value={settings.defaultCategory}
                onChange={(event) => void update({ defaultCategory: event.target.value as Category }, 'default-category')}
                aria-label="Default category"
                className="w-40"
              >
                {CATEGORY_ORDER.map((category) => (
                  <option key={category} value={category}>
                    {CATEGORY_META[category].label}
                  </option>
                ))}
              </Select>
            </SettingRow>

            <SettingRow title="Conversations per page" description="Applied to lists and feeds.">
              <Select
                value={String(settings.pageSize)}
                onChange={(event) => void update({ pageSize: Number(event.target.value) }, 'page-size')}
                aria-label="Page size"
                className="w-28"
              >
                {[10, 25, 50, 100].map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </Select>
            </SettingRow>

            <Switch
              checked={settings.showUnreadCounts}
              onChange={(value) => void update({ showUnreadCounts: value }, 'unread-counts')}
              label="Show unread counts"
              description="Display unread counts in navigation and category chips."
            />

            <Switch
              checked={settings.senderGrouping}
              onChange={(value) => void update({ senderGrouping: value }, 'sender-grouping')}
              label="Group consecutive mail from the same sender"
              description="Visual only — separate Gmail conversations always stay separate."
            />

            <div className="pt-1">
              <p className="text-sm font-medium text-ink">Category order</p>
              <p className="mt-0.5 text-xs text-ink2">Order of categories in navigation.</p>
              <ul className="mt-2 space-y-1">
                {settings.categoryOrder.map((category, index) => {
                  const meta = CATEGORY_META[category];
                  const Icon = meta.icon;
                  const visible = settings.categoryVisibility[category];
                  return (
                    <li
                      key={category}
                      className="flex min-h-11 items-center gap-1.5 rounded-[12px] border border-line bg-panel-soft px-2"
                    >
                      <Icon size={15} className="text-ink2" aria-hidden />
                      <span className={`flex-1 truncate text-[0.8125rem] ${visible ? 'text-ink' : 'text-ink3'}`}>
                        {meta.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => moveCategory(category, -1)}
                        disabled={index === 0}
                        aria-label={`Move ${meta.label} up`}
                        className="icon-button h-8 w-8 disabled:opacity-30"
                      >
                        <ChevronUp size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveCategory(category, 1)}
                        disabled={index === settings.categoryOrder.length - 1}
                        aria-label={`Move ${meta.label} down`}
                        className="icon-button h-8 w-8 disabled:opacity-30"
                      >
                        <ChevronDown size={14} aria-hidden />
                      </button>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={visible}
                        aria-label={`Show ${meta.label} category`}
                        onClick={() => toggleVisibility(category, !visible)}
                        className={`relative ml-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                          visible ? 'border-transparent bg-accent' : 'border-line bg-panel'
                        }`}
                      >
                        <span
                          className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
                            visible ? 'translate-x-[22px]' : 'translate-x-[3px]'
                          }`}
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <Button
                variant="ghost"
                size="sm"
                className="mt-1"
                onClick={() => navigate('/rules')}
                icon={<ExternalLink size={12} />}
              >
                Manage category rules
              </Button>
            </div>
          </Section>

          <Section icon={<KeyRound size={16} />} title="OTP & security" description="Codes are never stored">
            <Switch
              checked={settings.otpPopupEnabled}
              onChange={(value) => void update({ otpPopupEnabled: value }, 'otp-popup')}
              label="Show recent verification codes"
              description="Opens a popup for high-confidence codes received inside the window."
            />
            <SettingRow title="Recent window" description="Only codes newer than this can pop up.">
              <Select
                value={String(settings.otpWindowMinutes)}
                onChange={(event) => void update({ otpWindowMinutes: Number(event.target.value) }, 'otp-window')}
                aria-label="OTP recent window"
                className="w-32"
              >
                {[1, 5, 10, 15, 30].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes} minute{minutes === 1 ? '' : 's'}
                  </option>
                ))}
              </Select>
            </SettingRow>
            <Switch
              checked={settings.otpCopyConfirmation}
              onChange={(value) => void update({ otpCopyConfirmation: value }, 'otp-copy')}
              label="Confirm after copying"
              description="Shows a short confirmation toast when a code is copied."
            />
            <SettingRow title="Suppress repeats for" description="After copy or dismiss, the same message stays quiet.">
              <Select
                value={String(settings.otpSuppressMinutes)}
                onChange={(event) => void update({ otpSuppressMinutes: Number(event.target.value) }, 'otp-suppress')}
                aria-label="OTP suppression window"
                className="w-32"
              >
                {[5, 15, 30, 60, 180].map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`}
                  </option>
                ))}
              </Select>
            </SettingRow>
            <p className="flex items-start gap-2 rounded-[12px] bg-panel-soft p-2.5 text-[0.6875rem] leading-relaxed text-ink2">
              <Lock size={12} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                Mmails extracts codes in memory only. They never enter the database, logs, analytics or notification
                payloads. Moving likely security mail out of Auth always asks for confirmation.
              </span>
            </p>
          </Section>

          <Section icon={<Bell size={16} />} title="Notifications" description="In-app and browser">
            <Switch
              checked={settings.notificationsInApp}
              onChange={(value) => void update({ notificationsInApp: value }, 'notifications-in-app')}
              label="In-app alerts"
              description="Brief alerts for new verification codes while Mmails is open."
            />
            <Switch
              checked={settings.notificationsBrowser}
              onChange={(value) => void requestBrowserNotifications(value)}
              label="Browser notifications"
              description="Requires explicit browser permission. Codes are never included."
            />
            <div className="pt-2">
              <p className="text-sm font-medium text-ink">Notify me about</p>
              <p className="mt-0.5 text-xs text-ink2">Auth is used for verification-code notifications today.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {settings.categoryOrder.map((category) => {
                  const active = settings.notificationsCategories.includes(category);
                  return (
                    <button
                      key={category}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        void update(
                          {
                            notificationsCategories: active
                              ? settings.notificationsCategories.filter((item) => item !== category)
                              : [...settings.notificationsCategories, category],
                          },
                          'notification-categories',
                        )
                      }
                      className={`chip ${active ? 'chip-active' : ''}`}
                    >
                      {CATEGORY_META[category].label}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[0.6875rem] text-ink3">Android push notifications arrive after the web MVP (not available yet).</p>
            </div>
            <Switch
              checked={settings.analyticsEnabled}
              onChange={() => undefined}
              label="Anonymous usage analytics"
              description="Not available in this build. Nothing is collected."
              disabled
            />
          </Section>

          <Section icon={<ShieldCheck size={16} />} title="Privacy" description="Images, sender logos, cache and access">
            <SettingRow title="Remote images in email" description="Tracking pixels are blocked by default." stacked>
              <SegmentedControl<RemoteImagePolicy>
                label="Remote images"
                value={settings.remoteImages}
                onChange={(value) => void update({ remoteImages: value }, 'remote-images')}
                options={[
                  { value: 'block', label: 'Always block' },
                  { value: 'ask', label: 'Ask per message' },
                  { value: 'allow', label: 'Load automatically' },
                ]}
              />
            </SettingRow>

            <Switch
              checked={logosEnabled}
              onChange={(value) => {
                if (value) setLogoConsentOpen(true);
                else disableLogos();
              }}
              label="Company logos for senders"
              description="Off by default. Sends only the sender’s domain to DuckDuckGo; free-mail providers and addresses are never sent."
            />
            {logosEnabled ? (
              <SettingRow title="Logo cache" description="Icons are cached in this browser for 30 days.">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    clearSenderLogoCache();
                    toast({ title: 'Sender logo cache cleared', tone: 'success' });
                  }}
                  icon={<Trash2 size={14} />}
                >
                  Clear
                </Button>
              </SettingRow>
            ) : null}

            <SettingRow title="Local cache" description="Recent searches and compose hand-offs stored in this browser.">
              <Button variant="secondary" size="sm" onClick={clearLocalCache} icon={<Trash2 size={14} />}>
                Clear
              </Button>
            </SettingRow>
            <SettingRow title="What is stored" description="Metadata and settings only. No bodies, attachments or codes.">
              <Button variant="ghost" size="sm" onClick={() => setLegalOpen(true)}>
                Read details
              </Button>
            </SettingRow>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">
                <Button variant="ghost" size="sm" icon={<ExternalLink size={14} />}>
                  Google permissions
                </Button>
              </a>
              <Button variant="danger" size="sm" onClick={() => void disconnect()}>
                Disconnect Gmail
              </Button>
            </div>
          </Section>

          <Section icon={<RefreshCw size={16} />} title="Sync" description="Gmail polling and history">
            <div className="grid grid-cols-2 gap-2.5 text-[0.8125rem]">
              <Stat label="Status" value={syncStatus?.syncing ? 'Syncing…' : syncStatus?.sync?.status ?? 'Idle'} />
              <Stat
                label="Last successful sync"
                value={
                  syncStatus?.sync?.lastSyncCompletedAt
                    ? relativeTime(syncStatus.sync.lastSyncCompletedAt)
                    : 'Not yet'
                }
              />
              <Stat label="Initial 30-day sync" value={syncStatus?.sync?.initialSyncCompletedAt ? 'Complete' : 'In progress'} />
              <Stat label="Polling interval" value={`~${Math.round(me.meta.pollIntervalMs / 1000)} seconds`} />
            </div>
            {syncStatus?.sync?.lastError ? (
              <p className="mt-2 rounded-[12px] bg-panel-soft px-3 py-2 text-[0.6875rem] leading-relaxed text-ink2">
                {syncStatus.sync.lastError}
              </p>
            ) : null}
            <Switch
              checked={settings.syncPollEnabled}
              onChange={(value) => void update({ syncPollEnabled: value }, 'sync-poll')}
              label="Background polling"
              description="Checks Gmail for new mail about every 30 seconds while your account is connected."
            />
            <div className="flex flex-wrap gap-1.5 pt-1">
              <Button variant="secondary" size="sm" onClick={() => void syncNow()} loading={syncing} icon={<RefreshCw size={14} />}>
                Sync now
              </Button>
              <Button variant="ghost" size="sm" onClick={() => navigate('/')}>
                Load older mail from Home
              </Button>
            </div>
          </Section>

          <Section icon={<Sparkles size={16} />} title="About" description="Mmails and Eagox Studio">
            <div className="grid grid-cols-2 gap-2.5 text-[0.8125rem]">
              <Stat label="Version" value={me.meta.version} />
              <Stat label="Publisher" value={me.meta.publisher} />
              <Stat label="Creator" value={me.meta.creator} />
              <Stat label="Account" value={me.account?.email ?? me.user.email} />
            </div>
            <Button variant="ghost" size="sm" className="mt-1" onClick={() => setLegalOpen(true)}>
              Privacy & terms
            </Button>
          </Section>

          <div className="h-3" aria-hidden />
        </div>
      </div>

      <Modal
        open={logoConsentOpen}
        onClose={() => setLogoConsentOpen(false)}
        title="Turn on sender logos?"
        description="This is optional and off by default."
        footer={
          <>
            <Button variant="ghost" onClick={() => setLogoConsentOpen(false)}>
              Keep letter avatars
            </Button>
            <Button onClick={enableLogos}>Turn on logos</Button>
          </>
        }
      >
        <ul className="space-y-2 text-[0.8125rem] leading-relaxed text-ink2">
          <li>
            Mmails will send the sender&rsquo;s <span className="font-medium text-ink">registrable domain</span> (for
            example, <code className="rounded bg-panel-soft px-1">github.com</code>) to DuckDuckGo&rsquo;s icon
            service to fetch a logo.
          </li>
          <li>
            Your email address, the rest of the address, subjects and message text are never sent. Free-mail domains
            such as Gmail, Outlook, Yahoo and iCloud are never looked up.
          </li>
          <li>Icons are cached in this browser for 30 days. You can turn this off and clear the cache at any time.</li>
        </ul>
      </Modal>

      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset settings?"
        description="Appearance, inbox, OTP, notification and privacy preferences return to defaults. Rules and corrections are kept."
        footer={
          <>
            <Button variant="ghost" onClick={() => setResetOpen(false)}>
              Cancel
            </Button>
            <Button loading={busy === 'reset'} onClick={() => void resetAll()}>
              Reset
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink2">The app updates immediately after resetting. Sender-logo consent is a local browser choice and is not affected.</p>
      </Modal>

      <Modal
        open={legalOpen}
        onClose={() => setLegalOpen(false)}
        title="Privacy & terms"
        footer={
          <Button variant="secondary" onClick={() => setLegalOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-3 text-[0.8125rem] leading-relaxed text-ink2">
          <p>
            Mmails is a product of {me.meta.publisher}, created by {me.meta.creator}. It connects to Gmail with
            your permission and stores only the metadata it needs to present conversations, categories, rules and
            settings.
          </p>
          <p>
            Message bodies, attachments and verification codes are not stored. OAuth tokens are encrypted at rest
            and never exposed to the browser. Disconnecting revokes the Google grant and deletes stored mail
            metadata.
          </p>
          <p>
            Sender logos are optional and off by default. When enabled, only a registrable domain is sent to
            DuckDuckGo to fetch an icon, and the result is cached locally. Turning the feature off removes access
            to that lookup and you can clear the cache.
          </p>
          <p>
            Mmails is provided as-is for personal use during this beta. Google verification and a security
            assessment are required before public launch of the restricted Gmail scopes.
          </p>
        </div>
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[0.625rem] uppercase tracking-[0.1em] text-ink3">{label}</p>
      <p className="mt-0.5 truncate text-ink">{value}</p>
    </div>
  );
}

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="card p-4">
      <header className="mb-1 flex items-start gap-2.5">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[11px] bg-accent-soft text-accent">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="display-type text-[1.0625rem] leading-tight text-ink">{title}</h2>
          <p className="mt-0.5 text-[0.6875rem] text-ink3">{description}</p>
        </div>
      </header>
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}
