import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { ALL_PERMISSIONS, DEFAULT_EVERYONE_PERMISSIONS, Permissions, hasPermission } from '../../../shared/constants.js';
import { icontains, prisma } from '../db.js';
import { emitToServer, emitToUser, joinServerRoom, leaveServerRoom } from '../events.js';
import { HttpError, badRequest, forbidden, notFound, parse } from '../http.js';
import { channelPayload, loadMember, memberPayload, serverPayload } from '../payloads.js';
import { canModerate, getMemberContext, requireMember, requirePermission, type MemberContext } from '../permissions.js';
import { broadcastBoostChange, getUserLimits, serverPerks } from '../premium.js';
import { forceLeaveVoice, forceLeaveVoiceChannel } from '../realtime.js';
import { messageInclude, serializeMessage } from '../serializers.js';
import { removeStoredUrl, storage } from '../storage/index.js';
import { discardFiles, receiveFiles } from '../uploads.js';

export const serversRouter = Router();

const nameSchema = z.string().trim().min(1).max(100);
const channelNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .transform((s) => s.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-_]/g, '') || 'channel');

async function assertServerLimit(userId: string) {
  const limits = await getUserLimits(userId);
  const count = await prisma.member.count({ where: { userId } });
  if (count >= limits.maxServers) {
    throw forbidden(`You can be in up to ${limits.maxServers} servers`, 'SERVER_LIMIT', { limit: limits.maxServers, tier: limits.tier });
  }
}

async function broadcastServer(serverId: string) {
  // Each member may see different permissions, so send the generic part and
  // let clients refetch their own permissions via server:refresh.
  emitToServer(serverId, 'server:refresh', { serverId });
}

/** Send a system message ("X joined", "X pinned a message") to a channel. */
export async function systemMessage(channelId: string, authorId: string, content: string, serverId: string | null, recipientIds?: string[]) {
  const msg = await prisma.message.create({ data: { channelId, authorId, content, type: 'system' }, include: messageInclude });
  await prisma.channel.update({ where: { id: channelId }, data: { lastMessageAt: msg.createdAt } });
  const payload = { message: serializeMessage(msg) };
  if (serverId) emitToServer(serverId, 'message:create', payload);
  else for (const id of recipientIds ?? []) emitToUser(id, 'message:create', payload);
}

// ---------------------------------------------------------------- servers
serversRouter.post('/servers', async (req, res) => {
  const { name } = parse(z.object({ name: nameSchema }), req.body);
  await assertServerLimit(req.userId);
  const server = await prisma.$transaction(async (tx) => {
    const s = await tx.server.create({ data: { name, ownerId: req.userId } });
    await tx.role.create({ data: { serverId: s.id, name: '@everyone', isDefault: true, permissions: DEFAULT_EVERYONE_PERMISSIONS, position: 0, hoist: false } });
    await tx.role.create({ data: { serverId: s.id, name: 'Admin', color: '#ff7a59', permissions: Permissions.ADMINISTRATOR, position: 1 } });
    const text = await tx.category.create({ data: { serverId: s.id, name: 'Text Channels', position: 0 } });
    const voice = await tx.category.create({ data: { serverId: s.id, name: 'Voice Channels', position: 1 } });
    await tx.channel.create({ data: { serverId: s.id, categoryId: text.id, name: 'general', type: 'text', position: 0, topic: `Welcome to ${name}!` } });
    await tx.channel.create({ data: { serverId: s.id, categoryId: voice.id, name: 'Lounge', type: 'voice', position: 0 } });
    await tx.member.create({ data: { serverId: s.id, userId: req.userId } });
    return s;
  });
  joinServerRoom(req.userId, server.id);
  const payload = await serverPayload(server.id, req.userId);
  emitToUser(req.userId, 'server:create', payload);
  res.status(201).json(payload);
});

serversRouter.get('/servers/:id', async (req, res) => {
  const payload = await serverPayload(req.params.id, req.userId);
  if (!payload) throw notFound('Server not found');
  res.json(payload);
});

