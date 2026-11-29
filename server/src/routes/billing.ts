import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import Stripe from 'stripe';
import { z } from 'zod';
import { BOOST_PRICE_CENTS, GIFT_PRICE_CENTS, PLANS, TIER_RANK, type PlanId, type Tier } from '../../../shared/constants.js';
import { broadcastUserUpdate } from '../audience.js';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { emitToUser } from '../events.js';
import { HttpError, badRequest, notFound, parse } from '../http.js';
import { effectiveTier, syncPremiumBoosts, syncPurchasedBoosts, tierExpiry } from '../premium.js';
import { publicUser } from '../serializers.js';

export const billingRouter = Router();

const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;
const ACTIVE_STATUSES = ['active', 'trialing', 'past_due'];
const DAY = 24 * 3600 * 1000;
const planIds = Object.keys(PLANS) as [PlanId, ...PlanId[]];

function requireBilling() {
  if (!stripe && !env.simulatedBilling) throw new HttpError(503, 'Billing is not configured on this server');
}

// ---------------------------------------------------------------- Stripe helpers
const priceCache = new Map<string, string>();

/**
 * Resolve the Stripe price for a plan: an explicit STRIPE_PRICE_* env var if
 * set, otherwise a price found (or created once) by lookup key. Real price ids
 * let the Customer Portal and plan switches work without manual setup.
 */
async function priceFor(key: PlanId | 'boost_monthly') {
  const fromEnv = env.stripePrices[key];
  if (fromEnv) return fromEnv;
  if (priceCache.has(key)) return priceCache.get(key)!;
  const lookupKey = `murmur_${key}`;
  const found = await stripe!.prices.list({ lookup_keys: [lookupKey], limit: 1 });
  let id = found.data[0]?.id;
  if (!id) {
    const isBoost = key === 'boost_monthly';
    const plan = isBoost ? null : PLANS[key];
    const product = await stripe!.products.create({ name: isBoost ? 'Amplify Server Boost' : plan!.label.split(' — ')[0], metadata: { app: 'murmur' } });
    const price = await stripe!.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: isBoost ? BOOST_PRICE_CENTS : plan!.priceCents,
      recurring: { interval: isBoost ? 'month' : plan!.interval },
      lookup_key: lookupKey,
      nickname: isBoost ? 'Amplify boost (monthly)' : plan!.label,
    });
    id = price.id;
  }
  priceCache.set(key, id);
  return id;
}

async function ensureCustomer(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (user.stripeCustomerId) return user.stripeCustomerId;
  const customer = await stripe!.customers.create({ email: user.email, name: user.displayName, metadata: { userId } });
  await prisma.user.update({ where: { id: userId }, data: { stripeCustomerId: customer.id } });
  return customer.id;
}

/** Recompute a user's tier and boost slots from their stored subscriptions. */
export async function recomputeUser(userId: string) {
  const subs = await prisma.subscription.findMany({ where: { userId } });
  const now = new Date();
  const isLive = (s: (typeof subs)[number]) => ACTIVE_STATUSES.includes(s.status) && !!s.currentPeriodEnd && s.currentPeriodEnd > now;

  const premium = subs
    .filter((s) => s.kind === 'premium' && isLive(s) && s.plan in PLANS)
    .sort((a, b) => TIER_RANK[PLANS[b.plan as PlanId].tier] - TIER_RANK[PLANS[a.plan as PlanId].tier] || b.currentPeriodEnd!.getTime() - a.currentPeriodEnd!.getTime())[0];
  await prisma.user.update({
    where: { id: userId },
    // One day of grace so a renewal webhook arriving a little late doesn't flicker perks off.
    data: premium ? { subTier: PLANS[premium.plan as PlanId].tier, subUntil: new Date(premium.currentPeriodEnd!.getTime() + DAY) } : { subTier: 'none', subUntil: null },
  });
  await syncPremiumBoosts(userId);
  for (const s of subs.filter((s) => s.kind === 'boost')) {
    await syncPurchasedBoosts(userId, s.id, isLive(s) ? s.quantity : 0, s.currentPeriodEnd ? new Date(s.currentPeriodEnd.getTime() + DAY) : null);
  }
  void broadcastUserUpdate(userId);
}

