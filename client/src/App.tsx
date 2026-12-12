import { Component, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Brand } from './components/Brand';
import { Button } from './components/Button';
import { Spinner } from './components/States';
import { AuthProvider, useAuth } from './context/AuthContext';
import { MailProvider } from './context/MailContext';
import { ToastProvider } from './context/ToastContext';
import { AuthCompletePage } from './pages/AuthCompletePage';
import { ComposePage } from './pages/ComposePage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { OnboardingPage } from './pages/OnboardingPage';
import { ProfilePage } from './pages/ProfilePage';
import { RulesPage } from './pages/RulesPage';
import { SavedPage } from './pages/SavedPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { UpdatesPage } from './pages/UpdatesPage';

function Splash() {
  return (
    <div className="relative flex h-[100dvh] flex-col items-center justify-center gap-4 bg-bg">
      <div className="wallpaper" aria-hidden />
      <div className="glass relative flex flex-col items-center gap-4 rounded-[30px] px-8 py-7">
        <Brand showTagline />
        <Spinner size={20} label="Loading Mmails" />
      </div>
    </div>
  );
}

function RequireSession() {
  const { loading, me } = useAuth();
  if (loading) return <Splash />;
  if (!me) return <Navigate to="/login" replace />;
  if (!me.account) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function ShellLayout() {
  return (
    <AppShell>
      <Outlet />
    </AppShell>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    // Never log message bodies, tokens or codes; only the component stack.
    console.error('Mmails UI error', error.name, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <div className="relative flex h-[100dvh] flex-col items-center justify-center bg-bg px-4 text-center">
          <div className="wallpaper" aria-hidden />
          <div className="glass relative flex w-full max-w-[360px] flex-col items-center gap-3 rounded-[30px] px-6 py-8">
            <Brand />
            <h1 className="display-type text-[1.375rem] leading-tight text-ink">Mmails hit a problem</h1>
            <p className="max-w-sm text-[0.8125rem] leading-relaxed text-ink2">
              The interface could not render this screen. Reloading usually fixes it.
            </p>
            <Button onClick={() => window.location.reload()}>Reload Mmails</Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function NotFoundPage() {
  return (
    <div className="relative flex h-[100dvh] flex-col items-center justify-center bg-bg px-4 text-center">
      <div className="wallpaper" aria-hidden />
      <div className="glass relative flex w-full max-w-[360px] flex-col items-center gap-3 rounded-[30px] px-6 py-8">
        <Brand />
        <img
          src="/media/mmails-logo.png"
          alt=""
          width={54}
          height={54}
          className="mt-1 h-[54px] w-[54px] rounded-[16px] object-contain opacity-90"
          aria-hidden
        />
        <h1 className="display-type mt-1 text-[1.5rem] leading-tight text-ink">That page does not exist</h1>
        <p className="max-w-[260px] text-[0.8125rem] leading-relaxed text-ink2">
          The link may be old, or the page moved.
        </p>
        <Link to="/" className="mt-2">
          <Button>Back to Home</Button>
        </Link>
      </div>
    </div>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <ToastProvider>
            <MailProvider>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/auth/complete" element={<AuthCompletePage />} />
                <Route element={<RequireSession />}>
                  <Route path="/onboarding" element={<OnboardingPage />} />
                  <Route element={<ShellLayout />}>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/starred" element={<HomePage view="starred" />} />
                    <Route path="/sent" element={<HomePage view="sent" />} />
                    <Route path="/t/:threadId" element={<HomePage />} />
                    <Route path="/compose" element={<ComposePage />} />
                    <Route path="/updates" element={<UpdatesPage />} />
                    <Route path="/search" element={<SearchPage />} />
                    <Route path="/saved" element={<SavedPage />} />
                    <Route path="/profile" element={<ProfilePage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                    <Route path="/rules" element={<RulesPage />} />
                  </Route>
                </Route>
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </MailProvider>
          </ToastProvider>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
