// Shapes sent to the client for servers, members, DMs and relationships.
import type { Channel, Member, User } from '@prisma/client';
import { prisma } from './db.js';
import { getMemberContext } from './permissions.js';
import { serverBoosterIds, serverPerks } from './premium.js';
import { publicUser } from './serializers.js';
import { serverVoiceStates } from './voice.js';

export function channelPayload(c: Channel) {
  return {
    id: c.id,
    serverId: c.serverId,
    categoryId: c.categoryId,
    name: c.name,
    type: c.type,
    topic: c.topic,
    position: c.position,
    lastMessageAt: c.lastMessageAt,
  };
}

export async function serverPayload(serverId: string, userId: string) {
  const server = await prisma.server.findUnique({
    where: { id: serverId },
    include: {
      categories: { orderBy: { position: 'asc' } },
      channels: { orderBy: { position: 'asc' } },
      roles: { orderBy: { position: 'desc' } },
      emojis: { orderBy: { createdAt: 'asc' } },
      stickers: { orderBy: { createdAt: 'asc' } },
      _count: { select: { members: true } },
    },
  });
  if (!server) return null;
  const ctx = await getMemberContext(serverId, userId);
  if (!ctx) return null;
  const perks = await serverPerks(serverId);
  return {
    id: server.id,
    name: server.name,
    iconUrl: server.iconUrl,
    bannerUrl: perks.banner ? server.bannerUrl : null,
    ownerId: server.ownerId,
    vanityCode: perks.vanityUrl ? server.vanityCode : null,
    memberCount: server._count.members,
    categories: server.categories.map((c) => ({ id: c.id, name: c.name, position: c.position })),
    channels: server.channels.map(channelPayload),
    roles: server.roles.map((r) => ({
      id: r.id,
      name: r.name,
      color: r.color,
      permissions: r.permissions,
      position: r.position,
      isDefault: r.isDefault,
      hoist: r.hoist,
    })),
    emojis: server.emojis.map((e) => ({ id: e.id, name: e.name, url: e.url, animated: e.animated, serverId })),
    stickers: server.stickers.map((s) => ({ id: s.id, name: s.name, url: s.url, serverId })),
    perks,
    boosterIds: await serverBoosterIds(serverId),
    myPermissions: ctx.perms,
    myJoinedAt: ctx.member.joinedAt,
    voiceStates: serverVoiceStates(serverId),
  };
}

export function memberPayload(m: Member & { user: User; roles: { roleId: string }[] }) {
  return {
    userId: m.userId,
    serverId: m.serverId,
    user: publicUser(m.user),
    nickname: m.nickname,
    roleIds: m.roles.map((r) => r.roleId),
    joinedAt: m.joinedAt,
  };
}

export async function loadMember(serverId: string, userId: string) {
  const m = await prisma.member.findUnique({
    where: { serverId_userId: { serverId, userId } },
    include: { user: true, roles: { select: { roleId: true } } },
  });
  return m ? memberPayload(m) : null;
}

export async function dmPayload(channelId: string) {
  const c = await prisma.channel.findUnique({
    where: { id: channelId },
    include: { recipients: { include: { user: true } } },
  });
  if (!c) return null;
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    iconUrl: c.iconUrl,
    ownerId: c.ownerId,
    lastMessageAt: c.lastMessageAt,
    recipients: c.recipients.map((r) => publicUser(r.user)),
  };
}

export async function relationshipPayload(userId: string, targetId: string) {
  const rel = await prisma.relationship.findUnique({
    where: { userId_targetId: { userId, targetId } },
    include: { target: true },
  });
  return rel ? { userId: rel.targetId, type: rel.type, user: publicUser(rel.target), createdAt: rel.createdAt } : null;
}
