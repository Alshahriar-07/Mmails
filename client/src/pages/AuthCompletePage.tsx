import { AlertCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiRequestError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Brand } from '../components/Brand';
import { Button } from '../components/Button';
import { Spinner } from '../components/States';

export function AuthCompletePage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);
  const code = searchParams.get('code')?.trim() ?? '';

  useEffect(() => {
    // StrictMode mounts effects twice; a handoff code is single-use.
    if (started.current) return;
    started.current = true;

    if (!code) {
      setError('This sign-in link is incomplete. Please start again.');
      return;
    }

    void (async () => {
      try {
        const result = await api.handoff(code);
        const me = await refresh();
        if (!me) {
          setError('The session was created but could not be loaded. Please sign in again.');
          return;
        }
        const destination = result.destination.startsWith('/') ? result.destination : '/';
        navigate(destination, { replace: true });
      } catch (caught) {
        setError(
          caught instanceof ApiRequestError
            ? caught.message
            : 'Sign-in could not be completed. Please try again.',
        );
      }
    })();
  }, [code, navigate, refresh]);

  return (
    <div className="relative flex min-h-[100dvh] flex-col bg-bg text-ink">
      <div className="wallpaper" aria-hidden />
      <header className="relative z-10 mx-auto flex w-full max-w-5xl items-center px-5 py-5">
        <Brand size={36} />
      </header>
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-16">
        <div className="glass w-full max-w-[360px] rounded-[30px] px-6 py-8 text-center">
          {error ? (
            <>
              <div className="mx-auto grid h-11 w-11 place-items-center rounded-full border border-danger/50 text-danger">
                <AlertCircle size={20} aria-hidden />
              </div>
              <h1 className="display-type mt-4 text-[1.25rem] leading-tight text-ink">
                Sign-in could not finish
              </h1>
              <p className="mt-2 text-[0.8125rem] leading-relaxed text-ink2">{error}</p>
              <Link to="/login" className="mt-6 inline-flex">
                <Button variant="secondary">Back to sign in</Button>
              </Link>
            </>
          ) : (
            <>
              <Spinner size={24} label="Finishing sign-in" />
              <h1 className="display-type mt-4 text-[1.25rem] leading-tight text-ink">
                Finishing sign-in
              </h1>
              <p className="mt-2 text-[0.8125rem] text-ink2">Securing your Mmails session.</p>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
