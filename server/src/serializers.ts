import type { Prisma, User } from '@prisma/client';
import { TIER_LIMITS } from '../../shared/constants.js';
import { parseJson } from './db.js';
import { effectiveTier } from './premium.js';
import { getPresence } from './presence.js';

/** What other people see about a user. Premium-only profile fields are hidden once the perk lapses. */
export function publicUser(u: User) {
  const tier = effectiveTier(u);
  const perks = TIER_LIMITS[tier];
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarUrl: u.avatarUrl,
    bannerUrl: perks.profileBanner ? u.bannerUrl : null,
    bio: u.bio,
    customStatus: u.customStatus,
    themePrimary: perks.profileTheme ? u.themePrimary : null,
    themeAccent: perks.profileTheme ? u.themeAccent : null,
    premiumTier: tier,
    premiumSince: tier !== 'none' ? u.premiumSince : null,
    createdAt: u.createdAt,
    presence: getPresence(u.id),
  };
}

export type PublicUser = ReturnType<typeof publicUser>;

/** The signed-in user's own view, including private fields. */
export function selfUser(u: User) {
  return {
    ...publicUser(u),
    email: u.email,
    status: u.status,
    rawBannerUrl: u.bannerUrl,
    rawThemePrimary: u.themePrimary,
    rawThemeAccent: u.themeAccent,
    settings: parseJson<Record<string, unknown>>(u.settings, {}),
    subTier: u.subTier,
    subUntil: u.subUntil,
    giftTier: u.giftTier,
    giftUntil: u.giftUntil,
  };
}

export const messageInclude = {
  author: true,
  attachments: true,
  reactions: { select: { emoji: true, userId: true, isSuper: true } },
  sticker: true,
  replyTo: { include: { author: true } },
} satisfies Prisma.MessageInclude;

export type MessageWithRelations = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;

export function serializeMessage(m: MessageWithRelations) {
  const reactions = new Map<string, { emoji: string; userIds: string[]; superUserIds: string[] }>();
  for (const r of m.reactions) {
    const entry = reactions.get(r.emoji) ?? { emoji: r.emoji, userIds: [], superUserIds: [] };
    entry.userIds.push(r.userId);
    if (r.isSuper) entry.superUserIds.push(r.userId);
    reactions.set(r.emoji, entry);
  }
  return {
    id: m.id,
    channelId: m.channelId,
    author: publicUser(m.author),
    content: m.content,
    type: m.type,
    editedAt: m.editedAt,
    pinned: m.pinned,
    mentionEveryone: m.mentionEveryone,
    mentions: parseJson<string[]>(m.mentions, []),
    mentionRoles: parseJson<string[]>(m.mentionRoles, []),
    embeds: parseJson<unknown[]>(m.embeds, []),
    attachments: m.attachments.map((a) => ({
      id: a.id,
      url: a.url,
      filename: a.filename,
      size: a.size,
      contentType: a.contentType,
      width: a.width,
      height: a.height,
    })),
    reactions: [...reactions.values()],
    sticker: m.sticker ? { id: m.sticker.id, name: m.sticker.name, url: m.sticker.url } : null,
    replyTo: m.replyTo
      ? { id: m.replyTo.id, content: m.replyTo.content.slice(0, 200), author: publicUser(m.replyTo.author) }
      : null,
    createdAt: m.createdAt,
  };
}