serversRouter.patch('/servers/:id', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_SERVER);
  const body = parse(
    z
      .object({
        name: nameSchema,
        vanityCode: z
          .string()
          .trim()
          .toLowerCase()
          .regex(/^[a-z0-9-]{3,32}$/, 'use 3–32 letters, numbers or dashes')
          .nullable(),
      })
      .partial(),
    req.body,
  );
  if (body.vanityCode) {
    const perks = await serverPerks(ctx.server.id);
    if (!perks.vanityUrl) throw forbidden('Custom invite links unlock at Amplify level 3', 'BOOST_LEVEL', { level: 3 });
    const taken = await prisma.server.findFirst({ where: { vanityCode: body.vanityCode, id: { not: ctx.server.id } } });
    const inviteTaken = await prisma.invite.findUnique({ where: { code: body.vanityCode } });
    if (taken || inviteTaken) throw badRequest('That invite link is taken');
  }
  await prisma.server.update({ where: { id: ctx.server.id }, data: body });
  await broadcastServer(ctx.server.id);
  res.json(await serverPayload(ctx.server.id, req.userId));
});

async function uploadServerImage(req: Request, res: Response, kind: 'icon' | 'banner') {
  const ctx = await requirePermission(String(req.params.id), req.userId, Permissions.MANAGE_SERVER);
  const perks = await serverPerks(ctx.server.id);
  if (kind === 'banner' && !perks.banner) throw forbidden('Server banners unlock at Amplify level 2', 'BOOST_LEVEL', { level: 2 });
  const [file] = await receiveFiles(req, res, { field: 'file', maxBytes: 10 * 1024 * 1024, imagesOnly: true });
  if (!file) throw badRequest('No file uploaded');
  if (kind === 'icon' && file.mimetype === 'image/gif' && !perks.animatedIcon) {
    discardFiles([file]);
    throw forbidden('Animated server icons unlock at Amplify level 1', 'BOOST_LEVEL', { level: 1 });
  }
  const stored = await storage.putFromTempFile(file.path, { folder: `servers/${kind}s`, filename: file.originalname, contentType: file.mimetype });
  const field = kind === 'icon' ? 'iconUrl' : 'bannerUrl';
  await prisma.server.update({ where: { id: ctx.server.id }, data: { [field]: stored.url } });
  await removeStoredUrl(ctx.server[field]);
  await broadcastServer(ctx.server.id);
  res.json(await serverPayload(ctx.server.id, req.userId));
}

serversRouter.put('/servers/:id/icon', (req, res) => uploadServerImage(req, res, 'icon'));
serversRouter.put('/servers/:id/banner', (req, res) => uploadServerImage(req, res, 'banner'));
serversRouter.delete('/servers/:id/images/:kind', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_SERVER);
  const field = req.params.kind === 'banner' ? 'bannerUrl' : 'iconUrl';
  await prisma.server.update({ where: { id: ctx.server.id }, data: { [field]: null } });
  await removeStoredUrl(ctx.server[field]);
  await broadcastServer(ctx.server.id);
  res.json(await serverPayload(ctx.server.id, req.userId));
});

