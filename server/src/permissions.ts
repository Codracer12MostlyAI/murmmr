import { ALL_PERMISSIONS, Permissions, hasPermission } from '../../shared/constants.js';
import { prisma } from './db.js';
import { forbidden, notFound } from './http.js';

export async function getMemberContext(serverId: string, userId: string) {
  const server = await prisma.server.findUnique({ where: { id: serverId } });
  if (!server) return null;
  const member = await prisma.member.findUnique({
    where: { serverId_userId: { serverId, userId } },
    include: { roles: { include: { role: true } } },
  });
  if (!member) return null;
  const everyone = await prisma.role.findFirst({ where: { serverId, isDefault: true } });
  const roles = member.roles.map((r) => r.role);
  const isOwner = server.ownerId === userId;
  let perms = everyone?.permissions ?? 0;
  for (const r of roles) perms |= r.permissions;
  if (isOwner || perms & Permissions.ADMINISTRATOR) perms = ALL_PERMISSIONS;
  const topPosition = isOwner ? Number.MAX_SAFE_INTEGER : Math.max(0, ...roles.map((r) => r.position));
  return { server, member, roles, perms, isOwner, topPosition };
}

export type MemberContext = NonNullable<Awaited<ReturnType<typeof getMemberContext>>>;

export async function requireMember(serverId: string, userId: string) {
  const ctx = await getMemberContext(serverId, userId);
  if (!ctx) throw notFound('Server not found');
  return ctx;
}

export async function requirePermission(serverId: string, userId: string, flag: number) {
  const ctx = await requireMember(serverId, userId);
  if (!hasPermission(ctx.perms, flag)) throw forbidden();
  return ctx;
}

/** Can `actor` act on `targetUserId` (kick, ban, change roles)? Owner always; otherwise strictly higher top role. */
export async function canModerate(ctx: MemberContext, targetUserId: string) {
  if (targetUserId === ctx.server.ownerId) return false;
  if (ctx.isOwner) return true;
  const target = await getMemberContext(ctx.server.id, targetUserId);
  if (!target) return true;
  return ctx.topPosition > target.topPosition;
}

/**
 * Load a channel and make sure the user can see it: membership for server
 * channels, recipient for DMs. Returns the member context for server channels.
 */
export async function requireChannelAccess(channelId: string, userId: string) {
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) throw notFound('Channel not found');
  if (channel.serverId) {
    const ctx = await getMemberContext(channel.serverId, userId);
    if (!ctx) throw notFound('Channel not found');
    return { channel, ctx, recipientIds: null as string[] | null };
  }
  const recipients = await prisma.channelRecipient.findMany({ where: { channelId }, select: { userId: true } });
  const recipientIds = recipients.map((r) => r.userId);
  if (!recipientIds.includes(userId)) throw notFound('Channel not found');
  return { channel, ctx: null, recipientIds };
}

/** Permission bits for a channel: full send/react rights in DMs. */
export function channelPerms(access: Awaited<ReturnType<typeof requireChannelAccess>>) {
  if (access.ctx) return access.ctx.perms;
  return Permissions.SEND_MESSAGES | Permissions.ATTACH_FILES | Permissions.ADD_REACTIONS | Permissions.CONNECT | Permissions.SPEAK;
}

/** Is either user blocking the other? */
export async function isBlockedBetween(a: string, b: string) {
  const rel = await prisma.relationship.findFirst({
    where: {
      type: 'blocked',
      OR: [
        { userId: a, targetId: b },
        { userId: b, targetId: a },
      ],
    },
  });
  return !!rel;
}
