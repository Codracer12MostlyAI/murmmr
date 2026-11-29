import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ModalRoot } from './components/modals/ModalRoot';
import { applyTheme } from './components/settings/UserSettings';
import { LogoMark, Toasts } from './components/ui';
import { setUnauthorizedHandler } from './lib/api';
import { AppLayout } from './pages/AppLayout';
import { AuthPage } from './pages/AuthPage';
import { GiftPage, InvitePage } from './pages/InvitePage';
import { setNavigate, startRealtime, stopRealtime } from './store/realtime';
import { useStore } from './store/store';

function Splash() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 bg-rail">
      <LogoMark size={64} className="animate-pulse" />
      <p className="text-sm text-muted">Tuning in…</p>
    </div>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  const status = useStore((s) => s.status);
  const location = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'anon') return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <>{children}</>;
}

function Session() {
  const status = useStore((s) => s.status);
  const theme = useStore((s) => s.me?.settings.theme);
  const navigate = useNavigate();

  useEffect(() => {
    setNavigate(navigate);
    setUnauthorizedHandler(() => {
      stopRealtime();
      useStore.getState().logout();
    });
  }, [navigate]);

  useEffect(() => {
    if (status === 'loading') void useStore.getState().bootstrap().catch(() => useStore.getState().toast("Couldn't reach the server. Retrying…", 'error'));
    if (status === 'ready') startRealtime();
    if (status === 'anon') stopRealtime();
  }, [status]);

  useEffect(() => applyTheme(theme), [theme]);
  return null;
}

export function App() {
  return (
    <BrowserRouter>
      <Session />
      <Routes>
        <Route path="/login" element={<AnonOnly><AuthPage mode="login" /></AnonOnly>} />
        <Route path="/register" element={<AnonOnly><AuthPage mode="register" /></AnonOnly>} />
        <Route path="/invite/:code" element={<RequireAuth><InvitePage /></RequireAuth>} />
        <Route path="/gift/:code" element={<RequireAuth><GiftPage /></RequireAuth>} />
        <Route path="/channels/:serverId/:channelId?" element={<RequireAuth><AppLayout /><ModalRoot /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/channels/@me" replace />} />
      </Routes>
      <Toasts />
    </BrowserRouter>
  );
}

function AnonOnly({ children }: { children: React.ReactNode }) {
  const status = useStore((s) => s.status);
  const location = useLocation();
  if (status === 'ready') return <Navigate to={new URLSearchParams(location.search).get('next') || '/channels/@me'} replace />;
  return <>{children}</>;
}
