import type { PresenceStatus, Tier } from '@shared/constants';

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bio: string;
  customStatus: string;
  themePrimary: string | null;
  themeAccent: string | null;
  premiumTier: Tier;
  premiumSince: string | null;
  createdAt: string;
  presence: PresenceStatus;
}

export interface UserSettings {
  theme?: 'dark' | 'light';
  compact?: boolean;
  notifications?: 'all' | 'mentions' | 'none';
  desktopNotifications?: boolean;
  sounds?: boolean;
  [key: string]: unknown;
}

export interface SelfUser extends PublicUser {
  email: string;
  status: 'online' | 'idle' | 'dnd' | 'invisible';
  rawBannerUrl: string | null;
  rawThemePrimary: string | null;
  rawThemeAccent: string | null;
  settings: UserSettings;
  subTier: Tier;
  subUntil: string | null;
  giftTier: Tier;
  giftUntil: string | null;
}

export interface Channel {
  id: string;
  serverId: string | null;
  categoryId: string | null;
  name: string;
  type: 'text' | 'voice';
  topic: string;
  position: number;
  lastMessageAt: string | null;
}

export interface Category {
  id: string;
  name: string;
  position: number;
}

export interface Role {
  id: string;
  name: string;
  color: string;
  permissions: number;
  position: number;
  isDefault: boolean;
  hoist: boolean;
}

export interface CustomEmoji {
  id: string;
  name: string;
  url: string;
  animated: boolean;
  serverId: string;
}

export interface Sticker {
  id: string;
  name: string;
  url: string;
  serverId: string;
}

export interface ServerPerks {
  boostCount: number;
  level: 0 | 1 | 2 | 3;
  boostsRequired: number;
  emojiSlots: number;
  stickerSlots: number;
  uploadBytes: number;
  voiceBitrateKbps: number;
  animatedIcon: boolean;
  banner: boolean;
  vanityUrl: boolean;
  nextLevelAt: number | null;
}

export interface VoiceMemberState {
  userId: string;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  speaking: boolean;
}

export interface Server {
  id: string;
  name: string;
  iconUrl: string | null;
  bannerUrl: string | null;
  ownerId: string;
  vanityCode: string | null;
  memberCount: number;
  categories: Category[];
  channels: Channel[];
  roles: Role[];
  emojis: CustomEmoji[];
  stickers: Sticker[];
  perks: ServerPerks;
  boosterIds: string[];
  myPermissions: number;
  myJoinedAt: string;
  voiceStates: Record<string, VoiceMemberState[]>;
}

export interface Member {
  userId: string;
  serverId: string;
  user: PublicUser;
  nickname: string | null;
  roleIds: string[];
  joinedAt: string;
}

export interface DMChannel {
  id: string;
  type: 'dm' | 'group_dm';
  name: string;
  iconUrl: string | null;
  ownerId: string | null;
  lastMessageAt: string | null;
  recipients: PublicUser[];
}

export interface Relationship {
  userId: string;
  type: 'friend' | 'incoming' | 'outgoing' | 'blocked';
  user: PublicUser;
  createdAt: string;
}

export interface Attachment {
  id: string;
  url: string;
  filename: string;
  size: number;
  contentType: string;
  width: number | null;
  height: number | null;
}

export interface Embed {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  image?: string;
  color?: string;
}

export interface ReactionGroup {
  emoji: string;
  userIds: string[];
  superUserIds: string[];
}

export interface Message {
  id: string;
  channelId: string;
  author: PublicUser;
  content: string;
  type: 'default' | 'system' | 'gift';
  editedAt: string | null;
  pinned: boolean;
  mentionEveryone: boolean;
  mentions: string[];
  mentionRoles: string[];
  embeds: Embed[];
  attachments: Attachment[];
  reactions: ReactionGroup[];
  sticker: { id: string; name: string; url: string } | null;
  replyTo: { id: string; content: string; author: PublicUser } | null;
  createdAt: string;
  // client-only
  nonce?: string;
  pending?: boolean;
  failed?: boolean;
  localFiles?: File[];
}

export interface ReadState {
  channelId: string;
  lastReadAt: string;
  mentionCount: number;
}

export interface AppConfig {
  iceServers: RTCIceServer[];
  simulatedBilling: boolean;
  stripeEnabled: boolean;
}

export interface Bootstrap {
  user: SelfUser;
  servers: Server[];
  dms: DMChannel[];
  relationships: Relationship[];
  readStates: ReadState[];
  config: AppConfig;
}
