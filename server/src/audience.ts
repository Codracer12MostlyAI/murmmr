import { prisma } from './db.js';
import { emitToServer, emitToUsers } from './events.js';
import { getPresence } from './presence.js';
import { publicUser } from './serializers.js';

/** Everyone who should see a user's profile and presence changes. */
export async function userAudience(userId: string) {
  const [members, rels, dms] = await Promise.all([
    prisma.member.findMany({ where: { userId }, select: { serverId: true } }),
    prisma.relationship.findMany({ where: { userId, type: { in: ['friend', 'incoming', 'outgoing'] } }, select: { targetId: true } }),
    prisma.channelRecipient.findMany({
      where: { channel: { recipients: { some: { userId } } }, userId: { not: userId } },
      select: { userId: true },
    }),
  ]);
  const userIds = new Set<string>([userId, ...rels.map((r) => r.targetId), ...dms.map((d) => d.userId)]);
  return { serverIds: members.map((m) => m.serverId), userIds: [...userIds] };
}

export async function broadcastUserUpdate(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return;
  const payload = publicUser(user);
  const { serverIds, userIds } = await userAudience(userId);
  for (const id of serverIds) emitToServer(id, 'user:update', payload);
  emitToUsers(userIds, 'user:update', payload);
}

const lastSent = new Map<string, string>();

/** Broadcast presence only when it actually changed. */
export async function broadcastPresence(userId: string, force = false) {
  const presence = getPresence(userId);
  if (!force && lastSent.get(userId) === presence) return;
  lastSent.set(userId, presence);
  const { serverIds, userIds } = await userAudience(userId);
  const payload = { userId, presence };
  for (const id of serverIds) emitToServer(id, 'presence:update', payload);
  emitToUsers(userIds, 'presence:update', payload);
}