serversRouter.delete('/servers/:id', async (req, res) => {
  const ctx = await requireMember(req.params.id, req.userId);
  if (!ctx.isOwner) throw forbidden('Only the owner can delete a server');
  const members = await prisma.member.findMany({ where: { serverId: ctx.server.id }, select: { userId: true } });
  for (const ch of await prisma.channel.findMany({ where: { serverId: ctx.server.id, type: 'voice' } })) forceLeaveVoiceChannel(ch.id);
  emitToServer(ctx.server.id, 'server:delete', { serverId: ctx.server.id });
  await prisma.server.delete({ where: { id: ctx.server.id } });
  for (const m of members) leaveServerRoom(m.userId, ctx.server.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- members
serversRouter.get('/servers/:id/members', async (req, res) => {
  await requireMember(req.params.id, req.userId);
  const members = await prisma.member.findMany({
    where: { serverId: req.params.id },
    include: { user: true, roles: { select: { roleId: true } } },
    orderBy: { joinedAt: 'asc' },
  });
  res.json(members.map(memberPayload));
});

async function removeMember(serverId: string, userId: string, event: 'leave' | 'kick' | 'ban') {
  forceLeaveVoice(userId, serverId);
  await prisma.member.delete({ where: { serverId_userId: { serverId, userId } } });
  await prisma.boost.updateMany({ where: { serverId, userId }, data: { serverId: null, assignedAt: null } });
  emitToServer(serverId, 'member:remove', { serverId, userId });
  emitToUser(userId, 'server:delete', { serverId, reason: event });
  leaveServerRoom(userId, serverId);
  await broadcastBoostChange([serverId]);
}

serversRouter.delete('/servers/:id/members/@me', async (req, res) => {
  const ctx = await requireMember(req.params.id, req.userId);
  if (ctx.isOwner) throw badRequest('Transfer ownership or delete the server before leaving');
  await removeMember(ctx.server.id, req.userId, 'leave');
  res.json({ ok: true });
});

serversRouter.delete('/servers/:id/members/:userId', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.KICK_MEMBERS);
  if (!(await canModerate(ctx, req.params.userId))) throw forbidden('You can only kick members below your highest role');
  if (!(await getMemberContext(ctx.server.id, req.params.userId))) throw notFound('Member not found');
  await removeMember(ctx.server.id, req.params.userId, 'kick');
  res.json({ ok: true });
});

serversRouter.patch('/servers/:id/members/:userId', async (req, res) => {
  const serverId = req.params.id;
  const targetId = req.params.userId === '@me' ? req.userId : req.params.userId;
  const body = parse(z.object({ nickname: z.string().trim().max(32).nullable(), roleIds: z.array(z.string()).max(50) }).partial(), req.body);
  const ctx = await requireMember(serverId, req.userId);
  const target = await prisma.member.findUnique({ where: { serverId_userId: { serverId, userId: targetId } }, include: { roles: true } });
  if (!target) throw notFound('Member not found');

  if (body.nickname !== undefined && targetId !== req.userId) {
    if (!hasPermission(ctx.perms, Permissions.MANAGE_SERVER) || !(await canModerate(ctx, targetId))) throw forbidden();
  }
  if (body.roleIds) {
    if (!hasPermission(ctx.perms, Permissions.MANAGE_ROLES)) throw forbidden();
    if (targetId !== req.userId && !(await canModerate(ctx, targetId))) throw forbidden('You can only manage members below your highest role');
    const roles = await prisma.role.findMany({ where: { serverId, isDefault: false } });
    const byId = new Map(roles.map((r) => [r.id, r]));
    const current = new Set(target.roles.map((r) => r.roleId));
    const next = new Set(body.roleIds.filter((id) => byId.has(id)));
    // Only roles below the actor's top role can be added or removed.
    for (const id of new Set([...current, ...next])) {
      if (current.has(id) !== next.has(id) && !ctx.isOwner && byId.get(id)!.position >= ctx.topPosition) {
        throw forbidden(`You can't assign or remove the ${byId.get(id)!.name} role`);
      }
    }
    await prisma.memberRole.deleteMany({ where: { memberId: target.id } });
    if (next.size) await prisma.memberRole.createMany({ data: [...next].map((roleId) => ({ memberId: target.id, roleId })) });
  }
  if (body.nickname !== undefined) await prisma.member.update({ where: { id: target.id }, data: { nickname: body.nickname || null } });

  const payload = await loadMember(serverId, targetId);
  emitToServer(serverId, 'member:update', payload);
  if (body.roleIds) emitToUser(targetId, 'server:refresh', { serverId });
  res.json(payload);
});

// ---------------------------------------------------------------- bans
serversRouter.get('/servers/:id/bans', async (req, res) => {
  await requirePermission(req.params.id, req.userId, Permissions.BAN_MEMBERS);
  const bans = await prisma.ban.findMany({ where: { serverId: req.params.id }, include: { user: true }, orderBy: { createdAt: 'desc' } });
  res.json(bans.map((b) => ({ userId: b.userId, reason: b.reason, createdAt: b.createdAt, user: { id: b.user.id, username: b.user.username, displayName: b.user.displayName, avatarUrl: b.user.avatarUrl } })));
});

serversRouter.post('/servers/:id/bans', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.BAN_MEMBERS);
  const body = parse(z.object({ userId: z.string(), reason: z.string().max(512).default('') }), req.body);
  if (body.userId === req.userId) throw badRequest("You can't ban yourself");
  if (!(await canModerate(ctx, body.userId))) throw forbidden('You can only ban members below your highest role');
  await prisma.ban.upsert({
    where: { serverId_userId: { serverId: ctx.server.id, userId: body.userId } },
    create: { serverId: ctx.server.id, userId: body.userId, reason: body.reason },
    update: { reason: body.reason },
  });
  if (await getMemberContext(ctx.server.id, body.userId)) await removeMember(ctx.server.id, body.userId, 'ban');
  res.json({ ok: true });
});

