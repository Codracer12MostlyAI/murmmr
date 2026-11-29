// Constants shared by the server and the client. The server is the source of
// truth for every limit here; the client uses them only to render UI early.

export const APP_NAME = 'Murmur';
export const PREMIUM_NAME = 'Chorus';
export const BOOST_NAME = 'Amplify';

// ---------------------------------------------------------------------------
// Permissions (bitfield)
// ---------------------------------------------------------------------------
export const Permissions = {
  ADMINISTRATOR: 1 << 0,
  MANAGE_SERVER: 1 << 1,
  MANAGE_CHANNELS: 1 << 2,
  MANAGE_ROLES: 1 << 3,
  KICK_MEMBERS: 1 << 4,
  BAN_MEMBERS: 1 << 5,
  MANAGE_MESSAGES: 1 << 6,
  MENTION_EVERYONE: 1 << 7,
  CREATE_INVITE: 1 << 8,
  SEND_MESSAGES: 1 << 9,
  ATTACH_FILES: 1 << 10,
  ADD_REACTIONS: 1 << 11,
  CONNECT: 1 << 12,
  SPEAK: 1 << 13,
  MANAGE_EMOJIS: 1 << 14,
} as const;

export type PermissionName = keyof typeof Permissions;
export const ALL_PERMISSIONS = Object.values(Permissions).reduce((a, b) => a | b, 0);

export const DEFAULT_EVERYONE_PERMISSIONS =
  Permissions.SEND_MESSAGES |
  Permissions.ATTACH_FILES |
  Permissions.ADD_REACTIONS |
  Permissions.CONNECT |
  Permissions.SPEAK |
  Permissions.CREATE_INVITE;

export const PERMISSION_INFO: { key: PermissionName; label: string; description: string }[] = [
  { key: 'ADMINISTRATOR', label: 'Administrator', description: 'Every permission, and bypasses channel restrictions. Grant with care.' },
  { key: 'MANAGE_SERVER', label: 'Manage Server', description: 'Rename the server, change its icon and banner, manage invites.' },
  { key: 'MANAGE_CHANNELS', label: 'Manage Channels', description: 'Create, edit, reorder and delete channels and categories.' },
  { key: 'MANAGE_ROLES', label: 'Manage Roles', description: 'Create and edit roles below their highest role.' },
  { key: 'KICK_MEMBERS', label: 'Kick Members', description: 'Remove members from the server.' },
  { key: 'BAN_MEMBERS', label: 'Ban Members', description: 'Permanently ban members from the server.' },
  { key: 'MANAGE_MESSAGES', label: 'Delete & Pin Messages', description: "Delete other members' messages and pin messages." },
  { key: 'MENTION_EVERYONE', label: 'Mention @everyone', description: 'Use @everyone and @here to notify all members.' },
  { key: 'CREATE_INVITE', label: 'Create Invites', description: 'Create invite links to the server.' },
  { key: 'SEND_MESSAGES', label: 'Send Messages', description: 'Send messages in text channels.' },
  { key: 'ATTACH_FILES', label: 'Attach Files', description: 'Upload images and files.' },
  { key: 'ADD_REACTIONS', label: 'Add Reactions', description: 'React to messages with emoji.' },
  { key: 'CONNECT', label: 'Connect to Voice', description: 'Join voice channels.' },
  { key: 'SPEAK', label: 'Speak', description: 'Talk in voice channels.' },
  { key: 'MANAGE_EMOJIS', label: 'Manage Emoji & Stickers', description: 'Upload and remove custom emoji and stickers.' },
];

export function hasPermission(perms: number, flag: number) {
  return (perms & Permissions.ADMINISTRATOR) !== 0 || (perms & flag) === flag;
}

// ---------------------------------------------------------------------------
// Chorus (premium) tiers
// ---------------------------------------------------------------------------
export type Tier = 'none' | 'basic' | 'premium';
export const TIER_RANK: Record<Tier, number> = { none: 0, basic: 1, premium: 2 };

const MB = 1024 * 1024;

export interface TierLimits {
  uploadBytes: number;
  messageLength: number;
  maxServers: number;
  emojiEverywhere: boolean;
  animatedAvatar: boolean;
  profileBanner: boolean;
  profileTheme: boolean;
  badge: boolean;
  hdStreaming: boolean;
  superReactions: boolean;
  includedBoosts: number;
}

