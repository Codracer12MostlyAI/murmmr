import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { broadcastPresence, broadcastUserUpdate } from '../audience.js';
import { prisma, parseJson } from '../db.js';
import { env } from '../env.js';
import { HttpError, badRequest, forbidden, notFound, parse } from '../http.js';
import { dmPayload, relationshipPayload, serverPayload } from '../payloads.js';
import { getUserLimits } from '../premium.js';
import { setChosenStatus } from '../presence.js';
import { publicUser, selfUser } from '../serializers.js';
import { removeStoredUrl, storage } from '../storage/index.js';
import { discardFiles, receiveFiles } from '../uploads.js';
import { usernameSchema } from './auth.js';

export const usersRouter = Router();

/** Everything the client needs after signing in. */
usersRouter.get('/bootstrap', async (req, res) => {
  const userId = req.userId;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const [memberships, dmLinks, rels, readStates] = await Promise.all([
    prisma.member.findMany({ where: { userId }, orderBy: { joinedAt: 'asc' }, select: { serverId: true } }),
    prisma.channelRecipient.findMany({ where: { userId, open: true }, select: { channelId: true } }),
    prisma.relationship.findMany({ where: { userId }, select: { targetId: true } }),
    prisma.readState.findMany({ where: { userId } }),
  ]);
  const servers = (await Promise.all(memberships.map((m) => serverPayload(m.serverId, userId)))).filter(Boolean);
  const dms = (await Promise.all(dmLinks.map((d) => dmPayload(d.channelId)))).filter(Boolean);
  const relationships = (await Promise.all(rels.map((r) => relationshipPayload(userId, r.targetId)))).filter(Boolean);
  res.json({
    user: selfUser(user),
    servers,
    dms,
    relationships,
    readStates: readStates.map((r) => ({ channelId: r.channelId, lastReadAt: r.lastReadAt, mentionCount: r.mentionCount })),
    config: {
      iceServers: env.iceServers,
      simulatedBilling: env.simulatedBilling,
      stripeEnabled: !!env.stripeSecretKey,
    },
  });
});

usersRouter.get('/me', async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  res.json(selfUser(user));
});

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'must be a hex colour like #12abef');

const updateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(32),
    username: usernameSchema,
    bio: z.string().max(190),
    customStatus: z.string().max(128),
    status: z.enum(['online', 'idle', 'dnd', 'invisible']),
    themePrimary: hex.nullable(),
    themeAccent: hex.nullable(),
    settings: z.record(z.unknown()),
  })
  .partial();

usersRouter.patch('/me', async (req, res) => {
  const body = parse(updateSchema, req.body);
  const limits = await getUserLimits(req.userId);
  if ((body.themePrimary || body.themeAccent) && !limits.profileTheme) {
    throw forbidden('Profile themes are a Chorus perk', 'PREMIUM_REQUIRED', { perk: 'profileTheme' });
  }
  if (body.username) {
    const taken = await prisma.user.findFirst({ where: { username: body.username, id: { not: req.userId } } });
    if (taken) throw badRequest('That username is taken', 'TAKEN');
  }
  const current = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const settings = body.settings ? JSON.stringify({ ...parseJson(current.settings, {}), ...body.settings }).slice(0, 20_000) : undefined;
  const user = await prisma.user.update({
    where: { id: req.userId },
    data: { ...body, settings },
  });
  if (body.status) {
    setChosenStatus(req.userId, body.status);
    void broadcastPresence(req.userId);
  }
  if (body.displayName || body.username || body.bio !== undefined || body.customStatus !== undefined || body.themePrimary !== undefined || body.themeAccent !== undefined) {
    void broadcastUserUpdate(req.userId);
  }
  res.json(selfUser(user));
});

