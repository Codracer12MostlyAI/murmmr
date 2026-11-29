import type http from 'node:http';
import { Server as IOServer, type Socket } from 'socket.io';
import { Permissions, TIER_LIMITS, hasPermission } from '../../shared/constants.js';
import { broadcastPresence } from './audience.js';
import { verifyToken } from './auth.js';
import { prisma } from './db.js';
import { env } from './env.js';
import { emitToServer, emitToUsers, rooms, setIo } from './events.js';
import { channelPerms, requireChannelAccess } from './permissions.js';
import { getUserTier, serverPerks } from './premium.js';
import { addSocket, removeSocket, setSocketIdle } from './presence.js';
import { channelVoiceMembers, channelVoiceState, getVoiceMember, joinVoice, leaveVoice } from './voice.js';

type Ack = (payload: unknown) => void;

/** Simple token bucket so a single socket can't flood events. */
function bucket(capacity: number, perSecond: number) {
  let tokens = capacity;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(capacity, tokens + ((now - last) / 1000) * perSecond);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

let io: IOServer;

function broadcastVoiceState(serverId: string, channelId: string) {
  emitToServer(serverId, 'voice:state', { serverId, channelId, members: channelVoiceState(channelId) });
}

/** Remove a user from voice (left the server, was kicked, channel deleted...). */
export function forceLeaveVoice(userId: string, onlyServerId?: string) {
  const current = getVoiceMember(userId);
  if (!current || (onlyServerId && current.serverId !== onlyServerId)) return;
  leaveVoice(userId);
  io?.to(current.socketId).emit('voice:kicked', { channelId: current.channelId });
  for (const peer of channelVoiceMembers(current.channelId)) io?.to(peer.socketId).emit('voice:peer-left', { userId });
  broadcastVoiceState(current.serverId, current.channelId);
}

export function forceLeaveVoiceChannel(channelId: string) {
  for (const m of channelVoiceMembers(channelId)) forceLeaveVoice(m.userId);
}

export function initRealtime(httpServer: http.Server) {
  io = new IOServer(httpServer, {
    cors: env.isProd ? undefined : { origin: env.corsOrigin, credentials: true },
    maxHttpBufferSize: 64 * 1024,
  });
  setIo(io);

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    const userId = typeof token === 'string' ? verifyToken(token) : null;
    if (!userId) return next(new Error('unauthorized'));
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, status: true } });
    if (!user) return next(new Error('unauthorized'));
    socket.data.userId = user.id;
    socket.data.status = user.status;
    next();
  });

  io.on('connection', (socket) => {
    void onConnection(socket).catch((err) => console.error('socket setup failed', err));
  });

  return io;
}

