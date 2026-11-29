// In-memory voice channel state. Media flows peer-to-peer (WebRTC mesh); the
// server only tracks who is where and relays signaling messages.

export interface VoiceMember {
  userId: string;
  socketId: string;
  channelId: string;
  serverId: string;
  muted: boolean;
  deafened: boolean;
  streaming: boolean;
  speaking: boolean;
  joinedAt: number;
}

const byChannel = new Map<string, Map<string, VoiceMember>>();
const byUser = new Map<string, VoiceMember>();

export function joinVoice(m: Omit<VoiceMember, 'speaking' | 'streaming' | 'joinedAt'>) {
  const previous = leaveVoice(m.userId);
  const member: VoiceMember = { ...m, speaking: false, streaming: false, joinedAt: Date.now() };
  const channel = byChannel.get(m.channelId) ?? new Map();
  channel.set(m.userId, member);
  byChannel.set(m.channelId, channel);
  byUser.set(m.userId, member);
  return { member, previous };
}

export function leaveVoice(userId: string) {
  const member = byUser.get(userId);
  if (!member) return null;
  byUser.delete(userId);
  const channel = byChannel.get(member.channelId);
  channel?.delete(userId);
  if (channel && channel.size === 0) byChannel.delete(member.channelId);
  return member;
}

export function getVoiceMember(userId: string) {
  return byUser.get(userId) ?? null;
}

export function channelVoiceMembers(channelId: string) {
  return [...(byChannel.get(channelId)?.values() ?? [])];
}

const publicState = (m: VoiceMember) => ({
  userId: m.userId,
  muted: m.muted,
  deafened: m.deafened,
  streaming: m.streaming,
  speaking: m.speaking,
});

export function channelVoiceState(channelId: string) {
  return channelVoiceMembers(channelId).map(publicState);
}

/** All voice channels of a server that have people in them. */
export function serverVoiceStates(serverId: string) {
  const out: Record<string, ReturnType<typeof publicState>[]> = {};
  for (const [channelId, members] of byChannel) {
    const list = [...members.values()];
    if (list[0]?.serverId === serverId) out[channelId] = list.map(publicState);
  }
  return out;
}
