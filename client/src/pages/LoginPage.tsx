import { Check, ExternalLink, Lock, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { oauthStartUrl } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Brand } from '../components/Brand';
import { Button } from '../components/Button';
import { Modal } from '../components/Modal';
import { Spinner } from '../components/States';

const ERROR_COPY: Record<string, string> = {
  access_denied: 'Google sign-in was cancelled. Mmails needs access to your Gmail to work.',
  invalid_state: 'That sign-in link expired or was opened in a different browser. Please try again.',
  state_expired: 'That sign-in link expired. Please start again.',
  oauth_failed: 'Google could not complete the sign-in. Please try again.',
  google_not_configured:
    'Gmail is not configured on this server yet. Add your Google OAuth client ID and secret, then restart the API.',
  email_unverified: 'That Google account has no verified email address.',
  invalid_request: 'The sign-in request was incomplete. Please start again.',
  lan_oauth_not_configured:
    'LAN sign-in needs a public HTTPS callback. Set GOOGLE_REDIRECT_URI to your Cloudflare Tunnel URL and add it in Google Cloud Console. Local sign-in on this PC still works.',
  disconnected: 'Gmail was disconnected and your local mail data was removed.',
};

export function LoginPage() {
  const { me, loading, error, refresh } = useAuth();
  const [searchParams] = useSearchParams();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);

  if (loading) {
    return (
      <div className="relative flex h-[100dvh] items-center justify-center bg-bg">
        <div className="wallpaper" aria-hidden />
        <Spinner size={26} label="Loading Mmails" />
      </div>
    );
  }

  if (me?.account && me.account.status !== 'disconnected') {
    return <Navigate to="/" replace />;
  }

  const errorCode = searchParams.get('error');
  const errorMessage = errorCode ? ERROR_COPY[errorCode] ?? 'Sign-in could not be completed.' : null;

  const retry = async () => {
    setRetrying(true);
    await refresh();
    setRetrying(false);
  };

  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-bg text-ink">
      <div className="wallpaper" aria-hidden />

      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center justify-between px-5 py-5">
        <Brand size={38} />
        <button
          type="button"
          onClick={() => setPrivacyOpen(true)}
          className="min-h-11 rounded-full px-3 text-[0.75rem] font-medium text-ink2 transition-colors duration-150 hover:text-ink"
        >
          Privacy
        </button>
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-14">
        <section className="glass w-full max-w-[380px] rounded-[30px] px-6 pb-7 pt-8 text-center">
          <img
            src="/media/mmails-logo.png"
            alt=""
            width={64}
            height={64}
            className="mx-auto h-16 w-16 rounded-[18px] object-contain"
            aria-hidden
          />
          <h1 className="display-type mt-4 text-[2rem] leading-[1.05] tracking-[-0.03em]">
            Your mail,
            <br />
            in order.
          </h1>
          <p className="mx-auto mt-3 max-w-[280px] text-[0.8125rem] leading-relaxed text-ink2">
            Mmails sorts Gmail into calm categories and keeps verification codes one tap away.
          </p>

          {errorMessage ? (
            <div className="mt-5 rounded-[14px] border border-danger/40 bg-panel-soft px-3 py-2.5 text-left" role="alert">
              <p className="text-[0.75rem] leading-relaxed text-ink2">{errorMessage}</p>
            </div>
          ) : null}

          {error ? (
            <div className="mt-5 flex flex-wrap items-center gap-2 rounded-[14px] border border-line bg-panel-soft px-3 py-2.5 text-left" role="alert">
              <WifiOff size={14} className="shrink-0 text-danger" aria-hidden />
              <p className="min-w-0 flex-1 text-[0.75rem] text-ink2">{error}</p>
              <Button size="sm" variant="secondary" loading={retrying} onClick={() => void retry()}>
                Retry
              </Button>
            </div>
          ) : null}

          <a href={oauthStartUrl()} className="mt-6 block">
            <Button size="lg" variant="primary" className="w-full" icon={<GoogleMark />}>
              Continue with Google
            </Button>
          </a>

          <p className="mt-3.5 flex items-center justify-center gap-1.5 text-[0.6875rem] text-ink3">
            <Lock size={11} aria-hidden />
            Read, organize and send. Revoke access any time.
          </p>

          <div className="mt-5 flex items-center justify-center gap-2">
            <span className="chip !h-6 !text-[0.625rem]">
              <Check size={11} className="text-success" aria-hidden /> Codes never stored
            </span>
            <span className="chip !h-6 !text-[0.625rem]">
              <Check size={11} className="text-success" aria-hidden /> Encrypted tokens
            </span>
          </div>
        </section>
      </main>

      <footer className="relative z-10 px-5 py-4">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 text-[0.625rem] text-ink3">
          <p>© {new Date().getFullYear()} Eagox Studio · Mmails</p>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setPrivacyOpen(true)} className="min-h-11 rounded-full px-2 hover:text-ink">
              Privacy & data
            </button>
            <button type="button" onClick={() => setPrivacyOpen(true)} className="min-h-11 rounded-full px-2 hover:text-ink">
              Terms
            </button>
          </div>
        </div>
      </footer>

      <Modal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        title="Privacy, data and permissions"
        description="Plain language, no fine print."
        footer={
          <Button variant="secondary" onClick={() => setPrivacyOpen(false)}>
            Got it
          </Button>
        }
      >
        <div className="space-y-4 text-sm leading-relaxed text-ink2">
          <section>
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink">What Mmails stores</h3>
            <ul className="mt-2 space-y-1.5 text-[0.8125rem]">
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Account metadata: your name, email and avatar.</li>
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Minimal message metadata: sender, recipients, subject, snippet, date, labels and category.</li>
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Your settings, rules and manual corrections.</li>
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Gmail OAuth tokens, encrypted at rest and never sent to the browser.</li>
            </ul>
          </section>
          <section>
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink">What it never stores</h3>
            <ul className="mt-2 space-y-1.5 text-[0.8125rem]">
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Full email bodies or attachment files.</li>
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Verification codes. Codes are read in memory only and never logged or pushed.</li>
              <li className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-success" aria-hidden /> Your Google password. Mmails never sees it.</li>
            </ul>
          </section>
          <section>
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink">Permissions requested</h3>
            <p className="mt-1.5 text-[0.8125rem]">
              <code className="rounded bg-panel-soft px-1 py-0.5 text-[0.6875rem]">gmail.modify</code> to read mail,
              change read/archive state and manage drafts; <code className="rounded bg-panel-soft px-1 py-0.5 text-[0.6875rem]">gmail.send</code> to send
              mail you write; <code className="rounded bg-panel-soft px-1 py-0.5 text-[0.6875rem]">openid email profile</code> for sign-in.
            </p>
          </section>
          <section>
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink">Sender logos</h3>
            <p className="mt-1.5 text-[0.8125rem]">
              Off by default. If you turn them on in Settings, only the sender&rsquo;s registrable domain is sent to
              DuckDuckGo to fetch an icon. Free-mail providers are never looked up, and you can clear the cache at any
              time.
            </p>
          </section>
          <section>
            <h3 className="text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-ink">Your control</h3>
            <p className="mt-1.5 text-[0.8125rem]">
              Disconnect from Profile or Settings at any time. Disconnecting revokes the Google grant, deletes
              stored mail metadata and signs you out.
            </p>
          </section>
          <a
            href="https://myaccount.google.com/permissions"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium text-accent hover:underline"
          >
            Review Google permissions <ExternalLink size={13} aria-hidden />
          </a>
        </div>
      </Modal>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="17" height="17" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
