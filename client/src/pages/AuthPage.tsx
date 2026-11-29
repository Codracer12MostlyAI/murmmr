import { Gem, Mic, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { Button, Field, Input, Logo } from '../components/ui';
import { useStore } from '../store/store';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const next = new URLSearchParams(location.search).get('next') || '/channels/@me';
  const setAuth = useStore((s) => s.setAuth);
  const [form, setForm] = useState({ login: '', email: '', username: '', displayName: '', password: '' });
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === 'login'
          ? await api<{ token: string }>('/auth/login', { body: { login: form.login, password: form.password } })
          : await api<{ token: string }>('/auth/register', { body: { email: form.email, username: form.username, displayName: form.displayName || undefined, password: form.password } });
      await setAuth(res.token);
      navigate(next, { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      const field = message.split(':')[0];
      setError({ field: ['email', 'username', 'password', 'displayName'].includes(field) ? field : undefined, message: message.includes(':') ? message.split(':').slice(1).join(':').trim() : message });
    } finally {
      setBusy(false);
    }
  };

  const demo = async (username: string) => {
    setBusy(true);
    try {
      const res = await api<{ token: string }>('/auth/login', { body: { login: username, password: 'password123' } });
      await setAuth(res.token);
      navigate(next, { replace: true });
    } catch {
      setError({ message: 'Demo accounts are missing. Run `npm run seed` first.' });
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (f: string) => (error?.field === f ? error.message : undefined);

  return (
    <div className="relative flex min-h-full items-center justify-center overflow-y-auto bg-rail p-4">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -left-40 h-[520px] w-[520px] rounded-full bg-brand/20 blur-3xl" />
        <div className="absolute -right-40 -bottom-40 h-[520px] w-[520px] rounded-full bg-[#7c5cff]/20 blur-3xl" />
      </div>
      <div className="relative grid w-full max-w-[860px] animate-pop overflow-hidden rounded-2xl bg-chat shadow-float md:grid-cols-[1fr_340px]">
        <form onSubmit={submit} className="space-y-4 p-8">
          <Logo className="mb-2 md:hidden" />
          <div>
            <h1 className="text-2xl font-extrabold">{mode === 'login' ? 'Welcome back!' : 'Create an account'}</h1>
            <p className="mt-1 text-sm text-muted">{mode === 'login' ? "We're so excited to see you again!" : 'Join the conversation in seconds.'}</p>
          </div>
          {mode === 'login' ? (
            <Field label="Email or username" error={!error?.field ? error?.message : undefined}>
              <Input value={form.login} onChange={set('login')} autoComplete="username" autoFocus required />
            </Field>
          ) : (
            <>
              <Field label="Email" error={fieldError('email')}>
                <Input type="email" value={form.email} onChange={set('email')} autoComplete="email" autoFocus required />
              </Field>
              <Field label="Display name" error={fieldError('displayName')} hint="This is how others see you. You can use emoji and spaces.">
                <Input value={form.displayName} onChange={set('displayName')} maxLength={32} />
              </Field>
              <Field label="Username" error={fieldError('username')} hint="Letters, numbers, underscores and periods.">
                <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} autoComplete="username" required maxLength={32} />
              </Field>
            </>
          )}
          <Field label="Password" error={fieldError('password')}>
            <Input type="password" value={form.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
          </Field>
          {mode === 'register' && error && !error.field && <p className="text-sm text-danger">{error.message}</p>}
          <Button type="submit" loading={busy} className="h-11 w-full text-base">
            {mode === 'login' ? 'Log In' : 'Continue'}
          </Button>
          <p className="text-sm text-muted">
            {mode === 'login' ? (
              <>
                Need an account?{' '}
                <Link to={`/register${location.search}`} className="font-semibold text-brand hover:underline">
                  Register
                </Link>
              </>
            ) : (
              <Link to={`/login${location.search}`} className="font-semibold text-brand hover:underline">
                Already have an account?
              </Link>
            )}
          </p>
          {mode === 'login' && (
            <div className="border-t border-line pt-4">
              <div className="mb-2 text-xs font-bold uppercase text-faint">Try a demo account</div>
              <div className="flex flex-wrap gap-2">
                {['alice', 'bob', 'carol', 'dave', 'erin'].map((u) => (
                  <button key={u} type="button" onClick={() => demo(u)} className="rounded-full bg-elev px-3 py-1 text-sm font-medium capitalize transition hover:bg-brand hover:text-brand-contrast">
                    {u}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
        <div className="relative hidden flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0b3d36] via-[#0f2a3a] to-[#2a1450] p-8 text-white md:flex">
          <Logo />
          <div className="space-y-4">
            <h2 className="text-2xl leading-tight font-extrabold">Where your people hang out.</h2>
            {[
              [Users, 'Servers, channels and DMs, all in real time'],
              [Mic, 'Drop into voice and share your screen'],
              [Gem, 'Chorus perks for the ones who want more'],
            ].map(([Icon, text], i) => {
              const I = Icon as typeof Users;
              return (
                <div key={i} className="flex items-center gap-3 text-sm text-white/85">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10">
                    <I size={16} />
                  </span>
                  {text as string}
                </div>
              );
            })}
          </div>
          <p className="text-xs text-white/50">Murmur · an original real-time chat app</p>
        </div>
      </div>
    </div>
  );
}
