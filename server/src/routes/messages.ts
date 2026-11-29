import type { Channel } from '@prisma/client';
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { Permissions, TIER_LIMITS, hasPermission, type Tier } from '../../../shared/constants.js';
import { prisma } from '../db.js';
import { emitToServer, emitToUser, emitToUsers } from '../events.js';
import { badRequest, forbidden, notFound, parse } from '../http.js';
import { fetchPreview, extractUrls } from '../linkPreview.js';
import { dmPayload } from '../payloads.js';
import { channelPerms, isBlockedBetween, requireChannelAccess } from '../permissions.js';
import { getUserTier, uploadLimitFor } from '../premium.js';
import { messageInclude, serializeMessage } from '../serializers.js';
import { removeStoredUrl, storage } from '../storage/index.js';
import { discardFiles, imageSize, receiveFiles, safeFilename } from '../uploads.js';
import { systemMessage } from './servers.js';

export const messagesRouter = Router();

const USER_MENTION = /<@!?([a-z0-9]{10,40})>/g;
const ROLE_MENTION = /<@&([a-z0-9]{10,40})>/g;
const CUSTOM_EMOJI = /<a?:([A-Za-z0-9_]{2,32}):([a-z0-9]{10,40})>/g;
const EVERYONE = /(^|\s)@(everyone|here)\b/;

function emitForChannel(channel: Channel, recipientIds: string[] | null, event: string, payload: unknown) {
  if (channel.serverId) emitToServer(channel.serverId, event, payload);
  else emitToUsers(recipientIds ?? [], event, payload);
}

/** Custom emoji from other servers need Chorus (and membership in that server). */
async function assertEmojiAllowed(userId: string, emojiIds: string[], channelServerId: string | null, tier: Tier) {
  if (emojiIds.length === 0) return;
  const emojis = await prisma.emoji.findMany({ where: { id: { in: emojiIds } }, select: { id: true, serverId: true } });
  const foreign = emojis.filter((e) => e.serverId !== channelServerId);
  if (foreign.length === 0) return;
  if (!TIER_LIMITS[tier].emojiEverywhere) {
    throw forbidden('Using custom emoji from other servers is a Chorus perk', 'PREMIUM_EMOJI', { tier });
  }
  const memberOf = await prisma.member.findMany({ where: { userId, serverId: { in: foreign.map((e) => e.serverId) } }, select: { serverId: true } });
  const allowed = new Set(memberOf.map((m) => m.serverId));
  if (!foreign.every((e) => allowed.has(e.serverId))) throw forbidden('You can only use emoji from servers you are in');
}

async function parseMentions(content: string, channel: Channel, perms: number) {
  const mentions = [...new Set([...content.matchAll(USER_MENTION)].map((m) => m[1]))].slice(0, 50);
  let mentionRoles: string[] = [];
  let mentionEveryone = false;
  if (channel.serverId) {
    const roleIds = [...new Set([...content.matchAll(ROLE_MENTION)].map((m) => m[1]))];
    if (roleIds.length) {
      const roles = await prisma.role.findMany({ where: { id: { in: roleIds }, serverId: channel.serverId }, select: { id: true } });
      mentionRoles = roles.map((r) => r.id);
    }
    mentionEveryone = EVERYONE.test(content) && hasPermission(perms, Permissions.MENTION_EVERYONE);
  }
  return { mentions, mentionRoles, mentionEveryone };
}

