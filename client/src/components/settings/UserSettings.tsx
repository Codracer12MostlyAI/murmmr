import { TIER_LIMITS } from '@shared/constants';
import { Copy, Gem, Gift, LogOut, Moon, Rocket, Sun, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, upload } from '../../lib/api';
import { requestNotificationPermission, notificationsSupported } from '../../lib/notify';
import type { SelfUser, UserSettings as Settings } from '../../lib/types';
import { copyText, cx, formatDate } from '../../lib/utils';
import { stopRealtime } from '../../store/realtime';
import { useStore } from '../../store/store';
import { KEYBINDS } from '../modals/Modals';
import { ProfileCard } from '../modals/ProfileModal';
import { startCheckout } from '../modals/PremiumModals';
import { Avatar, Button, Field, Input, Toggle, useEscape } from '../ui';
import { ChorusPanel } from './ChorusPanel';

type Tab = 'account' | 'profile' | 'appearance' | 'notifications' | 'keybinds' | 'chorus' | 'gifts';

const NAV: { group: string; items: { id: Tab; label: string }[] }[] = [
  { group: 'User Settings', items: [{ id: 'account', label: 'My Account' }, { id: 'profile', label: 'Profile' }] },
  { group: 'Billing', items: [{ id: 'chorus', label: 'Chorus' }, { id: 'gifts', label: 'Gifts & Boosts' }] },
  { group: 'App Settings', items: [{ id: 'appearance', label: 'Appearance' }, { id: 'notifications', label: 'Notifications' }, { id: 'keybinds', label: 'Keybinds' }] },
];

