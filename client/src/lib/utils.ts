import { hasPermission } from '@shared/constants';
import type { Member, Message, PublicUser, Role, Server } from './types';

export { clsx as cx } from 'clsx';

export function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '?'
  );
}

/** Stable pleasant colour from an id, for avatars without an image. */
export function colorFor(id: string) {
  const palette = ['#1dc9ab', '#7c5cff', '#ff7a59', '#f5b84b', '#3b9eff', '#ff6fb1', '#3ecf8e', '#a78bfa'];
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function formatTimestamp(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (sameDay(d, now)) return `Today at ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return `Yesterday at ${time}`;
  return `${d.toLocaleDateString()} ${time}`;
}

export function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatDateDivider(iso: string) {
  return new Date(iso).toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString([], { year: 'numeric', month: 'short', day: 'numeric' });
}

export function isSameDay(a: string, b: string) {
  return sameDay(new Date(a), new Date(b));
}

/** Should `m` be shown as a continuation of `prev` (no avatar/header)? */
export function isGrouped(prev: Message | undefined, m: Message) {
  if (!prev || prev.type !== 'default' || m.type !== 'default') return false;
  if (prev.author.id !== m.author.id || m.replyTo) return false;
  if (!isSameDay(prev.createdAt, m.createdAt)) return false;
  return new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 7 * 60 * 1000;
}

export function memberColor(member: Member | undefined, roles: Role[]) {
  if (!member) return undefined;
  const top = roles
    .filter((r) => member.roleIds.includes(r.id) && !r.isDefault && r.color && r.color !== '#9aa7b4')
    .sort((a, b) => b.position - a.position)[0];
  return top?.color;
}

export function displayNameIn(user: PublicUser, member?: Member) {
  return member?.nickname || user.displayName;
}

export function can(server: Server | undefined, flag: number) {
  return !!server && hasPermission(server.myPermissions, flag);
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function debounce<T extends (...args: never[]) => void>(fn: T, ms: number) {
  let t: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? '⌘' : 'Ctrl';

export function copyText(text: string) {
  return navigator.clipboard?.writeText(text).catch(() => {});
}

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