export const TIER_LIMITS: Record<Tier, TierLimits> = {
  none: {
    uploadBytes: 10 * MB,
    messageLength: 2000,
    maxServers: 100,
    emojiEverywhere: false,
    animatedAvatar: false,
    profileBanner: false,
    profileTheme: false,
    badge: false,
    hdStreaming: false,
    superReactions: false,
    includedBoosts: 0,
  },
  basic: {
    uploadBytes: 50 * MB,
    messageLength: 2000,
    maxServers: 100,
    emojiEverywhere: true,
    animatedAvatar: false,
    profileBanner: false,
    profileTheme: false,
    badge: true,
    hdStreaming: false,
    superReactions: false,
    includedBoosts: 0,
  },
  premium: {
    uploadBytes: 500 * MB,
    messageLength: 4000,
    maxServers: 200,
    emojiEverywhere: true,
    animatedAvatar: true,
    profileBanner: true,
    profileTheme: true,
    badge: true,
    hdStreaming: true,
    superReactions: true,
    includedBoosts: 2,
  },
};

export type PlanId = 'basic_monthly' | 'basic_yearly' | 'premium_monthly' | 'premium_yearly';

export const PLANS: Record<PlanId, { tier: Exclude<Tier, 'none'>; interval: 'month' | 'year'; priceCents: number; label: string }> = {
  basic_monthly: { tier: 'basic', interval: 'month', priceCents: 299, label: 'Chorus Basic — Monthly' },
  basic_yearly: { tier: 'basic', interval: 'year', priceCents: 2999, label: 'Chorus Basic — Yearly' },
  premium_monthly: { tier: 'premium', interval: 'month', priceCents: 999, label: 'Chorus — Monthly' },
  premium_yearly: { tier: 'premium', interval: 'year', priceCents: 9999, label: 'Chorus — Yearly' },
};

export const BOOST_PRICE_CENTS = 499; // per boost, per month
export const GIFT_PRICE_CENTS: Record<Exclude<Tier, 'none'>, number> = { basic: 299, premium: 999 };

// ---------------------------------------------------------------------------
// Amplify (server boost) levels
// ---------------------------------------------------------------------------
export interface BoostLevelPerks {
  level: 0 | 1 | 2 | 3;
  boostsRequired: number;
  emojiSlots: number;
  stickerSlots: number;
  uploadBytes: number;
  voiceBitrateKbps: number;
  animatedIcon: boolean;
  banner: boolean;
  vanityUrl: boolean;
}

export const BOOST_LEVELS: BoostLevelPerks[] = [
  { level: 0, boostsRequired: 0, emojiSlots: 50, stickerSlots: 5, uploadBytes: 10 * MB, voiceBitrateKbps: 64, animatedIcon: false, banner: false, vanityUrl: false },
  { level: 1, boostsRequired: 2, emojiSlots: 100, stickerSlots: 15, uploadBytes: 25 * MB, voiceBitrateKbps: 128, animatedIcon: true, banner: false, vanityUrl: false },
  { level: 2, boostsRequired: 7, emojiSlots: 150, stickerSlots: 30, uploadBytes: 50 * MB, voiceBitrateKbps: 256, animatedIcon: true, banner: true, vanityUrl: false },
  { level: 3, boostsRequired: 14, emojiSlots: 250, stickerSlots: 60, uploadBytes: 100 * MB, voiceBitrateKbps: 384, animatedIcon: true, banner: true, vanityUrl: true },
];

export function boostLevelFor(count: number): BoostLevelPerks {
  let result = BOOST_LEVELS[0];
  for (const lvl of BOOST_LEVELS) if (count >= lvl.boostsRequired) result = lvl;
  return result;
}

export function formatBytes(bytes: number) {
  if (bytes >= 1024 * MB) return `${(bytes / (1024 * MB)).toFixed(0)} GB`;
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

// Error codes the client turns into upsell popups.
export const UPSELL_CODES = [
  'UPLOAD_TOO_LARGE',
  'MESSAGE_TOO_LONG',
  'SERVER_LIMIT',
  'PREMIUM_EMOJI',
  'PREMIUM_REQUIRED',
] as const;
export type UpsellCode = (typeof UPSELL_CODES)[number];

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';
