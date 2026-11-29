// In-memory presence. A user is online while at least one socket is connected;
// their chosen status (dnd, idle, invisible) and auto-idle refine that.
// Note: this lives in one process. Running several instances would need the
// Socket.io Redis adapter and a shared store.
import type { PresenceStatus } from '../../shared/constants.js';

interface UserPresence {
  sockets: Map<string, { idle: boolean }>;
  chosen: string;
}

const users = new Map<string, UserPresence>();

export function addSocket(userId: string, socketId: string, chosen: string) {
  const p = users.get(userId) ?? { sockets: new Map(), chosen };
  p.chosen = chosen;
  p.sockets.set(socketId, { idle: false });
  users.set(userId, p);
}

export function removeSocket(userId: string, socketId: string) {
  const p = users.get(userId);
  if (!p) return;
  p.sockets.delete(socketId);
  if (p.sockets.size === 0) users.delete(userId);
}

export function setSocketIdle(userId: string, socketId: string, idle: boolean) {
  const s = users.get(userId)?.sockets.get(socketId);
  if (s) s.idle = idle;
}

export function setChosenStatus(userId: string, chosen: string) {
  const p = users.get(userId);
  if (p) p.chosen = chosen;
}

export function getPresence(userId: string): PresenceStatus {
  const p = users.get(userId);
  if (!p || p.sockets.size === 0) return 'offline';
  if (p.chosen === 'invisible') return 'offline';
  if (p.chosen === 'dnd') return 'dnd';
  if (p.chosen === 'idle') return 'idle';
  const allIdle = [...p.sockets.values()].every((s) => s.idle);
  return allIdle ? 'idle' : 'online';
}

export function isConnected(userId: string) {
  return (users.get(userId)?.sockets.size ?? 0) > 0;
}