usersRouter.put('/me/avatar', async (req, res) => {
  const limits = await getUserLimits(req.userId);
  const [file] = await receiveFiles(req, res, { field: 'file', maxBytes: 8 * 1024 * 1024, imagesOnly: true, tier: limits.tier });
  if (!file) throw badRequest('No file uploaded');
  if (file.mimetype === 'image/gif' && !limits.animatedAvatar) {
    discardFiles([file]);
    throw forbidden('Animated avatars are a Chorus perk', 'PREMIUM_REQUIRED', { perk: 'animatedAvatar' });
  }
  const stored = await storage.putFromTempFile(file.path, { folder: 'avatars', filename: file.originalname, contentType: file.mimetype });
  const before = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const user = await prisma.user.update({ where: { id: req.userId }, data: { avatarUrl: stored.url } });
  await removeStoredUrl(before.avatarUrl);
  void broadcastUserUpdate(req.userId);
  res.json(selfUser(user));
});

usersRouter.delete('/me/avatar', async (req, res) => {
  const before = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const user = await prisma.user.update({ where: { id: req.userId }, data: { avatarUrl: null } });
  await removeStoredUrl(before.avatarUrl);
  void broadcastUserUpdate(req.userId);
  res.json(selfUser(user));
});

usersRouter.put('/me/banner', async (req, res) => {
  const limits = await getUserLimits(req.userId);
  if (!limits.profileBanner) throw forbidden('Profile banners are a Chorus perk', 'PREMIUM_REQUIRED', { perk: 'profileBanner' });
  const [file] = await receiveFiles(req, res, { field: 'file', maxBytes: 10 * 1024 * 1024, imagesOnly: true, tier: limits.tier });
  if (!file) throw badRequest('No file uploaded');
  const stored = await storage.putFromTempFile(file.path, { folder: 'banners', filename: file.originalname, contentType: file.mimetype });
  const before = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const user = await prisma.user.update({ where: { id: req.userId }, data: { bannerUrl: stored.url } });
  await removeStoredUrl(before.bannerUrl);
  void broadcastUserUpdate(req.userId);
  res.json(selfUser(user));
});

usersRouter.delete('/me/banner', async (req, res) => {
  const before = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  const user = await prisma.user.update({ where: { id: req.userId }, data: { bannerUrl: null } });
  await removeStoredUrl(before.bannerUrl);
  void broadcastUserUpdate(req.userId);
  res.json(selfUser(user));
});

usersRouter.patch('/me/password', async (req, res) => {
  const body = parse(z.object({ current: z.string().min(1), next: z.string().min(8).max(128) }), req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  if (!(await bcrypt.compare(body.current, user.passwordHash))) throw new HttpError(400, 'Current password is wrong');
  await prisma.user.update({ where: { id: req.userId }, data: { passwordHash: await bcrypt.hash(body.next, 12) } });
  res.json({ ok: true });
});

/** Full profile for the profile popout: public fields + mutual servers/friends + boost info. */
usersRouter.get('/:id/profile', async (req, res) => {
  const target = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!target) throw notFound('User not found');
  const [mine, theirs, myFriends, theirFriends, boosts] = await Promise.all([
    prisma.member.findMany({ where: { userId: req.userId }, select: { serverId: true } }),
    prisma.member.findMany({ where: { userId: target.id }, select: { serverId: true } }),
    prisma.relationship.findMany({ where: { userId: req.userId, type: 'friend' }, select: { targetId: true } }),
    prisma.relationship.findMany({ where: { userId: target.id, type: 'friend' }, select: { targetId: true } }),
    prisma.boost.findMany({
      where: { userId: target.id, serverId: { not: null }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      select: { serverId: true, assignedAt: true },
    }),
  ]);
  const mineSet = new Set(mine.map((m) => m.serverId));
  const myFriendSet = new Set(myFriends.map((f) => f.targetId));
  const firstBoost = boosts.map((b) => b.assignedAt).filter(Boolean).sort((a, b) => a!.getTime() - b!.getTime())[0] ?? null;
  res.json({
    user: publicUser(target),
    mutualServerIds: theirs.map((m) => m.serverId).filter((id) => mineSet.has(id)),
    mutualFriendIds: theirFriends.map((f) => f.targetId).filter((id) => myFriendSet.has(id)),
    boostingServerIds: [...new Set(boosts.map((b) => b.serverId!))],
    boostingSince: firstBoost,
  });
});