/** Bump unread mention badges for everyone this message notifies. */
async function bumpMentionCounts(channel: Channel, authorId: string, createdAt: Date, recipientIds: string[] | null, m: { mentions: string[]; mentionRoles: string[]; mentionEveryone: boolean }) {
  const targets = new Set<string>();
  if (!channel.serverId) {
    for (const id of recipientIds ?? []) targets.add(id);
  } else {
    if (m.mentionEveryone) {
      for (const mem of await prisma.member.findMany({ where: { serverId: channel.serverId }, select: { userId: true } })) targets.add(mem.userId);
    } else {
      const members = await prisma.member.findMany({ where: { serverId: channel.serverId, userId: { in: m.mentions } }, select: { userId: true } });
      for (const mem of members) targets.add(mem.userId);
      if (m.mentionRoles.length) {
        const withRole = await prisma.memberRole.findMany({ where: { roleId: { in: m.mentionRoles } }, select: { member: { select: { userId: true } } } });
        for (const r of withRole) targets.add(r.member.userId);
      }
    }
  }
  targets.delete(authorId);
  if (targets.size === 0) return;
  const ids = [...targets];
  const existing = await prisma.readState.findMany({ where: { channelId: channel.id, userId: { in: ids } }, select: { userId: true } });
  const have = new Set(existing.map((e) => e.userId));
  await prisma.readState.updateMany({ where: { channelId: channel.id, userId: { in: [...have] } }, data: { mentionCount: { increment: 1 } } });
  const missing = ids.filter((id) => !have.has(id));
  if (missing.length) {
    await prisma.readState.createMany({ data: missing.map((userId) => ({ userId, channelId: channel.id, mentionCount: 1, lastReadAt: new Date(createdAt.getTime() - 1) })) });
  }
}

async function attachPreviews(messageId: string, content: string, channel: Channel, recipientIds: string[] | null) {
  const urls = extractUrls(content);
  const embeds = urls.length ? (await Promise.all(urls.map(fetchPreview))).filter(Boolean) : [];
  const current = await prisma.message.findUnique({ where: { id: messageId }, select: { content: true, embeds: true } });
  if (!current || current.content !== content) return; // edited or deleted meanwhile
  if (current.embeds === JSON.stringify(embeds)) return;
  const updated = await prisma.message.update({ where: { id: messageId }, data: { embeds: JSON.stringify(embeds) }, include: messageInclude });
  emitForChannel(channel, recipientIds, 'message:update', { message: serializeMessage(updated) });
}

