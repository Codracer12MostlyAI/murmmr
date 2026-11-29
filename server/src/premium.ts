import { BOOST_LEVELS, TIER_LIMITS, TIER_RANK, boostLevelFor, type Tier } from '../../shared/constants.js';
import { prisma } from './db.js';
import { emitToServer, emitToUser } from './events.js';

interface TierFields {
  subTier: string;
  subUntil: Date | null;
  giftTier: string;
  giftUntil: Date | null;
}

const asTier = (t: string): Tier => (t === 'basic' || t === 'premium' ? t : 'none');

/** The tier a user currently has, combining their subscription and any gifts. */
export function effectiveTier(u: TierFields, now = new Date()): Tier {
  const sub = u.subUntil && u.subUntil > now ? asTier(u.subTier) : 'none';
  const gift = u.giftUntil && u.giftUntil > now ? asTier(u.giftTier) : 'none';
  return TIER_RANK[sub] >= TIER_RANK[gift] ? sub : gift;
}

/** When the user's current tier runs out (latest expiry among sources granting it). */
export function tierExpiry(u: TierFields, now = new Date()): Date | null {
  const tier = effectiveTier(u, now);
  if (tier === 'none') return null;
  const dates: Date[] = [];
  if (u.subUntil && u.subUntil > now && TIER_RANK[asTier(u.subTier)] >= TIER_RANK[tier]) dates.push(u.subUntil);
  if (u.giftUntil && u.giftUntil > now && TIER_RANK[asTier(u.giftTier)] >= TIER_RANK[tier]) dates.push(u.giftUntil);
  return dates.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
}

export async function getUserTier(userId: string): Promise<Tier> {
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { subTier: true, subUntil: true, giftTier: true, giftUntil: true },
  });
  return u ? effectiveTier(u) : 'none';
}

export async function getUserLimits(userId: string) {
  const tier = await getUserTier(userId);
  return { tier, ...TIER_LIMITS[tier] };
}

const activeBoostWhere = () => ({ OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] });

export async function serverBoostCount(serverId: string) {
  return prisma.boost.count({ where: { serverId, ...activeBoostWhere() } });
}

export async function serverPerks(serverId: string) {
  const count = await serverBoostCount(serverId);
  const level = boostLevelFor(count);
  const next = BOOST_LEVELS.find((l) => l.level === level.level + 1) ?? null;
  return { boostCount: count, ...level, nextLevelAt: next?.boostsRequired ?? null };
}

/** Upload limit for a user in a context: whichever is larger, their tier or the server's boost level. */
export async function uploadLimitFor(userId: string, serverId: string | null) {
  const limits = await getUserLimits(userId);
  if (!serverId) return { limit: limits.uploadBytes, tier: limits.tier };
  const perks = await serverPerks(serverId);
  return { limit: Math.max(limits.uploadBytes, perks.uploadBytes), tier: limits.tier };
}

/** User ids currently boosting a server (for the booster badge). */
export async function serverBoosterIds(serverId: string) {
  const boosts = await prisma.boost.findMany({ where: { serverId, ...activeBoostWhere() }, select: { userId: true } });
  return [...new Set(boosts.map((b) => b.userId))];
}

async function broadcastBoostChange(serverIds: (string | null)[]) {
  for (const id of new Set(serverIds)) {
    if (!id) continue;
    const perks = await serverPerks(id);
    emitToServer(id, 'server:boosts', { serverId: id, perks, boosterIds: await serverBoosterIds(id) });
  }
}

/**
 * Keep a user's included boost slots in line with their tier: Chorus (premium)
 * includes two. Called after any subscription or gift change.
 */
export async function syncPremiumBoosts(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return;
  const tier = effectiveTier(user);
  const expiry = tierExpiry(user);
  const included = TIER_LIMITS[tier].includedBoosts;
  const existing = await prisma.boost.findMany({
    where: { userId, source: 'premium' },
    orderBy: [{ serverId: 'asc' }, { createdAt: 'asc' }],
  });
  const touched: (string | null)[] = [];

  if (existing.length > included) {
    // Remove unassigned slots first, then the newest assigned ones.
    const sorted = [...existing].sort((a, b) => Number(!!a.serverId) - Number(!!b.serverId));
    const remove = sorted.slice(0, existing.length - included);
    touched.push(...remove.map((b) => b.serverId));
    await prisma.boost.deleteMany({ where: { id: { in: remove.map((b) => b.id) } } });
  } else if (existing.length < included) {
    await prisma.boost.createMany({
      data: Array.from({ length: included - existing.length }, () => ({ userId, source: 'premium', expiresAt: expiry })),
    });
  }
  await prisma.boost.updateMany({ where: { userId, source: 'premium' }, data: { expiresAt: expiry } });
  touched.push(...existing.map((b) => b.serverId));

  if (tier !== 'none' && !user.premiumSince) {
    await prisma.user.update({ where: { id: userId }, data: { premiumSince: new Date() } });
  }
  await broadcastBoostChange(touched);
  emitToUser(userId, 'user:premium', { tier });
}

/** Keep purchased boost slots matched to a boost subscription's quantity and period. */
export async function syncPurchasedBoosts(userId: string, subscriptionId: string, quantity: number, expiresAt: Date | null) {
  const existing = await prisma.boost.findMany({ where: { userId, source: 'purchase', subscriptionId } });
  const touched = existing.map((b) => b.serverId);
  if (existing.length > quantity) {
    const sorted = [...existing].sort((a, b) => Number(!!a.serverId) - Number(!!b.serverId));
    await prisma.boost.deleteMany({ where: { id: { in: sorted.slice(0, existing.length - quantity).map((b) => b.id) } } });
  } else if (existing.length < quantity) {
    await prisma.boost.createMany({
      data: Array.from({ length: quantity - existing.length }, () => ({ userId, source: 'purchase', subscriptionId, expiresAt })),
    });
  }
  await prisma.boost.updateMany({ where: { userId, source: 'purchase', subscriptionId }, data: { expiresAt } });
  await broadcastBoostChange(touched);
  emitToUser(userId, 'user:premium', {});
}

export { broadcastBoostChange };