async function onConnection(socket: Socket) {
  const userId: string = socket.data.userId;
  addSocket(userId, socket.id, socket.data.status);
  socket.join(rooms.user(userId));
  const memberships = await prisma.member.findMany({ where: { userId }, select: { serverId: true } });
  for (const m of memberships) socket.join(rooms.server(m.serverId));
  void broadcastPresence(userId);

  const typingLimit = bucket(5, 1);
  const generalLimit = bucket(30, 10);
  const signalLimit = bucket(200, 100);

  const guard = (limiter: () => boolean, handler: (payload: any, ack?: Ack) => Promise<void> | void) => {
    return async (payload: any, ack?: Ack) => {
      if (!limiter()) return typeof ack === 'function' ? ack({ ok: false, error: 'Slow down' }) : undefined;
      try {
        await handler(payload ?? {}, typeof ack === 'function' ? ack : undefined);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Error';
        if (typeof ack === 'function') ack({ ok: false, error: message });
      }
    };
  };

  socket.on(
    'presence:idle',
    guard(generalLimit, ({ idle }) => {
      setSocketIdle(userId, socket.id, !!idle);
      void broadcastPresence(userId);
    }),
  );

  socket.on(
    'typing:start',
    guard(typingLimit, async ({ channelId }) => {
      if (typeof channelId !== 'string') return;
      const access = await requireChannelAccess(channelId, userId);
      if (!hasPermission(channelPerms(access), Permissions.SEND_MESSAGES)) return;
      const payload = { channelId, userId };
      if (access.channel.serverId) socket.to(rooms.server(access.channel.serverId)).emit('typing:start', payload);
      else socket.to(access.recipientIds!.filter((id) => id !== userId).map(rooms.user)).emit('typing:start', payload);
    }),
  );

  socket.on(
    'channel:ack',
    guard(generalLimit, async ({ channelId }) => {
      if (typeof channelId !== 'string') return;
      await requireChannelAccess(channelId, userId);
      const now = new Date();
      await prisma.readState.upsert({
        where: { userId_channelId: { userId, channelId } },
        create: { userId, channelId, lastReadAt: now, mentionCount: 0 },
        update: { lastReadAt: now, mentionCount: 0 },
      });
      // Sync read state across the user's other tabs/devices.
      socket.to(rooms.user(userId)).emit('channel:ack', { channelId, lastReadAt: now });
    }),
  );

  // ---------------------------------------------------------------- voice
  socket.on(
    'voice:join',
    guard(generalLimit, async ({ channelId, muted, deafened }, ack) => {
      const access = await requireChannelAccess(String(channelId), userId);
      if (access.channel.type !== 'voice' || !access.ctx) throw new Error('Not a voice channel');
      if (!hasPermission(access.ctx.perms, Permissions.CONNECT)) throw new Error('You cannot join this channel');
      const serverId = access.channel.serverId!;
      const { previous } = joinVoice({ userId, socketId: socket.id, channelId: access.channel.id, serverId, muted: !!muted, deafened: !!deafened });
      if (previous) {
        if (previous.socketId !== socket.id) io.to(previous.socketId).emit('voice:kicked', { channelId: previous.channelId, reason: 'moved' });
        for (const peer of channelVoiceMembers(previous.channelId)) io.to(peer.socketId).emit('voice:peer-left', { userId });
        if (previous.channelId !== access.channel.id) broadcastVoiceState(previous.serverId, previous.channelId);
      }
      const peers = channelVoiceMembers(access.channel.id).filter((m) => m.userId !== userId);
      const perks = await serverPerks(serverId);
      ack?.({
        ok: true,
        channelId: access.channel.id,
        peers: peers.map((p) => p.userId),
        iceServers: env.iceServers,
        bitrateKbps: perks.voiceBitrateKbps,
        canSpeak: hasPermission(access.ctx.perms, Permissions.SPEAK),
      });
      for (const p of peers) io.to(p.socketId).emit('voice:peer-joined', { userId });
      broadcastVoiceState(serverId, access.channel.id);
    }),
  );

  socket.on(
    'voice:leave',
    guard(generalLimit, () => {
      const current = getVoiceMember(userId);
      if (!current || current.socketId !== socket.id) return;
      leaveVoice(userId);
      for (const peer of channelVoiceMembers(current.channelId)) io.to(peer.socketId).emit('voice:peer-left', { userId });
      broadcastVoiceState(current.serverId, current.channelId);
    }),
  );

  socket.on(
    'voice:signal',
    guard(signalLimit, ({ to, data }) => {
      const me = getVoiceMember(userId);
      const target = typeof to === 'string' ? getVoiceMember(to) : null;
      if (!me || !target || me.socketId !== socket.id || me.channelId !== target.channelId) return;
      io.to(target.socketId).emit('voice:signal', { from: userId, data });
    }),
  );

  socket.on(
    'voice:update',
    guard(generalLimit, ({ muted, deafened }) => {
      const me = getVoiceMember(userId);
      if (!me || me.socketId !== socket.id) return;
      if (typeof muted === 'boolean') me.muted = muted;
      if (typeof deafened === 'boolean') me.deafened = deafened;
      if (me.muted) me.speaking = false;
      broadcastVoiceState(me.serverId, me.channelId);
    }),
  );

  socket.on(
    'voice:speaking',
    guard(signalLimit, ({ speaking }) => {
      const me = getVoiceMember(userId);
      if (!me || me.socketId !== socket.id || me.speaking === !!speaking) return;
      me.speaking = !!speaking && !me.muted;
      emitToServer(me.serverId, 'voice:speaking', { channelId: me.channelId, userId, speaking: me.speaking });
    }),
  );

  socket.on(
    'voice:stream',
    guard(generalLimit, async ({ streaming }, ack) => {
      const me = getVoiceMember(userId);
      if (!me || me.socketId !== socket.id) throw new Error('Not in voice');
      const tier = await getUserTier(userId);
      const hd = TIER_LIMITS[tier].hdStreaming;
      me.streaming = !!streaming;
      ack?.({ ok: true, hd, maxHeight: hd ? 1080 : 720, maxFps: hd ? 60 : 30, maxBitrateKbps: hd ? 6000 : 2500 });
      broadcastVoiceState(me.serverId, me.channelId);
    }),
  );

  socket.on('disconnect', () => {
    removeSocket(userId, socket.id);
    const current = getVoiceMember(userId);
    if (current && current.socketId === socket.id) {
      leaveVoice(userId);
      for (const peer of channelVoiceMembers(current.channelId)) io.to(peer.socketId).emit('voice:peer-left', { userId });
      broadcastVoiceState(current.serverId, current.channelId);
    }
    void broadcastPresence(userId);
  });
}

export { emitToUsers };
