// Wires Socket.io events into the store. Called once after sign-in.
import { api, tokenStore } from '../lib/api';
import { playPing, plainText, showNotification } from '../lib/notify';
import { connectSocket, disconnectSocket, getSocket } from '../lib/socket';
import type { Channel, DMChannel, Member, Message, PublicUser, Relationship, SelfUser, Server, ServerPerks, VoiceMemberState } from '../lib/types';
import { voice } from '../lib/voice';
import { dmName, useStore } from './store';

type Navigate = (path: string) => void;
let navigateRef: Navigate = () => {};
export function setNavigate(fn: Navigate) {
  navigateRef = fn;
}

const typingTimers = new Map<string, ReturnType<typeof setTimeout>>();

function mentionsMe(m: Message, meId: string, server: Server | undefined) {
  if (m.mentions.includes(meId) || m.mentionEveryone) return true;
  if (!server || m.mentionRoles.length === 0) return false;
  const member = useStore.getState().members[server.id]?.[meId];
  return !!member && m.mentionRoles.some((r) => member.roleIds.includes(r));
}

function patchServer(serverId: string, fn: (s: Server) => Server) {
  const s = useStore.getState().servers[serverId];
  if (s) useStore.setState({ servers: { ...useStore.getState().servers, [serverId]: fn(s) } });
}

