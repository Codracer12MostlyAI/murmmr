// Thin wrapper around the Socket.io server so route handlers can broadcast
// without importing the socket setup (and creating import cycles).
import type { Server as IOServer } from 'socket.io';

let ioRef: IOServer | null = null;

export function setIo(io: IOServer) {
  ioRef = io;
}

export const rooms = {
  user: (id: string) => `user:${id}`,
  server: (id: string) => `server:${id}`,
};

export function emitToUser(userId: string, event: string, payload: unknown) {
  ioRef?.to(rooms.user(userId)).emit(event, payload);
}

export function emitToUsers(userIds: string[], event: string, payload: unknown) {
  if (!ioRef || userIds.length === 0) return;
  ioRef.to(userIds.map(rooms.user)).emit(event, payload);
}

export function emitToServer(serverId: string, event: string, payload: unknown) {
  ioRef?.to(rooms.server(serverId)).emit(event, payload);
}

/** Subscribe or unsubscribe all of a user's sockets to a server room. */
export function joinServerRoom(userId: string, serverId: string) {
  ioRef?.in(rooms.user(userId)).socketsJoin(rooms.server(serverId));
}

export function leaveServerRoom(userId: string, serverId: string) {
  ioRef?.in(rooms.user(userId)).socketsLeave(rooms.server(serverId));
}

export function getIo() {
  return ioRef;
}