async function upsertFromStripe(sub: Stripe.Subscription) {
  const customerId = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  const userId = sub.metadata?.userId || (await prisma.user.findUnique({ where: { stripeCustomerId: customerId } }))?.id;
  if (!userId) return console.warn('[stripe] subscription for unknown customer', sub.id);
  const item = sub.items.data[0] as Stripe.SubscriptionItem & { current_period_end?: number };
  const periodEnd = item?.current_period_end ?? (sub as unknown as { current_period_end?: number }).current_period_end;
  const lookup = item?.price?.lookup_key?.replace(/^murmur_/, '');
  const kind = sub.metadata?.kind || (lookup === 'boost_monthly' ? 'boost' : 'premium');
  const plan = (lookup && (lookup in PLANS || lookup === 'boost_monthly') ? lookup : sub.metadata?.plan) || 'premium_monthly';
  const data = {
    userId,
    kind,
    plan,
    quantity: item?.quantity ?? 1,
    status: sub.status,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  };
  await prisma.subscription.upsert({ where: { stripeSubscriptionId: sub.id }, create: { stripeSubscriptionId: sub.id, ...data }, update: data });
  await recomputeUser(userId);
}

function giftCode() {
  return crypto.randomBytes(12).toString('base64url').replace(/[-_]/g, 'z').slice(0, 16);
}

// ---------------------------------------------------------------- routes
billingRouter.get('/status', async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const subs = await prisma.subscription.findMany({ where: { userId: req.userId }, orderBy: { createdAt: 'desc' } });
  res.json({
    tier: effectiveTier(user),
    tierExpiresAt: tierExpiry(user),
    subTier: user.subTier,
    giftTier: user.giftTier,
    giftUntil: user.giftUntil,
    premiumSince: user.premiumSince,
    subscriptions: subs
      .filter((s) => s.status !== 'incomplete_expired')
      .map((s) => ({ id: s.id, kind: s.kind, plan: s.plan, quantity: s.quantity, status: s.status, currentPeriodEnd: s.currentPeriodEnd, cancelAtPeriodEnd: s.cancelAtPeriodEnd, simulated: s.stripeSubscriptionId.startsWith('sim_') })),
    simulated: env.simulatedBilling,
    stripeEnabled: !!stripe,
  });
});

billingRouter.post('/checkout', async (req, res) => {
  requireBilling();
  const { plan } = parse(z.object({ plan: z.enum(planIds) }), req.body);
  const info = PLANS[plan];
  const existing = await prisma.subscription.findFirst({
    where: { userId: req.userId, kind: 'premium', status: { in: ACTIVE_STATUSES } },
    orderBy: { createdAt: 'desc' },
  });

  if (!stripe) {
    // Simulated mode: activate (or switch) immediately.
    const periodEnd = new Date(Date.now() + (info.interval === 'year' ? 365 : 30) * DAY);
    if (existing) {
      await prisma.subscription.update({ where: { id: existing.id }, data: { plan, currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false } });
    } else {
      await prisma.subscription.create({
        data: { userId: req.userId, stripeSubscriptionId: `sim_${giftCode()}`, kind: 'premium', plan, status: 'active', currentPeriodEnd: periodEnd },
      });
    }
    await recomputeUser(req.userId);
    return res.json({ simulated: true });
  }

  if (existing && !existing.stripeSubscriptionId.startsWith('sim_')) {
    // Switch plans on the existing subscription instead of starting a second one.
    const sub = await stripe.subscriptions.retrieve(existing.stripeSubscriptionId);
    const updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: sub.items.data[0].id, price: await priceFor(plan) }],
      proration_behavior: 'create_prorations',
      cancel_at_period_end: false,
      metadata: { ...sub.metadata, plan },
    });
    await upsertFromStripe(updated);
    return res.json({ updated: true });
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: await ensureCustomer(req.userId),
    client_reference_id: req.userId,
    line_items: [{ price: await priceFor(plan), quantity: 1 }],
    subscription_data: { metadata: { userId: req.userId, kind: 'premium', plan } },
    metadata: { userId: req.userId, kind: 'premium', plan },
    allow_promotion_codes: true,
    success_url: `${env.appUrl}/channels/@me?billing=success`,
    cancel_url: `${env.appUrl}/channels/@me?billing=cancel`,
  });
  res.json({ url: session.url });
});

