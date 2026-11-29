import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { emitToUser, emitToUsers } from '../events.js';
import { badRequest, forbidden, notFound, parse } from '../http.js';
import { dmPayload, relationshipPayload } from '../payloads.js';
import { isBlockedBetween } from '../permissions.js';
import { publicUser } from '../serializers.js';
import { systemMessage } from './servers.js';

export const socialRouter = Router();

const MAX_GROUP_SIZE = 10;

async function areFriends(a: string, b: string) {
  return !!(await prisma.relationship.findUnique({ where: { userId_targetId: { userId: a, targetId: b } }, select: { type: true } }).then((r) => r?.type === 'friend'));
}

// ---------------------------------------------------------------- DMs
socialRouter.post('/dms', async (req, res) => {
  const { recipientIds } = parse(z.object({ recipientIds: z.array(z.string()).min(1).max(MAX_GROUP_SIZE - 1) }), req.body);
  const others = [...new Set(recipientIds)].filter((id) => id !== req.userId);
  if (others.length === 0) throw badRequest('Pick someone to message');
  const users = await prisma.user.findMany({ where: { id: { in: others } }, select: { id: true } });
  if (users.length !== others.length) throw notFound('User not found');

  if (others.length === 1) {
    const other = others[0];
    if (await isBlockedBetween(req.userId, other)) throw forbidden("You can't message this user");
    const dmKey = [req.userId, other].sort().join(':');
    let channel = await prisma.channel.findUnique({ where: { dmKey } });
    if (!channel) {
      channel = await prisma.channel.create({
        data: { type: 'dm', dmKey, recipients: { create: [{ userId: req.userId }, { userId: other }] } },
      });
    } else {
      await prisma.channelRecipient.update({ where: { channelId_userId: { channelId: channel.id, userId: req.userId } }, data: { open: true } });
    }
    const payload = await dmPayload(channel.id);
    emitToUser(req.userId, 'dm:create', payload);
    return res.json(payload);
  }

  for (const id of others) if (!(await areFriends(req.userId, id))) throw forbidden('You can only add friends to a group DM');
  const channel = await prisma.channel.create({
    data: { type: 'group_dm', ownerId: req.userId, recipients: { create: [req.userId, ...others].map((userId) => ({ userId })) } },
  });
  const payload = await dmPayload(channel.id);
  emitToUsers([req.userId, ...others], 'dm:create', payload);
  res.status(201).json(payload);
});

async function loadGroup(channelId: string, userId: string) {
  const channel = await prisma.channel.findUnique({ where: { id: channelId }, include: { recipients: true } });
  if (!channel || channel.serverId || !channel.recipients.some((r) => r.userId === userId)) throw notFound('Conversation not found');
  return channel;
}

socialRouter.patch('/dms/:id', async (req, res) => {
  const channel = await loadGroup(req.params.id, req.userId);
  if (channel.type !== 'group_dm') throw badRequest('Only group DMs can be renamed');
  const { name } = parse(z.object({ name: z.string().trim().max(100) }), req.body);
  await prisma.channel.update({ where: { id: channel.id }, data: { name } });
  const payload = await dmPayload(channel.id);
  emitToUsers(channel.recipients.map((r) => r.userId), 'dm:update', payload);
  res.json(payload);
});

socialRouter.post('/dms/:id/recipients', async (req, res) => {
  const channel = await loadGroup(req.params.id, req.userId);
  if (channel.type !== 'group_dm') throw badRequest('Start a new group DM to add people');
  const { userId } = parse(z.object({ userId: z.string() }), req.body);
  if (channel.recipients.length >= MAX_GROUP_SIZE) throw badRequest(`Group DMs can have up to ${MAX_GROUP_SIZE} members`);
  if (!(await areFriends(req.userId, userId))) throw forbidden('You can only add friends');
  if (channel.recipients.some((r) => r.userId === userId)) return res.json(await dmPayload(channel.id));
  await prisma.channelRecipient.create({ data: { channelId: channel.id, userId } });
  const payload = await dmPayload(channel.id);
  const ids = [...channel.recipients.map((r) => r.userId), userId];
  emitToUsers(ids, 'dm:update', payload);
  emitToUser(userId, 'dm:create', payload);
  const [me, added] = await Promise.all([prisma.user.findUniqueOrThrow({ where: { id: req.userId } }), prisma.user.findUniqueOrThrow({ where: { id: userId } })]);
  await systemMessage(channel.id, req.userId, `${me.displayName} added ${added.displayName} to the group.`, null, ids);
  res.json(payload);
});

/** Close a 1-on-1 DM (hide from list) or leave a group DM. */
socialRouter.delete('/dms/:id', async (req, res) => {
  const channel = await loadGroup(req.params.id, req.userId);
  if (channel.type === 'dm') {
    await prisma.channelRecipient.update({ where: { channelId_userId: { channelId: channel.id, userId: req.userId } }, data: { open: false } });
    emitToUser(req.userId, 'dm:delete', { channelId: channel.id });
    return res.json({ ok: true });
  }
  await prisma.channelRecipient.delete({ where: { channelId_userId: { channelId: channel.id, userId: req.userId } } });
  emitToUser(req.userId, 'dm:delete', { channelId: channel.id });
  const remaining = channel.recipients.filter((r) => r.userId !== req.userId).map((r) => r.userId);
  if (remaining.length === 0) {
    await prisma.channel.delete({ where: { id: channel.id } });
  } else {
    if (channel.ownerId === req.userId) await prisma.channel.update({ where: { id: channel.id }, data: { ownerId: remaining[0] } });
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
    await systemMessage(channel.id, req.userId, `${me.displayName} left the group.`, null, remaining);
    emitToUsers(remaining, 'dm:update', await dmPayload(channel.id));
  }
  res.json({ ok: true });
});

