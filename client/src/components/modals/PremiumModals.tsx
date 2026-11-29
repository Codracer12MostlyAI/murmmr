import { BOOST_LEVELS, BOOST_PRICE_CENTS, GIFT_PRICE_CENTS, TIER_LIMITS, formatBytes, type UpsellCode } from '@shared/constants';
import { Check, Gem, Gift, Lock, Rocket, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { SelfUser } from '../../lib/types';
import { cx } from '../../lib/utils';
import { useStore, type UpsellState } from '../../store/store';
import { Avatar, Button, Modal } from '../ui';

const close = () => useStore.getState().closeModal();
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Start a Stripe Checkout (redirect) or, in simulated mode, apply immediately. */
export async function startCheckout(path: string, body: unknown, successText: string) {
  const { toast, handleError, patchMe } = useStore.getState();
  try {
    const res = await api<{ url?: string; simulated?: boolean; updated?: boolean; code?: string }>(path, { body });
    if (res.url) {
      window.location.href = res.url;
      return res;
    }
    toast(res.simulated ? `${successText} (simulated — no Stripe keys configured)` : successText, 'success');
    patchMe(await api<SelfUser>('/users/me'));
    return res;
  } catch (err) {
    handleError(err);
    return null;
  }
}

// ------------------------------------------------------------------ upsell
const UPSELL_COPY: Record<UpsellCode, { title: string; body: (u: UpsellState) => string }> = {
  UPLOAD_TOO_LARGE: {
    title: 'Your files are a little too loud',
    body: (u) => `${u.message ? `${u.message} ` : ''}Chorus Basic raises your limit to ${formatBytes(TIER_LIMITS.basic.uploadBytes)} and Chorus to ${formatBytes(TIER_LIMITS.premium.uploadBytes)}. Amplifying a server raises it for everyone there.`,
  },
  MESSAGE_TOO_LONG: {
    title: 'That message is a whole speech',
    body: (u) => `${u.message ? `${u.message} ` : ''}With Chorus you can send messages up to ${TIER_LIMITS.premium.messageLength.toLocaleString()} characters.`,
  },
  SERVER_LIMIT: {
    title: "You've hit the server limit",
    body: () => `Free accounts can join ${TIER_LIMITS.none.maxServers} servers. Chorus doubles that to ${TIER_LIMITS.premium.maxServers}.`,
  },
  PREMIUM_EMOJI: {
    title: 'Unlock emoji everywhere',
    body: () => 'Custom emoji and stickers from other servers can be used anywhere with Chorus Basic or Chorus.',
  },
  PREMIUM_REQUIRED: {
    title: 'That one is a Chorus perk',
    body: (u) =>
      ({
        animatedAvatar: 'Animated GIF avatars are part of Chorus.',
        profileBanner: 'Profile banners are part of Chorus.',
        profileTheme: 'Custom profile theme colours are part of Chorus.',
        superReactions: 'Super Reactions burst with animation and are part of Chorus.',
      })[u.perk ?? ''] ?? u.message ?? 'Upgrade to Chorus to unlock this.',
  },
};

export function UpsellModal() {
  const upsell = useStore((s) => s.upsell)!;
  const { closeUpsell, openModal } = useStore.getState();
  const copy = UPSELL_COPY[upsell.code];
  return (
    <Modal onClose={closeUpsell} className="overflow-hidden">
      <div className="chorus-gradient relative flex h-36 items-center justify-center overflow-hidden">
        <div className="chorus-shine absolute inset-0" />
        <div className="relative flex h-20 w-20 animate-pop items-center justify-center rounded-3xl bg-white/20 backdrop-blur">
          {upsell.code === 'UPLOAD_TOO_LARGE' ? <Rocket size={40} className="text-white" /> : upsell.code === 'PREMIUM_EMOJI' ? <Lock size={38} className="text-white" /> : <Gem size={40} className="text-white" />}
        </div>
      </div>
      <div className="px-6 py-5 text-center">
        <h2 className="text-xl font-extrabold">{copy.title}</h2>
        <p className="mt-2 text-sm text-muted">{copy.body(upsell)}</p>
      </div>
      <div className="flex gap-2 px-6 pb-6">
        <Button variant="ghost" className="flex-1" onClick={closeUpsell}>
          Not now
        </Button>
        <Button
          variant="chorus"
          className="flex-1"
          onClick={() => {
            closeUpsell();
            openModal({ type: 'userSettings', tab: 'chorus' });
          }}
        >
          <Sparkles size={16} /> Get Chorus
        </Button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ boost (Amplify)
interface BoostSlot {
  id: string;
  source: string;
  server: { id: string; name: string } | null;
  expiresAt: string | null;
}

export function BoostModal({ serverId }: { serverId: string }) {
  const server = useStore((s) => s.servers[serverId]);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me!);
  const { handleError, toast, openModal } = useStore.getState();
  const [slots, setSlots] = useState<BoostSlot[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api<BoostSlot[]>('/boosts/me').then(setSlots, handleError);
  useEffect(() => {
    void load();
  }, []);
  if (!server) return null;
  const { boostCount, level } = server.perks;
  const free = slots?.filter((s) => !s.server) ?? [];
  const mineHere = slots?.filter((s) => s.server?.id === serverId) ?? [];
  const max = BOOST_LEVELS[3].boostsRequired;

  const assign = async () => {
    setBusy(true);
    try {
      await api(`/boosts/${free[0].id}`, { method: 'PUT', body: { serverId } });
      toast(`You amplified ${server.name}! 🚀`, 'success');
      await load();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const buy = async () => {
    setBusy(true);
    await startCheckout('/billing/boosts/checkout', { quantity: 1 }, 'Boost purchased');
    await load();
    setBusy(false);
  };

  return (
    <Modal onClose={close} wide className="overflow-hidden">
      <div className="relative bg-gradient-to-br from-[#2a1450] via-[#3b1d6e] to-[#0e4f47] px-6 pt-8 pb-6 text-white">
        <div className="flex items-center gap-2 text-sm font-bold text-[#ffb3d6]">
          <Rocket size={18} /> AMPLIFY
        </div>
        <h2 className="mt-1 text-2xl font-extrabold">{server.name}</h2>
        <p className="text-sm text-white/70">
          {boostCount} boost{boostCount === 1 ? '' : 's'} · {level > 0 ? `Level ${level}` : 'No level yet'}
        </p>
        <div className="relative mt-6 mb-2 h-2 rounded-full bg-white/15">
          <div className="chorus-gradient h-full rounded-full transition-all" style={{ width: `${Math.min(100, (boostCount / max) * 100)}%` }} />
          {BOOST_LEVELS.slice(1).map((l) => (
            <div key={l.level} className="absolute -top-1.5 flex -translate-x-1/2 flex-col items-center" style={{ left: `${(l.boostsRequired / max) * 100}%` }}>
              <span className={cx('h-5 w-5 rounded-full border-2', boostCount >= l.boostsRequired ? 'border-white bg-[#ff6fb1]' : 'border-white/40 bg-[#2a1450]')} />
              <span className="mt-1 text-[11px] font-semibold whitespace-nowrap">Lvl {l.level}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="grid gap-3 px-6 py-5 sm:grid-cols-3">
        {BOOST_LEVELS.slice(1).map((l) => (
          <div key={l.level} className={cx('rounded-lg border p-3 text-sm', level >= l.level ? 'border-[#ff6fb1]/50 bg-[#ff6fb1]/5' : 'border-line')}>
            <div className="mb-2 flex items-center justify-between font-bold">
              Level {l.level}
              <span className="text-xs font-medium text-faint">{l.boostsRequired} boosts</span>
            </div>
            <ul className="space-y-1 text-xs text-muted">
              <li>+{l.emojiSlots - BOOST_LEVELS[0].emojiSlots} emoji slots ({l.emojiSlots} total)</li>
              <li>{formatBytes(l.uploadBytes)} uploads for everyone</li>
              <li>{l.voiceBitrateKbps} kbps voice</li>
              {l.animatedIcon && <li>Animated server icon</li>}
              {l.banner && <li>Server banner</li>}
              {l.vanityUrl && <li>Custom invite link</li>}
            </ul>
          </div>
        ))}
      </div>

      {server.boosterIds.length > 0 && (
        <div className="px-6 pb-4">
          <div className="mb-2 text-xs font-bold uppercase text-faint">Boosters</div>
          <div className="flex flex-wrap gap-2">
            {server.boosterIds.map((id) => users[id] && (
              <div key={id} className="flex items-center gap-1.5 rounded-full bg-elev py-1 pr-3 pl-1 text-sm">
                <Avatar user={users[id]} size={22} /> {users[id].displayName} <Rocket size={12} className="text-[#ff6fb1]" />
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-side px-6 py-4">
        <div className="mr-auto text-sm text-muted">
          {slots === null ? 'Loading your boosts…' : mineHere.length > 0 ? `You're boosting with ${mineHere.length} boost${mineHere.length > 1 ? 's' : ''}.` : free.length ? `You have ${free.length} unused boost${free.length > 1 ? 's' : ''}.` : me.premiumTier === 'premium' ? 'All your boosts are in use.' : 'Chorus includes 2 boosts.'}
        </div>
        {free.length > 0 ? (
          <Button variant="chorus" loading={busy} onClick={assign}>
            <Rocket size={16} /> Boost this server
          </Button>
        ) : (
          <>
            {me.premiumTier !== 'premium' && (
              <Button variant="secondary" onClick={() => openModal({ type: 'userSettings', tab: 'chorus' })}>
                Get Chorus
              </Button>
            )}
            <Button variant="chorus" loading={busy} onClick={buy}>
              Buy a boost · {money(BOOST_PRICE_CENTS)}/mo
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ gift
export function GiftModal({ channelId }: { channelId?: string }) {
  const [tier, setTier] = useState<'basic' | 'premium'>('premium');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState<{ code: string; tier: string }[]>([]);
  const { sendMessage, handleError, toast } = useStore.getState();
  useEffect(() => {
    api<{ code: string; tier: string; status: string }[]>('/billing/gifts').then((g) => setReady(g.filter((x) => x.status === 'ready')), () => {});
  }, []);

  const send = async (code: string) => {
    if (!channelId) return;
    await sendMessage(channelId, `${location.origin}/gift/${code}`);
    toast('Gift sent 🎁', 'success');
    close();
  };

  const buy = async () => {
    setBusy(true);
    try {
      const res = await api<{ url?: string; simulated?: boolean; code?: string }>('/billing/gifts/checkout', { body: { tier } });
      if (res.url) {
        window.location.href = res.url;
        return;
      }
      if (res.code) {
        if (channelId) await send(res.code);
        else {
          toast('Gift created — find it in Settings → Gifts & Boosts', 'success');
          close();
        }
      }
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={close} className="overflow-hidden">
      <div className="chorus-gradient chorus-shine flex flex-col items-center px-6 py-7 text-white">
        <Gift size={44} />
        <h2 className="mt-2 text-xl font-extrabold">Gift Chorus</h2>
        <p className="text-sm text-white/85">Buy a month for a friend. They redeem it with one click.</p>
      </div>
      <div className="space-y-2 px-6 py-5">
        {(['premium', 'basic'] as const).map((t) => (
          <button key={t} onClick={() => setTier(t)} className={cx('flex w-full items-center gap-3 rounded-lg border-2 p-3 text-left transition', tier === t ? 'border-brand bg-brand-soft' : 'border-line hover:bg-hover')}>
            <Gem size={22} className={t === 'premium' ? 'text-[#9a80ff]' : 'text-brand'} />
            <div className="flex-1">
              <div className="font-bold">{t === 'premium' ? 'Chorus' : 'Chorus Basic'} · 1 month</div>
              <div className="text-xs text-muted">{t === 'premium' ? 'Every perk plus 2 server boosts' : 'Bigger uploads, emoji everywhere, badge'}</div>
            </div>
            <span className="font-semibold">{money(GIFT_PRICE_CENTS[t])}</span>
            {tier === t && <Check size={18} className="text-brand" />}
          </button>
        ))}
        {ready.length > 0 && channelId && (
          <div className="pt-2">
            <div className="mb-1 text-xs font-bold uppercase text-faint">Unsent gifts</div>
            {ready.map((g) => (
              <div key={g.code} className="flex items-center justify-between rounded-md bg-elev px-3 py-2 text-sm">
                <span>{g.tier === 'premium' ? 'Chorus' : 'Chorus Basic'} · 1 month</span>
                <Button className="h-7 text-xs" onClick={() => send(g.code)}>
                  Send here
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="flex gap-2 border-t border-line bg-side px-6 py-4">
        <Button variant="ghost" className="flex-1" onClick={close}>
          Cancel
        </Button>
        <Button variant="chorus" className="flex-1" loading={busy} onClick={buy}>
          {channelId ? 'Buy & send' : 'Buy gift'}
        </Button>
      </div>
    </Modal>
  );
}