serversRouter.delete('/servers/:id/bans/:userId', async (req, res) => {
  await requirePermission(req.params.id, req.userId, Permissions.BAN_MEMBERS);
  await prisma.ban.deleteMany({ where: { serverId: req.params.id, userId: req.params.userId } });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- roles
const roleSchema = z.object({
  name: z.string().trim().min(1).max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  permissions: z.number().int().min(0).max(ALL_PERMISSIONS),
  hoist: z.boolean(),
});

function assertRoleEditable(ctx: MemberContext, role: { position: number; isDefault: boolean }) {
  if (!ctx.isOwner && !role.isDefault && role.position >= ctx.topPosition) throw forbidden('You can only edit roles below your highest role');
}

function assertGrantable(ctx: MemberContext, permissions: number) {
  // You can't grant permissions you don't have yourself.
  if (!ctx.isOwner && (permissions & ~ctx.perms) !== 0) throw forbidden("You can't grant permissions you don't have");
}

serversRouter.post('/servers/:id/roles', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_ROLES);
  const body = parse(roleSchema.partial(), req.body);
  assertGrantable(ctx, body.permissions ?? 0);
  // New roles go directly above @everyone (shift others up).
  await prisma.role.updateMany({ where: { serverId: ctx.server.id, isDefault: false }, data: { position: { increment: 1 } } });
  const role = await prisma.role.create({
    data: {
      serverId: ctx.server.id,
      name: body.name ?? 'new role',
      color: body.color ?? '#9aa7b4',
      permissions: body.permissions ?? 0,
      hoist: body.hoist ?? true,
      position: 1,
    },
  });
  await broadcastServer(ctx.server.id);
  res.status(201).json(role);
});

serversRouter.patch('/roles/:roleId', async (req, res) => {
  const role = await prisma.role.findUnique({ where: { id: req.params.roleId } });
  if (!role) throw notFound('Role not found');
  const ctx = await requirePermission(role.serverId, req.userId, Permissions.MANAGE_ROLES);
  assertRoleEditable(ctx, role);
  const body = parse(roleSchema.partial(), req.body);
  if (body.permissions !== undefined) assertGrantable(ctx, body.permissions);
  if (role.isDefault) delete body.name;
  const updated = await prisma.role.update({ where: { id: role.id }, data: body });
  await broadcastServer(role.serverId);
  res.json(updated);
});

serversRouter.delete('/roles/:roleId', async (req, res) => {
  const role = await prisma.role.findUnique({ where: { id: req.params.roleId } });
  if (!role) throw notFound('Role not found');
  if (role.isDefault) throw badRequest("The @everyone role can't be deleted");
  const ctx = await requirePermission(role.serverId, req.userId, Permissions.MANAGE_ROLES);
  assertRoleEditable(ctx, role);
  await prisma.role.delete({ where: { id: role.id } });
  await broadcastServer(role.serverId);
  res.json({ ok: true });
});