// ---------------------------------------------------------------- history
messagesRouter.get('/channels/:id/messages', async (req, res) => {
  const access = await requireChannelAccess(req.params.id, req.userId);
  const q = parse(z.object({ before: z.string().optional(), around: z.string().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
  const channelId = access.channel.id;

  if (q.around) {
    const pivot = await prisma.message.findFirst({ where: { id: q.around, channelId } });
    if (!pivot) throw notFound('Message not found');
    const half = Math.floor(q.limit / 2);
    const [older, newer] = await Promise.all([
      prisma.message.findMany({ where: { channelId, createdAt: { lte: pivot.createdAt }, id: { not: pivot.id } }, include: messageInclude, orderBy: { createdAt: 'desc' }, take: half }),
      prisma.message.findMany({ where: { channelId, createdAt: { gte: pivot.createdAt } }, include: messageInclude, orderBy: { createdAt: 'asc' }, take: half + 1 }),
    ]);
    return res.json({ messages: [...older.reverse(), ...newer].map(serializeMessage), hasMore: older.length === half, hasNewer: newer.length === half + 1 });
  }

  let where: object = { channelId };
  if (q.before) {
    const pivot = await prisma.message.findFirst({ where: { id: q.before, channelId }, select: { createdAt: true, id: true } });
    if (pivot) where = { channelId, OR: [{ createdAt: { lt: pivot.createdAt } }, { createdAt: pivot.createdAt, id: { lt: pivot.id } }] };
  }
  const rows = await prisma.message.findMany({ where, include: messageInclude, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: q.limit });
  res.json({ messages: rows.reverse().map(serializeMessage), hasMore: rows.length === q.limit, hasNewer: false });
});

messagesRouter.get('/channels/:id/pins', async (req, res) => {
  const access = await requireChannelAccess(req.params.id, req.userId);
  const rows = await prisma.message.findMany({ where: { channelId: access.channel.id, pinned: true }, include: messageInclude, orderBy: { createdAt: 'desc' }, take: 50 });
  res.json(rows.map(serializeMessage));
});

// ---------------------------------------------------------------- send
const sendSchema = z.object({
  content: z.string().default(''),
  replyToId: z.string().optional().nullable(),
  stickerId: z.string().optional().nullable(),
  nonce: z.string().max(64).optional(),
});

messagesRouter.post('/channels/:id/messages', async (req: Request, res: Response) => {
  const access = await requireChannelAccess(String(req.params.id), req.userId);
  const { channel, recipientIds } = access;
  const perms = channelPerms(access);
  if (channel.type === 'voice') throw badRequest("You can't send messages in a voice channel");
  if (!hasPermission(perms, Permissions.SEND_MESSAGES)) throw forbidden('You cannot send messages in this channel');
  if (channel.type === 'dm') {
    const other = recipientIds!.find((id) => id !== req.userId);
    if (other && (await isBlockedBetween(req.userId, other))) throw forbidden("You can't message this user");
  }

  let files: Express.Multer.File[] = [];
  if (req.is('multipart/form-data')) {
    if (!hasPermission(perms, Permissions.ATTACH_FILES)) throw forbidden('You cannot attach files in this channel');
    const { limit, tier } = await uploadLimitFor(req.userId, channel.serverId);
    files = await receiveFiles(req, res, { field: 'files', maxBytes: limit, maxFiles: 10, tier });
  }

  try {
    const body = parse(sendSchema, req.body);
    const content = body.content.replace(/\r\n/g, '\n').trim();
    const tier = await getUserTier(req.userId);
    const maxLen = TIER_LIMITS[tier].messageLength;
    if (content.length > maxLen) {
      throw badRequest(`Messages can be up to ${maxLen} characters`, 'MESSAGE_TOO_LONG', { limit: maxLen, tier });
    }
    if (!content && files.length === 0 && !body.stickerId) throw badRequest('Message is empty');

    await assertEmojiAllowed(req.userId, [...content.matchAll(CUSTOM_EMOJI)].map((m) => m[2]), channel.serverId, tier);

    let stickerId: string | null = null;
    if (body.stickerId) {
      const sticker = await prisma.sticker.findUnique({ where: { id: body.stickerId } });
      if (!sticker) throw badRequest('Unknown sticker');
      if (sticker.serverId !== channel.serverId) {
        if (!TIER_LIMITS[tier].emojiEverywhere) throw forbidden('Using stickers from other servers is a Chorus perk', 'PREMIUM_EMOJI', { tier });
        if (!(await prisma.member.findUnique({ where: { serverId_userId: { serverId: sticker.serverId, userId: req.userId } } }))) throw forbidden();
      }
      stickerId = sticker.id;
    }

    let replyToId: string | null = null;
    if (body.replyToId) {
      const target = await prisma.message.findFirst({ where: { id: body.replyToId, channelId: channel.id }, select: { id: true } });
      replyToId = target?.id ?? null;
    }

    const mentionInfo = await parseMentions(content, channel, perms);
    const stored = await Promise.all(
      files.map(async (f) => {
        const size = f.mimetype.startsWith('image/') ? imageSize(f.path) : null;
        const s = await storage.putFromTempFile(f.path, { folder: 'attachments', filename: f.originalname, contentType: f.mimetype });
        return { url: s.url, filename: safeFilename(f.originalname), size: f.size, contentType: f.mimetype || 'application/octet-stream', width: size?.width ?? null, height: size?.height ?? null };
      }),
    );
    files = [];

    const message = await prisma.message.create({
      data: {
        channelId: channel.id,
        authorId: req.userId,
        content,
        replyToId,
        stickerId,
        mentions: JSON.stringify(mentionInfo.mentions),
        mentionRoles: JSON.stringify(mentionInfo.mentionRoles),
        mentionEveryone: mentionInfo.mentionEveryone,
        attachments: { create: stored },
      },
      include: messageInclude,
    });
    await prisma.channel.update({ where: { id: channel.id }, data: { lastMessageAt: message.createdAt } });
    await prisma.readState.upsert({
      where: { userId_channelId: { userId: req.userId, channelId: channel.id } },
      create: { userId: req.userId, channelId: channel.id, lastReadAt: message.createdAt },
      update: { lastReadAt: message.createdAt, mentionCount: 0 },
    });

    if (!channel.serverId) {
      // Re-open the DM for anyone who closed it.
      const closed = await prisma.channelRecipient.findMany({ where: { channelId: channel.id, open: false } });
      if (closed.length) {
        await prisma.channelRecipient.updateMany({ where: { channelId: channel.id, open: false }, data: { open: true } });
        const dm = await dmPayload(channel.id);
        for (const r of closed) emitToUser(r.userId, 'dm:create', dm);
      }
    }

    const payload = { message: serializeMessage(message), nonce: body.nonce };
    emitForChannel(channel, recipientIds, 'message:create', payload);
    await bumpMentionCounts(channel, req.userId, message.createdAt, recipientIds, mentionInfo);
    res.status(201).json(payload);

    if (content.includes('http')) void attachPreviews(message.id, content, channel, recipientIds).catch(() => {});
  } catch (err) {
    discardFiles(files);
    throw err;
  }
});

// ---------------------------------------------------------------- edit / delete
async function loadMessage(id: string, userId: string) {
  const message = await prisma.message.findUnique({ where: { id } });
  if (!message) throw notFound('Message not found');
  const access = await requireChannelAccess(message.channelId, userId);
  return { message, access };
}

messagesRouter.patch('/messages/:id', async (req, res) => {
  const { message, access } = await loadMessage(req.params.id, req.userId);
  if (message.authorId !== req.userId || message.type !== 'default') throw forbidden('You can only edit your own messages');
  const { content: raw } = parse(z.object({ content: z.string() }), req.body);
  const content = raw.replace(/\r\n/g, '\n').trim();
  const tier = await getUserTier(req.userId);
  const maxLen = TIER_LIMITS[tier].messageLength;
  if (content.length > maxLen) throw badRequest(`Messages can be up to ${maxLen} characters`, 'MESSAGE_TOO_LONG', { limit: maxLen, tier });
  const hasAttachments = (await prisma.attachment.count({ where: { messageId: message.id } })) > 0;
  if (!content && !hasAttachments && !message.stickerId) throw badRequest('Message is empty');
  await assertEmojiAllowed(req.userId, [...content.matchAll(CUSTOM_EMOJI)].map((m) => m[2]), access.channel.serverId, tier);
  const mentionInfo = await parseMentions(content, access.channel, channelPerms(access));
  const updated = await prisma.message.update({
    where: { id: message.id },
    data: {
      content,
      editedAt: new Date(),
      mentions: JSON.stringify(mentionInfo.mentions),
      mentionRoles: JSON.stringify(mentionInfo.mentionRoles),
      mentionEveryone: mentionInfo.mentionEveryone,
      embeds: extractUrls(content).length ? message.embeds : '[]',
    },
    include: messageInclude,
  });
  emitForChannel(access.channel, access.recipientIds, 'message:update', { message: serializeMessage(updated) });
  res.json(serializeMessage(updated));
  if (content.includes('http')) void attachPreviews(message.id, content, access.channel, access.recipientIds).catch(() => {});
});

messagesRouter.delete('/messages/:id', async (req, res) => {
  const { message, access } = await loadMessage(req.params.id, req.userId);
  const canManage = access.ctx ? hasPermission(access.ctx.perms, Permissions.MANAGE_MESSAGES) : false;
  if (message.authorId !== req.userId && !canManage) throw forbidden('You can only delete your own messages');
  const attachments = await prisma.attachment.findMany({ where: { messageId: message.id } });
  await prisma.message.delete({ where: { id: message.id } });
  for (const a of attachments) void removeStoredUrl(a.url);
  emitForChannel(access.channel, access.recipientIds, 'message:delete', { id: message.id, channelId: message.channelId });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- pins
async function setPinned(req: Request, res: Response, pinned: boolean) {
  const { message, access } = await loadMessage(String(req.params.id), req.userId);
  if (access.ctx && !hasPermission(access.ctx.perms, Permissions.MANAGE_MESSAGES)) throw forbidden('You need the Delete & Pin Messages permission');
  if (message.type !== 'default') throw badRequest("System messages can't be pinned");
  if (pinned && (await prisma.message.count({ where: { channelId: message.channelId, pinned: true } })) >= 50) throw badRequest('This channel already has 50 pins');
  const updated = await prisma.message.update({ where: { id: message.id }, data: { pinned }, include: messageInclude });
  emitForChannel(access.channel, access.recipientIds, 'message:update', { message: serializeMessage(updated) });
  if (pinned) {
    const me = await prisma.user.findUniqueOrThrow({ where: { id: req.userId } });
    await systemMessage(message.channelId, req.userId, `${me.displayName} pinned a message to this channel.`, access.channel.serverId, access.recipientIds ?? undefined);
  }
  res.json({ ok: true });
}

messagesRouter.put('/messages/:id/pin', (req, res) => setPinned(req, res, true));
messagesRouter.delete('/messages/:id/pin', (req, res) => setPinned(req, res, false));

// ---------------------------------------------------------------- reactions
const emojiParam = z
  .string()
  .min(1)
  .max(64)
  .refine((s) => /^[A-Za-z0-9_]{2,32}:[a-z0-9]{10,40}$/.test(s) || (!/[\s<>]/.test(s) && [...s].length <= 8), 'Invalid emoji');

messagesRouter.put('/messages/:id/reactions/:emoji', async (req, res) => {
  const emoji = parse(emojiParam, decodeURIComponent(req.params.emoji));
  const isSuper = req.query.super === '1';
  const { message, access } = await loadMessage(req.params.id, req.userId);
  if (!hasPermission(channelPerms(access), Permissions.ADD_REACTIONS)) throw forbidden('You cannot add reactions here');
  const tier = await getUserTier(req.userId);
  if (isSuper && !TIER_LIMITS[tier].superReactions) throw forbidden('Super Reactions are a Chorus perk', 'PREMIUM_REQUIRED', { perk: 'superReactions', tier });
  if (emoji.includes(':')) await assertEmojiAllowed(req.userId, [emoji.split(':')[1]], access.channel.serverId, tier);
  const distinct = await prisma.reaction.findMany({ where: { messageId: message.id }, distinct: ['emoji'], select: { emoji: true } });
  if (distinct.length >= 20 && !distinct.some((d) => d.emoji === emoji)) throw badRequest('This message has too many different reactions');
  const existing = await prisma.reaction.findUnique({ where: { messageId_userId_emoji: { messageId: message.id, userId: req.userId, emoji } } });
  if (!existing) {
    await prisma.reaction.create({ data: { messageId: message.id, userId: req.userId, emoji, isSuper } });
    emitForChannel(access.channel, access.recipientIds, 'reaction:add', { messageId: message.id, channelId: message.channelId, emoji, userId: req.userId, isSuper });
  }
  res.json({ ok: true });
});

messagesRouter.delete('/messages/:id/reactions/:emoji', async (req, res) => {
  const emoji = decodeURIComponent(req.params.emoji);
  const { message, access } = await loadMessage(req.params.id, req.userId);
  const deleted = await prisma.reaction.deleteMany({ where: { messageId: message.id, userId: req.userId, emoji } });
  if (deleted.count) emitForChannel(access.channel, access.recipientIds, 'reaction:remove', { messageId: message.id, channelId: message.channelId, emoji, userId: req.userId });
  res.json({ ok: true });
});

// ---------------------------------------------------------------- read state
messagesRouter.post('/channels/:id/ack', async (req, res) => {
  const access = await requireChannelAccess(req.params.id, req.userId);
  const now = new Date();
  await prisma.readState.upsert({
    where: { userId_channelId: { userId: req.userId, channelId: access.channel.id } },
    create: { userId: req.userId, channelId: access.channel.id, lastReadAt: now },
    update: { lastReadAt: now, mentionCount: 0 },
  });
  emitToUser(req.userId, 'channel:ack', { channelId: access.channel.id, lastReadAt: now });
  res.json({ ok: true });
});