export function applyTheme(theme: 'dark' | 'light' | undefined) {
  document.documentElement.classList.toggle('dark', theme !== 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#e2e7ec' : '#0a0e13');
}

function useSaveSettings() {
  const { updateProfile, handleError } = useStore.getState();
  return (patch: Partial<Settings>) => updateProfile({ settings: patch }).catch(handleError);
}

// ------------------------------------------------------------------ account
function AccountTab() {
  const me = useStore((s) => s.me!);
  const { updateProfile, toast, logout } = useStore.getState();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [username, setUsername] = useState(me.username);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      await updateProfile({ displayName, username });
      toast('Saved', 'success');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const changePw = async () => {
    try {
      await api('/users/me/password', { method: 'PATCH', body: pw });
      setPw({ current: '', next: '' });
      toast('Password changed', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-8">
      <div className="overflow-hidden rounded-xl bg-side">
        <div className="h-24 bg-brand" style={me.bannerUrl ? { background: `center/cover url(${me.bannerUrl})` } : undefined} />
        <div className="flex items-end gap-4 px-4 pb-4">
          <div className="-mt-10 rounded-full bg-side p-1.5">
            <Avatar user={me} size={80} />
          </div>
          <div className="pb-1">
            <div className="text-xl font-bold">{me.displayName}</div>
            <div className="text-sm text-muted">{me.username}</div>
          </div>
        </div>
        <div className="space-y-4 rounded-lg bg-rail/60 p-4">
          <Field label="Display name">
            <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={32} />
          </Field>
          <Field label="Username" error={error}>
            <Input value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} maxLength={32} />
          </Field>
          <Field label="Email">
            <Input value={me.email} disabled />
          </Field>
          <Button onClick={save} loading={busy} disabled={displayName === me.displayName && username === me.username}>
            Save changes
          </Button>
        </div>
      </div>

      <section>
        <h3 className="mb-3 text-lg font-bold">Password</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Current password">
            <Input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" />
          </Field>
          <Field label="New password" hint="At least 8 characters">
            <Input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" />
          </Field>
        </div>
        <Button variant="secondary" className="mt-3" onClick={changePw} disabled={!pw.current || pw.next.length < 8}>
          Change password
        </Button>
      </section>

      <section className="border-t border-line pt-6">
        <Button
          variant="danger"
          onClick={() => {
            stopRealtime();
            logout();
          }}
        >
          <LogOut size={16} /> Log out
        </Button>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ profile
function ProfileTab() {
  const me = useStore((s) => s.me!);
  const { updateProfile, patchMe, handleError, toast, openUpsell } = useStore.getState();
  const perks = TIER_LIMITS[me.premiumTier];
  const [bio, setBio] = useState(me.bio);
  const [status, setStatus] = useState(me.customStatus);
  const [primary, setPrimary] = useState(me.rawThemePrimary ?? '#0f766e');
  const [accent, setAccent] = useState(me.rawThemeAccent ?? '#7c3aed');
  const [busy, setBusy] = useState(false);

  const uploadImage = async (kind: 'avatar' | 'banner', file: File) => {
    const form = new FormData();
    form.append('file', file);
    try {
      patchMe(await upload<SelfUser>(`/users/me/${kind}`, form, { method: 'PUT' }));
      toast(kind === 'avatar' ? 'Avatar updated' : 'Banner updated', 'success');
    } catch (err) {
      handleError(err);
    }
  };
  const removeImage = async (kind: 'avatar' | 'banner') => patchMe(await api<SelfUser>(`/users/me/${kind}`, { method: 'DELETE' }));

  const save = async () => {
    setBusy(true);
    try {
      await updateProfile({ bio, customStatus: status, ...(perks.profileTheme ? { themePrimary: primary, themeAccent: accent } : {}) });
      toast('Profile saved', 'success');
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const preview = { ...me, bio, customStatus: status, themePrimary: perks.profileTheme ? primary : null, themeAccent: perks.profileTheme ? accent : null };

  const premiumGate = (perk: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    openUpsell({ code: 'PREMIUM_REQUIRED', perk });
  };

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_300px]">
      <div className="space-y-6">
        <Field label="Avatar" hint={perks.animatedAvatar ? 'PNG, JPG, WebP or animated GIF, up to 8 MB.' : 'PNG, JPG or WebP, up to 8 MB. Animated GIFs need Chorus.'}>
          <div className="flex gap-2">
            <label className="inline-flex h-9 cursor-pointer items-center rounded-md bg-brand px-4 text-sm font-semibold text-brand-contrast hover:bg-brand-strong">
              Change avatar
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && uploadImage('avatar', e.target.files[0])} />
            </label>
            {me.avatarUrl && (
              <Button variant="ghost" onClick={() => removeImage('avatar')}>
                Remove
              </Button>
            )}
          </div>
        </Field>

        <Field label="Profile banner" hint="Chorus perk · 10 MB max">
          <div className="flex gap-2">
            <label onClick={perks.profileBanner ? undefined : premiumGate('profileBanner')} className={cx('inline-flex h-9 cursor-pointer items-center gap-2 rounded-md px-4 text-sm font-semibold', perks.profileBanner ? 'bg-active hover:bg-hover' : 'chorus-gradient text-white')}>
              {!perks.profileBanner && <Gem size={14} />} Change banner
              {perks.profileBanner && <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && uploadImage('banner', e.target.files[0])} />}
            </label>
            {me.rawBannerUrl && (
              <Button variant="ghost" onClick={() => removeImage('banner')}>
                Remove
              </Button>
            )}
          </div>
        </Field>

        <Field label="Profile theme" hint="Chorus perk · two colours that wrap your profile card in a gradient">
          <div className="flex items-center gap-4" onClick={perks.profileTheme ? undefined : premiumGate('profileTheme')}>
            {[
              ['Primary', primary, setPrimary],
              ['Accent', accent, setAccent],
            ].map(([label, value, set]) => (
              <label key={label as string} className={cx('flex flex-col items-center gap-1 text-xs text-muted', !perks.profileTheme && 'pointer-events-none opacity-50')}>
                <input type="color" value={value as string} onChange={(e) => (set as (v: string) => void)(e.target.value)} className="h-14 w-16 cursor-pointer rounded-lg border border-line bg-transparent" />
                {label as string}
              </label>
            ))}
            {!perks.profileTheme && (
              <span className="chorus-text flex items-center gap-1 text-sm font-semibold">
                <Gem size={14} className="text-[#9a80ff]" /> Unlock with Chorus
              </span>
            )}
          </div>
        </Field>

        <Field label="Custom status">
          <Input value={status} onChange={(e) => setStatus(e.target.value)} maxLength={128} placeholder="What's happening?" />
        </Field>
        <Field label="About me" hint={`${bio.length}/190`}>
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} maxLength={190} rows={4} className="w-full resize-none rounded-md bg-input p-3 text-sm outline-none focus:ring-1 focus:ring-brand" />
        </Field>
        <Button onClick={save} loading={busy}>
          Save profile
        </Button>
      </div>
      <div>
        <div className="mb-2 text-xs font-bold uppercase text-muted">Preview</div>
        <ProfileCard user={preview}>
          {bio && <p className="mt-3 text-sm whitespace-pre-wrap text-muted">{bio}</p>}
          {me.premiumTier !== 'none' && <p className="chorus-text mt-3 text-xs font-semibold">Chorus member since {formatDate(me.premiumSince)}</p>}
        </ProfileCard>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ appearance / notifications / keybinds
function AppearanceTab() {
  const settings = useStore((s) => s.me!.settings);
  const save = useSaveSettings();
  const theme = settings.theme ?? 'dark';
  return (
    <div className="space-y-6">
      <section>
        <h3 className="mb-3 text-xs font-bold uppercase text-muted">Theme</h3>
        <div className="flex gap-4">
          {(['dark', 'light'] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                applyTheme(t);
                void save({ theme: t });
              }}
              className={cx('flex w-36 flex-col items-center gap-2 rounded-xl border-2 p-4 transition', theme === t ? 'border-brand' : 'border-line hover:border-faint')}
            >
              <div className={cx('flex h-16 w-full items-center justify-center rounded-lg', t === 'dark' ? 'bg-[#151c23] text-white' : 'bg-white text-[#18222d] ring-1 ring-black/10')}>{t === 'dark' ? <Moon /> : <Sun />}</div>
              <span className="text-sm font-semibold capitalize">{t}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="flex items-center justify-between rounded-lg bg-side p-4">
        <div>
          <div className="font-semibold">Compact message spacing</div>
          <div className="text-sm text-muted">Fit more messages on screen.</div>
        </div>
        <Toggle checked={!!settings.compact} onChange={(v) => save({ compact: v })} />
      </section>
    </div>
  );
}

function NotificationsTab() {
  const settings = useStore((s) => s.me!.settings);
  const save = useSaveSettings();
  const [permission, setPermission] = useState(notificationsSupported() ? Notification.permission : 'denied');
  return (
    <div className="space-y-4">
      <section className="flex items-center justify-between rounded-lg bg-side p-4">
        <div>
          <div className="font-semibold">Enable desktop notifications</div>
          <div className="text-sm text-muted">{permission === 'denied' ? 'Notifications are blocked by your browser for this site.' : 'Get a browser notification when Murmur is in the background.'}</div>
        </div>
        <Toggle
          checked={!!settings.desktopNotifications && permission === 'granted'}
          disabled={permission === 'denied'}
          onChange={async (v) => {
            if (v) {
              const p = await requestNotificationPermission();
              setPermission(p);
              if (p !== 'granted') return;
            }
            void save({ desktopNotifications: v });
          }}
        />
      </section>
      <section className="rounded-lg bg-side p-4">
        <div className="mb-3 font-semibold">Notify me about</div>
        {(
          [
            ['all', 'All messages'],
            ['mentions', 'Only @mentions and DMs'],
            ['none', 'Nothing'],
          ] as const
        ).map(([v, label]) => (
          <label key={v} className="flex cursor-pointer items-center gap-3 rounded px-2 py-2 hover:bg-hover">
            <input type="radio" name="notif" checked={(settings.notifications ?? 'mentions') === v} onChange={() => save({ notifications: v })} className="accent-[var(--brand)]" />
            {label}
          </label>
        ))}
      </section>
      <section className="flex items-center justify-between rounded-lg bg-side p-4">
        <div>
          <div className="font-semibold">Sounds</div>
          <div className="text-sm text-muted">Play a sound for new messages and voice events.</div>
        </div>
        <Toggle checked={settings.sounds !== false} onChange={(v) => save({ sounds: v })} />
      </section>
      <p className="text-xs text-faint">Do Not Disturb status silences all notifications.</p>
    </div>
  );
}

function KeybindsTab() {
  return (
    <div className="rounded-lg bg-side p-2">
      {KEYBINDS.map(([k, d]) => (
        <div key={k} className="flex items-center justify-between border-b border-line px-2 py-3 text-sm last:border-0">
          <span>{d}</span>
          <kbd className="rounded-md border border-line bg-elev px-2 py-0.5 font-mono text-xs">{k}</kbd>
        </div>
      ))}
    </div>
  );
}

// ------------------------------------------------------------------ gifts & boosts
function GiftsTab() {
  const servers = useStore((s) => s.serverOrder.map((id) => s.servers[id]).filter(Boolean));
  const { openModal, handleError, toast } = useStore.getState();
  const [gifts, setGifts] = useState<{ code: string; tier: string; status: string; createdAt: string; redeemedBy: { displayName: string } | null }[]>([]);
  const [boosts, setBoosts] = useState<{ id: string; source: string; server: { id: string; name: string } | null; expiresAt: string | null }[]>([]);
  const load = () => {
    api<typeof gifts>('/billing/gifts').then(setGifts, handleError);
    api<typeof boosts>('/boosts/me').then(setBoosts, handleError);
  };
  useEffect(load, []);

  return (
    <div className="space-y-8">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <Gift size={20} className="text-[#ff6fb1]" /> Gifts
          </h3>
          <Button variant="chorus" onClick={() => openModal({ type: 'gift' })}>
            Buy a gift
          </Button>
        </div>
        {gifts.length === 0 && <p className="text-sm text-muted">Gifts you buy show up here. Send the link to a friend in a DM and they can redeem it.</p>}
        {gifts.map((g) => (
          <div key={g.code} className="flex items-center gap-3 border-b border-line py-3 text-sm last:border-0">
            <div className="flex-1">
              <div className="font-semibold">{g.tier === 'premium' ? 'Chorus' : 'Chorus Basic'} · 1 month</div>
              <div className="text-xs text-faint">
                {formatDate(g.createdAt)} · {g.status === 'redeemed' ? `Claimed by ${g.redeemedBy?.displayName}` : 'Not claimed yet'}
              </div>
            </div>
            {g.status === 'ready' && (
              <Button
                variant="secondary"
                className="h-8 text-xs"
                onClick={() => {
                  void copyText(`${location.origin}/gift/${g.code}`);
                  toast('Gift link copied — paste it in a DM', 'success');
                }}
              >
                <Copy size={14} /> Copy link
              </Button>
            )}
          </div>
        ))}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <Rocket size={20} className="text-[#ff6fb1]" /> Amplify boosts
          </h3>
          <Button
            variant="secondary"
            onClick={async () => {
              await startCheckout('/billing/boosts/checkout', { quantity: 1 }, 'Boost purchased');
              load();
            }}
          >
            Buy a boost
          </Button>
        </div>
        {boosts.length === 0 && <p className="text-sm text-muted">Chorus includes 2 boosts. You can also buy boosts on their own.</p>}
        {boosts.map((b) => (
          <div key={b.id} className="flex items-center gap-3 border-b border-line py-3 text-sm last:border-0">
            <Rocket size={18} className={b.server ? 'text-[#ff6fb1]' : 'text-faint'} />
            <div className="flex-1">
              <div className="font-semibold">{b.source === 'premium' ? 'Included with Chorus' : 'Purchased boost'}</div>
              <div className="text-xs text-faint">{b.expiresAt ? `Active until ${formatDate(b.expiresAt)}` : 'Active'}</div>
            </div>
            <select
              value={b.server?.id ?? ''}
              onChange={async (e) => {
                try {
                  await api(`/boosts/${b.id}`, { method: 'PUT', body: { serverId: e.target.value || null } });
                  load();
                } catch (err) {
                  handleError(err);
                }
              }}
              className="h-9 max-w-[180px] rounded-md bg-input px-2 text-sm outline-none"
            >
              <option value="">Unused</option>
              {servers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        ))}
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ shell
export function UserSettingsModal({ initialTab }: { initialTab?: string }) {
  const [tab, setTab] = useState<Tab>((initialTab as Tab) ?? 'account');
  const closeModal = useStore((s) => s.closeModal);
  const layer = useRef<HTMLDivElement>(null);
  useEscape(layer, closeModal);
  const title = NAV.flatMap((g) => g.items).find((i) => i.id === tab)?.label;

  return createPortal(
    <div ref={layer} data-layer className="fixed inset-0 z-50 flex animate-fade flex-col bg-chat md:flex-row">
      <nav className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-side p-2 md:w-[min(35%,320px)] md:flex-col md:items-end md:overflow-y-auto md:border-0 md:py-14 md:pr-3">
        <div className="flex gap-1 md:w-48 md:flex-col">
          {NAV.map((g) => (
            <div key={g.group} className="flex gap-1 md:mb-4 md:flex-col">
              <div className="hidden px-2.5 pb-1 text-xs font-bold uppercase text-faint md:block">{g.group}</div>
              {g.items.map((i) => (
                <button
                  key={i.id}
                  onClick={() => setTab(i.id)}
                  className={cx('shrink-0 rounded-md px-2.5 py-1.5 text-left text-[15px] font-medium transition', tab === i.id ? 'bg-active text-text' : 'text-muted hover:bg-hover hover:text-text', i.id === 'chorus' && tab !== i.id && 'chorus-text')}
                >
                  {i.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      </nav>
      <main className="relative flex-1 overflow-y-auto px-4 py-8 md:py-14 md:pr-28 md:pl-10">
        <div className="max-w-3xl">
          <h2 className="mb-6 text-xl font-bold">{title}</h2>
          {tab === 'account' && <AccountTab />}
          {tab === 'profile' && <ProfileTab />}
          {tab === 'appearance' && <AppearanceTab />}
          {tab === 'notifications' && <NotificationsTab />}
          {tab === 'keybinds' && <KeybindsTab />}
          {tab === 'chorus' && <ChorusPanel />}
          {tab === 'gifts' && <GiftsTab />}
        </div>
        <button onClick={closeModal} className="fixed top-4 right-4 flex flex-col items-center text-muted hover:text-text md:top-14 md:right-10" aria-label="Close settings">
          <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-current">
            <X size={18} />
          </span>
          <span className="mt-1 hidden text-xs font-semibold md:block">ESC</span>
        </button>
      </main>
    </div>,
    document.body,
  );
}

