import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type RecentOtp } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { OtpDialog } from './OtpDialog';

const POLL_MS = 20_000;

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    try {
      const area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function OtpWatcher() {
  const { me } = useAuth();
  const { toast } = useToast();
  const [items, setItems] = useState<RecentOtp[]>([]);
  const dismissed = useRef<Set<string>>(new Set());
  const notified = useRef<Set<string>>(new Set());
  const notifiedInApp = useRef<Set<string>>(new Set());

  const accountId = me?.account?.id ?? null;
  const settings = me?.settings;
  const enabled = Boolean(accountId) && Boolean(settings?.otpPopupEnabled);

  const load = useCallback(async () => {
    if (!enabled) {
      setItems([]);
      return;
    }
    try {
      const response = await api.otp.recent();
      const fresh = response.items.filter((item) => !dismissed.current.has(item.messageId));
      setItems(fresh);

      if (settings?.notificationsInApp) {
        for (const item of fresh) {
          if (notifiedInApp.current.has(item.messageId)) continue;
          notifiedInApp.current.add(item.messageId);
          // No code in the alert text.
          toast({
            title: `New verification code from ${item.issuer}`,
            description: 'Open the code dialog to copy it.',
            tone: 'info',
          });
        }
      }

      if (
        settings?.notificationsBrowser &&
        settings.notificationsCategories.includes('auth') &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'granted'
      ) {
        for (const item of fresh) {
          if (notified.current.has(item.messageId)) continue;
          notified.current.add(item.messageId);
          // Notification copy must never contain the code itself.
          new Notification(`New verification code from ${item.issuer}`, {
            body: 'Open Mmails to view and copy it.',
            tag: `mmails-otp-${item.messageId}`,
          });
        }
      }
    } catch {
      // Silent: the dialog simply stays hidden if polling fails.
    }
  }, [enabled, settings?.notificationsBrowser, settings?.notificationsCategories, settings?.notificationsInApp, toast]);

  useEffect(() => {
    if (!enabled) {
      setItems([]);
      return;
    }
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [enabled, load]);

  const dismiss = useCallback(
    (item: RecentOtp) => {
      dismissed.current.add(item.messageId);
      setItems((current) => current.filter((entry) => entry.messageId !== item.messageId));
      void api.otp.dismiss(item.messageId).catch(() => undefined);
    },
    [],
  );

  const handleCopy = useCallback(
    async (item: RecentOtp) => {
      const ok = await copyText(item.code);
      if (ok) {
        if (settings?.otpCopyConfirmation) {
          toast({ title: 'Code copied', description: `Copied the code from ${item.issuer}.`, tone: 'success' });
        }
        // Copying also suppresses repeat popups for this message.
        dismissed.current.add(item.messageId);
        setItems((current) => current.filter((entry) => entry.messageId !== item.messageId));
        void api.otp.dismiss(item.messageId).catch(() => undefined);
      } else {
        toast({ title: 'Could not copy automatically', description: 'Select the code and copy it manually.', tone: 'error' });
      }
    },
    [settings?.otpCopyConfirmation, toast],
  );

  const close = useCallback(() => {
    setItems((current) => {
      for (const item of current) {
        dismissed.current.add(item.messageId);
        void api.otp.dismiss(item.messageId).catch(() => undefined);
      }
      return [];
    });
  }, []);

  if (!enabled || items.length === 0) return null;

  return (
    <OtpDialog
      items={items}
      onCopy={handleCopy}
      onDismiss={dismiss}
      onClose={close}
      copyConfirmation={settings?.otpCopyConfirmation ?? true}
    />
  );
}