serversRouter.put('/servers/:id/roles/order', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_ROLES);
  // ids from highest to lowest (excluding @everyone)
  const { ids } = parse(z.object({ ids: z.array(z.string()).max(250) }), req.body);
  const roles = await prisma.role.findMany({ where: { serverId: ctx.server.id, isDefault: false } });
  if (ids.length !== roles.length || !roles.every((r) => ids.includes(r.id))) throw badRequest('Role list mismatch');
  const newPos = new Map(ids.map((id, i) => [id, ids.length - i]));
  if (!ctx.isOwner) {
    for (const r of roles) {
      const moved = newPos.get(r.id) !== r.position;
      if (moved && (r.position >= ctx.topPosition || newPos.get(r.id)! >= ctx.topPosition)) throw forbidden("You can't move roles above your own");
    }
  }
  await prisma.$transaction(ids.map((id) => prisma.role.update({ where: { id }, data: { position: newPos.get(id)! } })));
  await broadcastServer(ctx.server.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- categories & channels
serversRouter.post('/servers/:id/categories', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_CHANNELS);
  const { name } = parse(z.object({ name: nameSchema }), req.body);
  const count = await prisma.category.count({ where: { serverId: ctx.server.id } });
  const cat = await prisma.category.create({ data: { serverId: ctx.server.id, name, position: count } });
  await broadcastServer(ctx.server.id);
  res.status(201).json(cat);
});

serversRouter.patch('/categories/:id', async (req, res) => {
  const cat = await prisma.category.findUnique({ where: { id: req.params.id } });
  if (!cat) throw notFound();
  await requirePermission(cat.serverId, req.userId, Permissions.MANAGE_CHANNELS);
  const { name } = parse(z.object({ name: nameSchema }), req.body);
  await prisma.category.update({ where: { id: cat.id }, data: { name } });
  await broadcastServer(cat.serverId);
  res.json({ ok: true });
});

serversRouter.delete('/categories/:id', async (req, res) => {
  const cat = await prisma.category.findUnique({ where: { id: req.params.id } });
  if (!cat) throw notFound();
  await requirePermission(cat.serverId, req.userId, Permissions.MANAGE_CHANNELS);
  await prisma.category.delete({ where: { id: cat.id } });
  await broadcastServer(cat.serverId);
  res.json({ ok: true });
});

serversRouter.post('/servers/:id/channels', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_CHANNELS);
  const body = parse(
    z.object({ name: z.string().trim().min(1).max(100), type: z.enum(['text', 'voice']).default('text'), categoryId: z.string().nullable().optional(), topic: z.string().max(1024).optional() }),
    req.body,
  );
  if (body.categoryId && !(await prisma.category.findFirst({ where: { id: body.categoryId, serverId: ctx.server.id } }))) throw badRequest('Unknown category');
  const name = body.type === 'text' ? channelNameSchema.parse(body.name) : body.name;
  const count = await prisma.channel.count({ where: { serverId: ctx.server.id, categoryId: body.categoryId ?? null } });
  const channel = await prisma.channel.create({
    data: { serverId: ctx.server.id, categoryId: body.categoryId ?? null, name, type: body.type, topic: body.topic ?? '', position: count },
  });
  emitToServer(ctx.server.id, 'channel:create', channelPayload(channel));
  res.status(201).json(channelPayload(channel));
});

serversRouter.patch('/channels/:id', async (req, res) => {
  const channel = await prisma.channel.findUnique({ where: { id: req.params.id } });
  if (!channel?.serverId) throw notFound('Channel not found');
  await requirePermission(channel.serverId, req.userId, Permissions.MANAGE_CHANNELS);
  const body = parse(z.object({ name: z.string().trim().min(1).max(100), topic: z.string().max(1024) }).partial(), req.body);
  const name = body.name ? (channel.type === 'text' ? channelNameSchema.parse(body.name) : body.name) : undefined;
  const updated = await prisma.channel.update({ where: { id: channel.id }, data: { name, topic: body.topic } });
  emitToServer(channel.serverId, 'channel:update', channelPayload(updated));
  res.json(channelPayload(updated));
});