// ---------------------------------------------------------------- friends
async function pushRelationship(userId: string, targetId: string) {
  const rel = await relationshipPayload(userId, targetId);
  if (rel) emitToUser(userId, 'relationship:update', rel);
  else emitToUser(userId, 'relationship:remove', { userId: targetId });
}

socialRouter.get('/users/search', async (req, res) => {
  const { q } = parse(z.object({ q: z.string().trim().toLowerCase().min(1).max(32) }), req.query);
  const users = await prisma.user.findMany({ where: { username: { startsWith: q } }, take: 10 });
  res.json(users.map(publicUser));
});

socialRouter.post('/relationships', async (req, res) => {
  const body = parse(z.object({ username: z.string().trim().toLowerCase().min(1).max(32).optional(), userId: z.string().optional() }), req.body);
  const target = await prisma.user.findFirst({ where: body.userId ? { id: body.userId } : { username: body.username ?? '' } });
  if (!target) throw notFound("Hm, didn't work. Double check that the username is correct.");
  if (target.id === req.userId) throw badRequest("You can't add yourself as a friend");
  const [mine, theirs] = await Promise.all([
    prisma.relationship.findUnique({ where: { userId_targetId: { userId: req.userId, targetId: target.id } } }),
    prisma.relationship.findUnique({ where: { userId_targetId: { userId: target.id, targetId: req.userId } } }),
  ]);
  if (mine?.type === 'friend') throw badRequest("You're already friends with that user");
  if (mine?.type === 'blocked') throw badRequest('Unblock this user first');
  if (theirs?.type === 'blocked') throw notFound("Hm, didn't work. Double check that the username is correct.");

  if (theirs?.type === 'outgoing') {
    // They already asked us: accept.
    await prisma.$transaction([
      prisma.relationship.upsert({ where: { userId_targetId: { userId: req.userId, targetId: target.id } }, create: { userId: req.userId, targetId: target.id, type: 'friend' }, update: { type: 'friend' } }),
      prisma.relationship.update({ where: { userId_targetId: { userId: target.id, targetId: req.userId } }, data: { type: 'friend' } }),
    ]);
  } else {
    await prisma.$transaction([
      prisma.relationship.upsert({ where: { userId_targetId: { userId: req.userId, targetId: target.id } }, create: { userId: req.userId, targetId: target.id, type: 'outgoing' }, update: { type: 'outgoing' } }),
      prisma.relationship.upsert({ where: { userId_targetId: { userId: target.id, targetId: req.userId } }, create: { userId: target.id, targetId: req.userId, type: 'incoming' }, update: { type: 'incoming' } }),
    ]);
  }
  await Promise.all([pushRelationship(req.userId, target.id), pushRelationship(target.id, req.userId)]);
  res.json(await relationshipPayload(req.userId, target.id));
});

socialRouter.put('/relationships/:userId', async (req, res) => {
  const { type } = parse(z.object({ type: z.enum(['friend', 'blocked']) }), req.body);
  const targetId = req.params.userId;
  if (targetId === req.userId) throw badRequest('Nope');
  if (!(await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } }))) throw notFound('User not found');
  const theirs = await prisma.relationship.findUnique({ where: { userId_targetId: { userId: targetId, targetId: req.userId } } });

  if (type === 'friend') {
    const mine = await prisma.relationship.findUnique({ where: { userId_targetId: { userId: req.userId, targetId } } });
    if (mine?.type !== 'incoming') throw badRequest('No pending request from this user');
    await prisma.$transaction([
      prisma.relationship.update({ where: { userId_targetId: { userId: req.userId, targetId } }, data: { type: 'friend' } }),
      prisma.relationship.update({ where: { userId_targetId: { userId: targetId, targetId: req.userId } }, data: { type: 'friend' } }),
    ]);
  } else {
    await prisma.relationship.upsert({ where: { userId_targetId: { userId: req.userId, targetId } }, create: { userId: req.userId, targetId, type: 'blocked' }, update: { type: 'blocked' } });
    if (theirs && theirs.type !== 'blocked') await prisma.relationship.delete({ where: { userId_targetId: { userId: targetId, targetId: req.userId } } });
  }
  await Promise.all([pushRelationship(req.userId, targetId), pushRelationship(targetId, req.userId)]);
  res.json(await relationshipPayload(req.userId, targetId));
});

/** Remove a friend, cancel/decline a request, or unblock. */
socialRouter.delete('/relationships/:userId', async (req, res) => {
  const targetId = req.params.userId;
  const mine = await prisma.relationship.findUnique({ where: { userId_targetId: { userId: req.userId, targetId } } });
  if (!mine) return res.json({ ok: true });
  await prisma.relationship.delete({ where: { userId_targetId: { userId: req.userId, targetId } } });
  if (mine.type !== 'blocked') {
    await prisma.relationship.deleteMany({ where: { userId: targetId, targetId: req.userId, type: { not: 'blocked' } } });
  }
  await Promise.all([pushRelationship(req.userId, targetId), pushRelationship(targetId, req.userId)]);
  res.json({ ok: true });
});