billingRouter.post('/boosts/checkout', async (req, res) => {
  requireBilling();
  const { quantity } = parse(z.object({ quantity: z.number().int().min(1).max(30) }), req.body);
  const existing = await prisma.subscription.findFirst({ where: { userId: req.userId, kind: 'boost', status: { in: ACTIVE_STATUSES } } });

  if (!stripe) {
    if (existing) {
      await prisma.subscription.update({ where: { id: existing.id }, data: { quantity: existing.quantity + quantity } });
    } else {
      await prisma.subscription.create({
        data: { userId: req.userId, stripeSubscriptionId: `sim_${giftCode()}`, kind: 'boost', plan: 'boost_monthly', quantity, status: 'active', currentPeriodEnd: new Date(Date.now() + 30 * DAY) },
      });
    }
    await recomputeUser(req.userId);
    return res.json({ simulated: true });
  }

  if (existing && !existing.stripeSubscriptionId.startsWith('sim_')) {
    const sub = await stripe.subscriptions.retrieve(existing.stripeSubscriptionId);
    const updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: sub.items.data[0].id, quantity: (sub.items.data[0].quantity ?? 0) + quantity }],
      proration_behavior: 'create_prorations',
    });
    await upsertFromStripe(updated);
    return res.json({ updated: true });
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: await ensureCustomer(req.userId),
    client_reference_id: req.userId,
    line_items: [{ price: await priceFor('boost_monthly'), quantity }],
    subscription_data: { metadata: { userId: req.userId, kind: 'boost', plan: 'boost_monthly' } },
    metadata: { userId: req.userId, kind: 'boost' },
    success_url: `${env.appUrl}/channels/@me?billing=success`,
    cancel_url: `${env.appUrl}/channels/@me?billing=cancel`,
  });
  res.json({ url: session.url });
});

billingRouter.post('/portal', async (req, res) => {
  requireBilling();
  if (!stripe) return res.json({ simulated: true });
  const session = await stripe.billingPortal.sessions.create({
    customer: await ensureCustomer(req.userId),
    return_url: `${env.appUrl}/channels/@me?billing=portal`,
  });
  res.json({ url: session.url });
});

/** Simulated-mode stand-in for the Customer Portal's cancel button. */
billingRouter.post('/simulated/cancel', async (req, res) => {
  if (!env.simulatedBilling) throw notFound();
  const { kind } = parse(z.object({ kind: z.enum(['premium', 'boost']) }), req.body);
  await prisma.subscription.updateMany({
    where: { userId: req.userId, kind, stripeSubscriptionId: { startsWith: 'sim_' }, status: { in: ACTIVE_STATUSES } },
    data: { status: 'canceled', currentPeriodEnd: new Date() },
  });
  await recomputeUser(req.userId);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- gifts
billingRouter.post('/gifts/checkout', async (req, res) => {
  requireBilling();
  const { tier } = parse(z.object({ tier: z.enum(['basic', 'premium']) }), req.body);
  const code = giftCode();

  if (!stripe) {
    const gift = await prisma.giftCode.create({ data: { code, purchaserId: req.userId, tier, months: 1, status: 'ready' } });
    return res.json({ simulated: true, code: gift.code });
  }

  const gift = await prisma.giftCode.create({ data: { code, purchaserId: req.userId, tier, months: 1, status: 'pending' } });
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer: await ensureCustomer(req.userId),
    client_reference_id: req.userId,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: GIFT_PRICE_CENTS[tier],
          product_data: { name: `${tier === 'premium' ? 'Chorus' : 'Chorus Basic'} — 1 month gift` },
        },
      },
    ],
    metadata: { userId: req.userId, kind: 'gift', giftId: gift.id },
    success_url: `${env.appUrl}/channels/@me?billing=gift&code=${gift.code}`,
    cancel_url: `${env.appUrl}/channels/@me?billing=cancel`,
  });
  await prisma.giftCode.update({ where: { id: gift.id }, data: { stripeSessionId: session.id } });
  res.json({ url: session.url });
});