serversRouter.delete('/channels/:id', async (req, res) => {
  const channel = await prisma.channel.findUnique({ where: { id: req.params.id } });
  if (!channel?.serverId) throw notFound('Channel not found');
  await requirePermission(channel.serverId, req.userId, Permissions.MANAGE_CHANNELS);
  if (channel.type === 'voice') forceLeaveVoiceChannel(channel.id);
  await prisma.channel.delete({ where: { id: channel.id } });
  emitToServer(channel.serverId, 'channel:delete', { serverId: channel.serverId, channelId: channel.id });
  res.json({ ok: true });
});

/** Drag-and-drop reorder: full new ordering of categories and channels. */
serversRouter.put('/servers/:id/layout', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.MANAGE_CHANNELS);
  const body = parse(
    z.object({
      categories: z.array(z.object({ id: z.string(), position: z.number().int().min(0) })).max(100),
      channels: z.array(z.object({ id: z.string(), categoryId: z.string().nullable(), position: z.number().int().min(0) })).max(500),
    }),
    req.body,
  );
  const [cats, chans] = await Promise.all([
    prisma.category.findMany({ where: { serverId: ctx.server.id }, select: { id: true } }),
    prisma.channel.findMany({ where: { serverId: ctx.server.id }, select: { id: true } }),
  ]);
  const catIds = new Set(cats.map((c) => c.id));
  const chanIds = new Set(chans.map((c) => c.id));
  if (!body.categories.every((c) => catIds.has(c.id)) || !body.channels.every((c) => chanIds.has(c.id) && (c.categoryId === null || catIds.has(c.categoryId)))) {
    throw badRequest('Layout references unknown channels');
  }
  await prisma.$transaction([
    ...body.categories.map((c) => prisma.category.update({ where: { id: c.id }, data: { position: c.position } })),
    ...body.channels.map((c) => prisma.channel.update({ where: { id: c.id }, data: { position: c.position, categoryId: c.categoryId } })),
  ]);
  emitToServer(ctx.server.id, 'server:layout', { serverId: ctx.server.id, ...body });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- emoji & stickers
async function uploadAsset(req: Request, res: Response, kind: 'emoji' | 'sticker') {
  const ctx = await requirePermission(String(req.params.id), req.userId, Permissions.MANAGE_EMOJIS);
  const perks = await serverPerks(ctx.server.id);
  const count = kind === 'emoji' ? await prisma.emoji.count({ where: { serverId: ctx.server.id } }) : await prisma.sticker.count({ where: { serverId: ctx.server.id } });
  const max = kind === 'emoji' ? perks.emojiSlots : perks.stickerSlots;
  if (count >= max) throw forbidden(`This server has used all ${max} ${kind} slots. Amplify the server to unlock more.`, 'BOOST_LEVEL', { level: perks.level + 1 });
  const [file] = await receiveFiles(req, res, { field: 'file', maxBytes: kind === 'emoji' ? 256 * 1024 : 512 * 1024, imagesOnly: true });
  if (!file) throw badRequest('No file uploaded');
  let name: string;
  try {
    name = parse(z.object({ name: z.string().trim().regex(/^[A-Za-z0-9_]{2,32}$/, 'use 2–32 letters, numbers or _') }), req.body).name;
  } catch (e) {
    discardFiles([file]);
    throw e;
  }
  const stored = await storage.putFromTempFile(file.path, { folder: kind === 'emoji' ? 'emojis' : 'stickers', filename: file.originalname, contentType: file.mimetype });
  if (kind === 'emoji') {
    await prisma.emoji.create({ data: { serverId: ctx.server.id, name, url: stored.url, animated: file.mimetype === 'image/gif' } });
  } else {
    await prisma.sticker.create({ data: { serverId: ctx.server.id, name, url: stored.url } });
  }
  await broadcastServer(ctx.server.id);
  res.status(201).json(await serverPayload(ctx.server.id, req.userId));
}

