import { BOOST_PRICE_CENTS, PLANS, TIER_LIMITS, formatBytes, type PlanId, type Tier } from '@shared/constants';
import { Check, CreditCard, Gem, Minus, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import type { SelfUser } from '../../lib/types';
import { cx, formatDate } from '../../lib/utils';
import { useStore } from '../../store/store';
import { startCheckout } from '../modals/PremiumModals';
import { Button, PremiumBadge } from '../ui';

interface BillingStatus {
  tier: Tier;
  tierExpiresAt: string | null;
  giftTier: Tier;
  giftUntil: string | null;
  premiumSince: string | null;
  subscriptions: { id: string; kind: string; plan: string; quantity: number; status: string; currentPeriodEnd: string | null; cancelAtPeriodEnd: boolean; simulated: boolean }[];
  simulated: boolean;
  stripeEnabled: boolean;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const tierName = (t: Tier) => (t === 'premium' ? 'Chorus' : t === 'basic' ? 'Chorus Basic' : 'Free');

const ROWS: { label: string; value: (t: Tier) => string | boolean }[] = [
  { label: 'File uploads', value: (t) => formatBytes(TIER_LIMITS[t].uploadBytes) },
  { label: 'Message length', value: (t) => `${TIER_LIMITS[t].messageLength.toLocaleString()} chars` },
  { label: 'Servers you can join', value: (t) => String(TIER_LIMITS[t].maxServers) },
  { label: 'Custom emoji & stickers everywhere', value: (t) => TIER_LIMITS[t].emojiEverywhere },
  { label: 'Chorus badge & "member since"', value: (t) => TIER_LIMITS[t].badge },
  { label: 'Animated avatar (GIF)', value: (t) => TIER_LIMITS[t].animatedAvatar },
  { label: 'Profile banner & theme colours', value: (t) => TIER_LIMITS[t].profileBanner },
  { label: 'HD screen share (1080p60)', value: (t) => TIER_LIMITS[t].hdStreaming },
  { label: 'Super Reactions', value: (t) => TIER_LIMITS[t].superReactions },
  { label: 'Server boosts included', value: (t) => (TIER_LIMITS[t].includedBoosts ? `${TIER_LIMITS[t].includedBoosts} boosts` : false) },
];

export function ChorusPanel() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [period, setPeriod] = useState<'month' | 'year'>('month');
  const [busy, setBusy] = useState<string | null>(null);
  const { handleError, patchMe, toast } = useStore.getState();

  const load = () => api<BillingStatus>('/billing/status').then(setStatus, handleError);
  useEffect(() => {
    void load();
  }, []);

  const subscribe = async (tier: 'basic' | 'premium') => {
    const plan = `${tier}_${period === 'month' ? 'monthly' : 'yearly'}` as PlanId;
    setBusy(plan);
    await startCheckout('/billing/checkout', { plan }, `Welcome to ${tierName(tier)}! ✨`);
    await load();
    setBusy(null);
  };

  const manage = async () => {
    setBusy('portal');
    try {
      const res = await api<{ url?: string; simulated?: boolean }>('/billing/portal', { body: {} });
      if (res.url) window.location.href = res.url;
      else if (res.simulated) {
        await api('/billing/simulated/cancel', { body: { kind: 'premium' } });
        toast('Subscription cancelled (simulated)');
        patchMe(await api<SelfUser>('/users/me'));
        await load();
      }
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(null);
    }
  };

  const premiumSub = status?.subscriptions.find((s) => s.kind === 'premium' && ['active', 'trialing', 'past_due'].includes(s.status));
  const boostSub = status?.subscriptions.find((s) => s.kind === 'boost' && ['active', 'trialing', 'past_due'].includes(s.status));
  const currentPlan = premiumSub?.plan as PlanId | undefined;

  return (
    <div>
      <div className="chorus-gradient chorus-shine relative overflow-hidden rounded-2xl p-6 text-white">
        <div className="flex items-center gap-2 text-sm font-bold opacity-90">
          <Gem size={18} /> CHORUS
        </div>
        <h2 className="mt-1 text-3xl font-extrabold">Turn up your Murmur</h2>
        <p className="mt-1 max-w-md text-sm text-white/90">Bigger uploads, longer messages, emoji everywhere, animated profiles, HD screen share and boosts for your favourite servers.</p>
        {status && status.tier !== 'none' && (
          <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-black/25 px-3 py-1 text-sm font-semibold">
            <PremiumBadge size={14} /> You have {tierName(status.tier)}
            {status.tierExpiresAt && <span className="font-normal opacity-80">· {premiumSub?.cancelAtPeriodEnd || !premiumSub ? 'ends' : 'renews'} {formatDate(status.tierExpiresAt)}</span>}
          </div>
        )}
      </div>

      {status?.simulated && (
        <div className="mt-4 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
          <strong>Simulated billing:</strong> no Stripe keys are configured on the server, so purchases activate instantly without payment. Add <code>STRIPE_SECRET_KEY</code> to use Stripe Checkout (test mode).
        </div>
      )}
      {status?.stripeEnabled && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-line bg-elev p-3 text-sm text-muted">
          <CreditCard size={16} /> Stripe test mode: use card <code className="font-mono text-text">4242 4242 4242 4242</code>, any future date and any CVC.
        </div>
      )}

      <div className="mt-6 flex items-center justify-between">
        <h3 className="text-lg font-bold">Compare plans</h3>
        <div className="flex rounded-full bg-rail p-1 text-sm font-semibold">
          {(['month', 'year'] as const).map((i) => (
            <button key={i} onClick={() => setPeriod(i)} className={cx('rounded-full px-3 py-1 transition', period === i ? 'bg-brand text-brand-contrast' : 'text-muted')}>
              {i === 'month' ? 'Monthly' : 'Yearly · save 16%'}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-3 overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b border-line bg-side">
              <th className="p-3 text-left font-semibold text-muted">Perk</th>
              {(['none', 'basic', 'premium'] as Tier[]).map((t) => (
                <th key={t} className={cx('p-3 text-center', t === 'premium' && 'bg-[#7c5cff]/10')}>
                  <div className={cx('font-bold', t === 'premium' && 'chorus-text')}>{tierName(t)}</div>
                  <div className="text-xs font-medium text-faint">
                    {t === 'none' ? '$0' : `${money(PLANS[`${t}_${period === 'month' ? 'monthly' : 'yearly'}` as PlanId].priceCents)}/${period === 'month' ? 'mo' : 'yr'}`}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label} className="border-b border-line last:border-0">
                <td className="p-3 text-muted">{row.label}</td>
                {(['none', 'basic', 'premium'] as Tier[]).map((t) => {
                  const v = row.value(t);
                  return (
                    <td key={t} className={cx('p-3 text-center', t === 'premium' && 'bg-[#7c5cff]/5')}>
                      {v === true ? <Check size={18} className="mx-auto text-success" /> : v === false ? <Minus size={16} className="mx-auto text-faint" /> : <span className="font-medium">{v}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="bg-side">
              <td className="p-3" />
              <td className="p-3 text-center text-xs text-faint">{status?.tier === 'none' ? 'Current plan' : ''}</td>
              {(['basic', 'premium'] as const).map((t) => {
                const plan = `${t}_${period === 'month' ? 'monthly' : 'yearly'}` as PlanId;
                const isCurrent = currentPlan === plan;
                return (
                  <td key={t} className="p-3 text-center">
                    <Button variant={t === 'premium' ? 'chorus' : 'primary'} className="w-full" disabled={isCurrent} loading={busy === plan} onClick={() => subscribe(t)}>
                      {isCurrent ? 'Current' : premiumSub ? 'Switch' : 'Subscribe'}
                    </Button>
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>

      {(premiumSub || boostSub) && (
        <div className="mt-6 rounded-xl border border-line p-4">
          <h3 className="mb-3 font-bold">Your subscriptions</h3>
          {[premiumSub, boostSub].filter(Boolean).map((s) => (
            <div key={s!.id} className="flex items-center justify-between border-b border-line py-2 text-sm last:border-0">
              <div>
                <div className="font-semibold">{s!.kind === 'boost' ? `${s!.quantity} × Amplify boost (${money(BOOST_PRICE_CENTS)}/mo each)` : PLANS[s!.plan as PlanId]?.label}</div>
                <div className="text-xs text-faint">
                  {s!.status} · {s!.cancelAtPeriodEnd ? 'ends' : 'renews'} {formatDate(s!.currentPeriodEnd)} {s!.simulated && '· simulated'}
                </div>
              </div>
            </div>
          ))}
          <Button variant="secondary" className="mt-3" loading={busy === 'portal'} onClick={manage}>
            {status?.stripeEnabled ? 'Manage billing' : 'Cancel subscription'}
          </Button>
        </div>
      )}

      {status?.giftUntil && new Date(status.giftUntil) > new Date() && (
        <p className="mt-4 flex items-center gap-1.5 text-sm text-muted">
          <Sparkles size={14} className="text-[#9a80ff]" /> Gifted {tierName(status.giftTier)} active until {formatDate(status.giftUntil)}.
        </p>
      )}
    </div>
  );
}