export function startRealtime() {
  const token = tokenStore.get();
  if (!token) return;
  const socket = connectSocket(token);
  voice.resetSocketBinding();
  const { getState: get, setState: set } = useStore;

  let firstConnect = true;
  socket.on('connect', () => {
    if (!firstConnect) {
      // Reconnected: refresh state we may have missed.
      void get().bootstrap();
      for (const channelId of Object.keys(get().messages)) {
        if (channelId === get().activeChannelId) void get().jumpToPresent(channelId);
        else {
          const messages = { ...get().messages };
          delete messages[channelId];
          set({ messages });
        }
      }
    }
    firstConnect = false;
  });

  // ------------------------------------------------------------ messages
  socket.on('message:create', ({ message, nonce }: { message: Message; nonce?: string }) => {
    const s = get();
    const me = s.me;
    if (!me) return;
    s.receiveMessage(message, nonce);
    if (message.author.id === me.id) return;

    const server = Object.values(s.servers).find((sv) => sv.channels.some((c) => c.id === message.channelId));
    const dm = s.dms[message.channelId];
    const viewing = s.activeChannelId === message.channelId && document.visibilityState === 'visible' && document.hasFocus();
    if (viewing) {
      s.ackChannel(message.channelId);
      return;
    }
    const isMention = !!dm || mentionsMe(message, me.id, server);
    if (isMention && server) {
      const rs = s.readStates[message.channelId];
      set({ readStates: { ...get().readStates, [message.channelId]: { channelId: message.channelId, lastReadAt: rs?.lastReadAt ?? new Date(0).toISOString(), mentionCount: (rs?.mentionCount ?? 0) + 1 } } });
    } else if (dm) {
      const rs = s.readStates[message.channelId];
      set({ readStates: { ...get().readStates, [message.channelId]: { channelId: message.channelId, lastReadAt: rs?.lastReadAt ?? new Date(0).toISOString(), mentionCount: (rs?.mentionCount ?? 0) + 1 } } });
    }

    // Notifications respect the user's settings and Do Not Disturb.
    const settings = me.settings;
    const level = settings.notifications ?? 'mentions';
    if (me.status === 'dnd' || level === 'none' || message.type === 'system') return;
    if (level === 'mentions' && !isMention) return;
    if (settings.sounds !== false) playPing(isMention ? 'mention' : 'message');
    if (settings.desktopNotifications && (document.visibilityState !== 'visible' || !document.hasFocus())) {
      const channel = server?.channels.find((c) => c.id === message.channelId);
      const title = dm ? (dm.type === 'dm' ? message.author.displayName : `${message.author.displayName} (${dmName(dm, me.id)})`) : `${message.author.displayName} (#${channel?.name}, ${server?.name})`;
      const body = plainText(
        message.content || (message.attachments.length ? '📎 Attachment' : message.sticker ? 'Sticker' : ''),
        (id) => get().users[id]?.displayName ?? 'user',
        (id) => server?.channels.find((c) => c.id === id)?.name ?? 'channel',
      );
      showNotification(title, body, message.author.avatarUrl, () => navigateRef(dm ? `/channels/@me/${dm.id}` : `/channels/${server!.id}/${message.channelId}`));
    }
  });

  socket.on('message:update', ({ message }: { message: Message }) => get().replaceMessage(message));
  socket.on('message:delete', ({ id, channelId }: { id: string; channelId: string }) => get().removeMessage(channelId, id));
  socket.on('reaction:add', (p) => {
    if (p.userId !== get().me?.id) get().applyReaction(p, true);
  });
  socket.on('reaction:remove', (p) => {
    if (p.userId !== get().me?.id) get().applyReaction(p, false);
  });
  socket.on('channel:ack', ({ channelId, lastReadAt }: { channelId: string; lastReadAt: string }) => {
    set({ readStates: { ...get().readStates, [channelId]: { channelId, lastReadAt, mentionCount: 0 } } });
  });

  socket.on('typing:start', ({ channelId, userId }: { channelId: string; userId: string }) => {
    const key = `${channelId}:${userId}`;
    clearTimeout(typingTimers.get(key));
    set({ typing: { ...get().typing, [channelId]: { ...get().typing[channelId], [userId]: Date.now() } } });
    typingTimers.set(
      key,
      setTimeout(() => {
        const t = { ...get().typing[channelId] };
        delete t[userId];
        set({ typing: { ...get().typing, [channelId]: t } });
      }, 9000),
    );
  });

  // ------------------------------------------------------------ servers / channels / members
  socket.on('server:create', (server: Server) => server && get().upsertServer(server));
  socket.on('server:refresh', ({ serverId }: { serverId: string }) => {
    void get().refreshServer(serverId);
  });
  socket.on('server:delete', ({ serverId, reason }: { serverId: string; reason?: string }) => {
    const name = get().servers[serverId]?.name;
    if (get().voice?.serverId === serverId) void voice.leave();
    get().removeServer(serverId);
    if (reason === 'kick') get().toast(`You were removed from ${name}`, 'error');
    if (reason === 'ban') get().toast(`You were banned from ${name}`, 'error');
    if (location.pathname.startsWith(`/channels/${serverId}`)) navigateRef('/channels/@me');
  });
  socket.on('server:layout', ({ serverId, categories, channels }: { serverId: string; categories: { id: string; position: number }[]; channels: { id: string; categoryId: string | null; position: number }[] }) => {
    patchServer(serverId, (s) => ({
      ...s,
      categories: s.categories.map((c) => ({ ...c, position: categories.find((x) => x.id === c.id)?.position ?? c.position })),
      channels: s.channels.map((c) => {
        const n = channels.find((x) => x.id === c.id);
        return n ? { ...c, position: n.position, categoryId: n.categoryId } : c;
      }),
    }));
  });
  socket.on('server:boosts', ({ serverId, perks, boosterIds }: { serverId: string; perks: ServerPerks; boosterIds: string[] }) => {
    const prev = get().servers[serverId]?.perks;
    patchServer(serverId, (s) => ({ ...s, perks, boosterIds }));
    if (prev && perks.level !== prev.level) void get().refreshServer(serverId);
  });
  socket.on('channel:create', (c: Channel) => patchServer(c.serverId!, (s) => ({ ...s, channels: [...s.channels.filter((x) => x.id !== c.id), c] })));
  socket.on('channel:update', (c: Channel) => patchServer(c.serverId!, (s) => ({ ...s, channels: s.channels.map((x) => (x.id === c.id ? { ...x, ...c, lastMessageAt: x.lastMessageAt } : x)) })));
  socket.on('channel:delete', ({ serverId, channelId }: { serverId: string; channelId: string }) => {
    patchServer(serverId, (s) => ({ ...s, channels: s.channels.filter((c) => c.id !== channelId) }));
    if (location.pathname === `/channels/${serverId}/${channelId}`) navigateRef(`/channels/${serverId}`);
  });
  socket.on('member:add', (m: Member) => {
    if (!m) return;
    get().upsertMember(m);
    patchServer(m.serverId, (s) => ({ ...s, memberCount: s.memberCount + 1 }));
  });
  socket.on('member:update', (m: Member) => m && get().upsertMember(m));
  socket.on('member:remove', ({ serverId, userId }: { serverId: string; userId: string }) => {
    const members = get().members[serverId];
    if (members?.[userId]) {
      const next = { ...members };
      delete next[userId];
      set({ members: { ...get().members, [serverId]: next } });
    }
    patchServer(serverId, (s) => ({ ...s, memberCount: Math.max(0, s.memberCount - 1) }));
  });

  // ------------------------------------------------------------ users / presence
  socket.on('user:update', (u: PublicUser) => get().upsertUser(u));
  socket.on('presence:update', ({ userId, presence }: { userId: string; presence: PublicUser['presence'] }) => {
    const u = get().users[userId];
    if (u) get().upsertUser({ ...u, presence });
  });
  socket.on('user:premium', () => {
    void api<SelfUser>('/users/me').then((me) => get().patchMe(me), () => {});
  });

  // ------------------------------------------------------------ DMs / friends
  socket.on('dm:create', (dm: DMChannel) => dm && set({ dms: { ...get().dms, [dm.id]: dm } }));
  socket.on('dm:update', (dm: DMChannel) => dm && set({ dms: { ...get().dms, [dm.id]: dm } }));
  socket.on('dm:delete', ({ channelId }: { channelId: string }) => {
    const dms = { ...get().dms };
    delete dms[channelId];
    set({ dms });
    if (location.pathname === `/channels/@me/${channelId}`) navigateRef('/channels/@me');
  });
  socket.on('relationship:update', (r: Relationship) => {
    const prev = get().relationships[r.userId];
    set({ relationships: { ...get().relationships, [r.userId]: r }, users: { ...get().users, [r.user.id]: r.user } });
    if (r.type === 'incoming' && prev?.type !== 'incoming') {
      get().toast(`${r.user.displayName} sent you a friend request`);
      if (get().me?.settings.sounds !== false) playPing('mention');
    }
    if (r.type === 'friend' && prev?.type === 'outgoing') get().toast(`${r.user.displayName} accepted your friend request`, 'success');
  });
  socket.on('relationship:remove', ({ userId }: { userId: string }) => {
    const rels = { ...get().relationships };
    delete rels[userId];
    set({ relationships: rels });
  });

  // ------------------------------------------------------------ voice
  socket.on('voice:state', ({ serverId, channelId, members }: { serverId: string; channelId: string; members: VoiceMemberState[] }) => {
    patchServer(serverId, (s) => {
      const voiceStates = { ...s.voiceStates };
      if (members.length) voiceStates[channelId] = members;
      else delete voiceStates[channelId];
      return { ...s, voiceStates };
    });
  });
  socket.on('voice:speaking', ({ channelId, userId, speaking }: { channelId: string; userId: string; speaking: boolean }) => {
    const server = Object.values(get().servers).find((s) => s.voiceStates[channelId]);
    if (!server) return;
    patchServer(server.id, (s) => ({ ...s, voiceStates: { ...s.voiceStates, [channelId]: s.voiceStates[channelId].map((m) => (m.userId === userId ? { ...m, speaking } : m)) } }));
  });

  // ------------------------------------------------------------ gifts
  socket.on('gift:ready', () => get().toast('Your gift is ready — find it in Settings → Gifts & Boosts', 'success'));
  socket.on('gift:redeemed', ({ by }: { by: PublicUser }) => get().toast(`${by.displayName} redeemed your gift 🎁`, 'success'));

  startIdleDetection();
}

export function stopRealtime() {
  disconnectSocket();
}

let idleStarted = false;
function startIdleDetection() {
  if (idleStarted) return;
  idleStarted = true;
  let last = Date.now();
  let idle = false;
  const activity = () => {
    last = Date.now();
    if (idle) {
      idle = false;
      getSocket()?.emit('presence:idle', { idle: false });
    }
  };
  for (const ev of ['mousemove', 'keydown', 'pointerdown', 'focus']) window.addEventListener(ev, activity, { passive: true });
  setInterval(() => {
    if (!idle && Date.now() - last > 5 * 60 * 1000) {
      idle = true;
      getSocket()?.emit('presence:idle', { idle: true });
    }
  }, 30_000);
}