serversRouter.post('/servers/:id/emojis', (req, res) => uploadAsset(req, res, 'emoji'));
serversRouter.post('/servers/:id/stickers', (req, res) => uploadAsset(req, res, 'sticker'));

serversRouter.delete('/emojis/:id', async (req, res) => {
  const emoji = await prisma.emoji.findUnique({ where: { id: req.params.id } });
  if (!emoji) throw notFound();
  await requirePermission(emoji.serverId, req.userId, Permissions.MANAGE_EMOJIS);
  await prisma.emoji.delete({ where: { id: emoji.id } });
  await removeStoredUrl(emoji.url);
  await broadcastServer(emoji.serverId);
  res.json({ ok: true });
});

serversRouter.delete('/stickers/:id', async (req, res) => {
  const sticker = await prisma.sticker.findUnique({ where: { id: req.params.id } });
  if (!sticker) throw notFound();
  await requirePermission(sticker.serverId, req.userId, Permissions.MANAGE_EMOJIS);
  await prisma.sticker.delete({ where: { id: sticker.id } });
  await removeStoredUrl(sticker.url);
  await broadcastServer(sticker.serverId);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- invites
function inviteCode() {
  return crypto.randomBytes(6).toString('base64url').replace(/[-_]/g, 'x').slice(0, 8);
}

serversRouter.post('/servers/:id/invites', async (req, res) => {
  const ctx = await requirePermission(req.params.id, req.userId, Permissions.CREATE_INVITE);
  const body = parse(
    z.object({
      maxAgeSeconds: z.number().int().min(0).max(30 * 24 * 3600).default(7 * 24 * 3600),
      maxUses: z.number().int().min(0).max(1000).default(0),
    }),
    req.body ?? {},
  );
  const invite = await prisma.invite.create({
    data: {
      code: inviteCode(),
      serverId: ctx.server.id,
      creatorId: req.userId,
      maxUses: body.maxUses || null,
      expiresAt: body.maxAgeSeconds ? new Date(Date.now() + body.maxAgeSeconds * 1000) : null,
    },
  });
  res.status(201).json(invite);
});

serversRouter.get('/servers/:id/invites', async (req, res) => {
  await requirePermission(req.params.id, req.userId, Permissions.MANAGE_SERVER);
  const invites = await prisma.invite.findMany({ where: { serverId: req.params.id }, include: { creator: true }, orderBy: { createdAt: 'desc' } });
  res.json(invites.map((i) => ({ code: i.code, uses: i.uses, maxUses: i.maxUses, expiresAt: i.expiresAt, createdAt: i.createdAt, creator: { id: i.creator.id, displayName: i.creator.displayName } })));
});

serversRouter.delete('/invites/:code', async (req, res) => {
  const invite = await prisma.invite.findUnique({ where: { code: req.params.code } });
  if (!invite) throw notFound('Invite not found');
  if (invite.creatorId !== req.userId) await requirePermission(invite.serverId, req.userId, Permissions.MANAGE_SERVER);
  await prisma.invite.delete({ where: { code: invite.code } });
  res.json({ ok: true });
});

async function resolveInvite(code: string) {
  const invite = await prisma.invite.findUnique({ where: { code }, include: { server: true } });
  if (invite) {
    const expired = (invite.expiresAt && invite.expiresAt < new Date()) || (invite.maxUses && invite.uses >= invite.maxUses);
    return expired ? null : { invite, server: invite.server };
  }
  const server = await prisma.server.findUnique({ where: { vanityCode: code.toLowerCase() } });
  if (server && (await serverPerks(server.id)).vanityUrl) return { invite: null, server };
  return null;
}

serversRouter.get('/invites/:code', async (req, res) => {
  const resolved = await resolveInvite(req.params.code);
  if (!resolved) throw new HttpError(404, 'This invite is invalid or has expired', 'INVITE_INVALID');
  const { server } = resolved;
  const memberCount = await prisma.member.count({ where: { serverId: server.id } });
  const already = await prisma.member.findUnique({ where: { serverId_userId: { serverId: server.id, userId: req.userId } } });
  res.json({ code: req.params.code, server: { id: server.id, name: server.name, iconUrl: server.iconUrl }, memberCount, alreadyMember: !!already });
});

serversRouter.post('/invites/:code', async (req, res) => {
  const resolved = await resolveInvite(req.params.code);
  if (!resolved) throw new HttpError(404, 'This invite is invalid or has expired', 'INVITE_INVALID');
  const { server, invite } = resolved;
  const existing = await prisma.member.findUnique({ where: { serverId_userId: { serverId: server.id, userId: req.userId } } });
  if (existing) return res.json(await serverPayload(server.id, req.userId));
  if (await prisma.ban.findUnique({ where: { serverId_userId: { serverId: server.id, userId: req.userId } } })) throw forbidden('You are banned from this server');
  await assertServerLimit(req.userId);
  await prisma.member.create({ data: { serverId: server.id, userId: req.userId } });
  if (invite) await prisma.invite.update({ where: { code: invite.code }, data: { uses: { increment: 1 } } });
  joinServerRoom(req.userId, server.id);
  emitToServer(server.id, 'member:add', await loadMember(server.id, req.userId));
  const firstText = await prisma.channel.findFirst({ where: { serverId: server.id, type: 'text' }, orderBy: [{ position: 'asc' }] });
  const me = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
  if (firstText) await systemMessage(firstText.id, req.userId, `${me.displayName} joined the server.`, server.id);
  const payload = await serverPayload(server.id, req.userId);
  emitToUser(req.userId, 'server:create', payload);
  res.json(payload);
});

// ---------------------------------------------------------------- boosts
serversRouter.get('/boosts/me', async (req, res) => {
  const boosts = await prisma.boost.findMany({
    where: { userId: req.userId, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    include: { server: { select: { id: true, name: true, iconUrl: true } } },
    orderBy: { createdAt: 'asc' },
  });
  res.json(boosts.map((b) => ({ id: b.id, source: b.source, server: b.server, expiresAt: b.expiresAt, assignedAt: b.assignedAt })));
});

serversRouter.put('/boosts/:id', async (req, res) => {
  const { serverId } = parse(z.object({ serverId: z.string().nullable() }), req.body);
  const boost = await prisma.boost.findFirst({ where: { id: req.params.id, userId: req.userId } });
  if (!boost) throw notFound('Boost not found');
  if (boost.expiresAt && boost.expiresAt < new Date()) throw badRequest('This boost has expired');
  if (serverId) await requireMember(serverId, req.userId);
  await prisma.boost.update({ where: { id: boost.id }, data: { serverId, assignedAt: serverId ? new Date() : null } });
  await broadcastBoostChange([boost.serverId, serverId]);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- search
serversRouter.get('/servers/:id/search', async (req, res) => {
  await requireMember(req.params.id, req.userId);
  const q = parse(
    z.object({
      q: z.string().trim().max(200).default(''),
      authorId: z.string().optional(),
      channelId: z.string().optional(),
      has: z.enum(['file', 'image', 'link']).optional(),
      offset: z.coerce.number().int().min(0).max(5000).default(0),
    }),
    req.query,
  );
  if (!q.q && !q.authorId && !q.has) return res.json({ total: 0, results: [] });
  const where = {
    channel: { serverId: req.params.id },
    type: 'default',
    ...(q.channelId ? { channelId: q.channelId } : {}),
    ...(q.authorId ? { authorId: q.authorId } : {}),
    ...(q.q ? { content: icontains(q.q) } : {}),
    ...(q.has === 'file' ? { attachments: { some: {} } } : {}),
    ...(q.has === 'image' ? { attachments: { some: { contentType: { startsWith: 'image/' } } } } : {}),
    ...(q.has === 'link' ? { content: { contains: 'http' } } : {}),
  };
  const [total, results] = await Promise.all([
    prisma.message.count({ where }),
    prisma.message.findMany({ where, include: messageInclude, orderBy: { createdAt: 'desc' }, take: 25, skip: q.offset }),
  ]);
  res.json({ total, results: results.map(serializeMessage) });
});