billingRouter.get('/gifts', async (req, res) => {
  const gifts = await prisma.giftCode.findMany({
    where: { purchaserId: req.userId, status: { not: 'pending' } },
    include: { redeemedBy: true },
    orderBy: { createdAt: 'desc' },
  });
  res.json(gifts.map((g) => ({ code: g.code, tier: g.tier, months: g.months, status: g.status, createdAt: g.createdAt, redeemedBy: g.redeemedBy ? publicUser(g.redeemedBy) : null })));
});

billingRouter.get('/gifts/:code', async (req, res) => {
  const gift = await prisma.giftCode.findUnique({ where: { code: req.params.code }, include: { purchaser: true, redeemedBy: true } });
  if (!gift || gift.status === 'pending') throw notFound('This gift link is invalid');
  res.json({
    code: gift.code,
    tier: gift.tier,
    months: gift.months,
    status: gift.status,
    purchaser: publicUser(gift.purchaser),
    redeemedBy: gift.redeemedBy ? publicUser(gift.redeemedBy) : null,
    isMine: gift.purchaserId === req.userId,
  });
});

billingRouter.post('/gifts/:code/redeem', async (req, res) => {
  const gift = await prisma.giftCode.findUnique({ where: { code: req.params.code } });
  if (!gift || gift.status === 'pending') throw notFound('This gift link is invalid');
  if (gift.status === 'redeemed') throw badRequest('This gift has already been claimed');
  if (gift.purchaserId === req.userId) throw badRequest("You can't redeem your own gift — send it to a friend!");

  // Claim atomically so two clicks can't redeem twice.
  const claimed = await prisma.giftCode.updateMany({ where: { id: gift.id, status: 'ready' }, data: { status: 'redeemed', redeemedById: req.userId, redeemedAt: new Date() } });
  if (claimed.count === 0) throw badRequest('This gift has already been claimed');

  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const now = new Date();
  const currentGift: Tier = user.giftUntil && user.giftUntil > now ? (user.giftTier as Tier) : 'none';
  const base = user.giftUntil && user.giftUntil > now ? user.giftUntil : now;
  const tier = TIER_RANK[gift.tier as Tier] >= TIER_RANK[currentGift] ? gift.tier : currentGift;
  await prisma.user.update({ where: { id: req.userId }, data: { giftTier: tier, giftUntil: new Date(base.getTime() + gift.months * 30 * DAY) } });
  await syncPremiumBoosts(req.userId);
  void broadcastUserUpdate(req.userId);
  emitToUser(gift.purchaserId, 'gift:redeemed', { code: gift.code, by: publicUser(user) });
  res.json({ ok: true, tier });
});

// ---------------------------------------------------------------- webhook
export async function stripeWebhook(req: Request, res: Response) {
  if (!stripe || !env.stripeWebhookSecret) {
    res.status(400).json({ error: 'Stripe webhooks are not configured' });
    return;
  }
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(req.body as Buffer, String(req.headers['stripe-signature'] ?? ''), env.stripeWebhookSecret);
  } catch (err) {
    res.status(400).json({ error: `Webhook signature verification failed: ${(err as Error).message}` });
    return;
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === 'subscription' && session.subscription) {
          const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
          await upsertFromStripe(await stripe.subscriptions.retrieve(subId));
        } else if (session.mode === 'payment' && session.metadata?.kind === 'gift' && session.payment_status === 'paid') {
          const gift = await prisma.giftCode.findUnique({ where: { id: session.metadata.giftId } });
          if (gift && gift.status === 'pending') {
            await prisma.giftCode.update({ where: { id: gift.id }, data: { status: 'ready' } });
            emitToUser(gift.purchaserId, 'gift:ready', { code: gift.code, tier: gift.tier });
          }
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
      case 'customer.subscription.paused':
      case 'customer.subscription.resumed':
        await upsertFromStripe(event.data.object as Stripe.Subscription);
        break;
      default:
        break;
    }
    res.json({ received: true });
  } catch (err) {
    console.error('[stripe] webhook handling failed', err);
    res.status(500).json({ error: 'Webhook handler failed' });
  }
}
