// Convert between what the user types (@alice, #general, :blob_happy:) and the
// wire format stored on the server (<@id>, <#id>, <:blob_happy:id>).
import type { Channel, CustomEmoji, Member, PublicUser, Role } from './types';

export interface ComposeContext {
  users: PublicUser[];
  members?: Record<string, Member>;
  roles: Role[];
  channels: Channel[];
  emojis: CustomEmoji[];
  currentServerId: string | null;
}

export function toWire(text: string, ctx: ComposeContext) {
  const byUsername = new Map(ctx.users.map((u) => [u.username.toLowerCase(), u.id]));
  const roleByName = new Map(ctx.roles.filter((r) => !r.isDefault).map((r) => [r.name.toLowerCase(), r.id]));
  const channelByName = new Map(ctx.channels.filter((c) => c.type === 'text').map((c) => [c.name.toLowerCase(), c.id]));
  // Prefer the current server's emoji when names collide.
  const emojiByName = new Map<string, CustomEmoji>();
  for (const e of [...ctx.emojis].sort((a, b) => (a.serverId === ctx.currentServerId ? 1 : 0) - (b.serverId === ctx.currentServerId ? 1 : 0))) emojiByName.set(e.name, e);

  // Leave code untouched.
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/(^|[\s(])@([a-z0-9_.]{2,32})\b/gi, (m, pre, name) => {
          if (name === 'everyone' || name === 'here') return m;
          const id = byUsername.get(name.toLowerCase());
          if (id) return `${pre}<@${id}>`;
          const roleId = roleByName.get(name.toLowerCase());
          return roleId ? `${pre}<@&${roleId}>` : m;
        })
        .replace(/(^|[\s(])#([a-z0-9\-_]{1,100})\b/gi, (m, pre, name) => {
          const id = channelByName.get(name.toLowerCase());
          return id ? `${pre}<#${id}>` : m;
        })
        .replace(/:([A-Za-z0-9_]{2,32}):/g, (m, name) => {
          const e = emojiByName.get(name);
          return e ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : m;
        });
    })
    .join('');
}

export function toEditable(content: string, ctx: ComposeContext) {
  const users = new Map(ctx.users.map((u) => [u.id, u.username]));
  return content
    .replace(/<@!?([a-z0-9]+)>/g, (m, id) => (users.has(id) ? `@${users.get(id)}` : m))
    .replace(/<@&([a-z0-9]+)>/g, (m, id) => {
      const r = ctx.roles.find((x) => x.id === id);
      return r ? `@${r.name}` : m;
    })
    .replace(/<#([a-z0-9]+)>/g, (m, id) => {
      const c = ctx.channels.find((x) => x.id === id);
      return c ? `#${c.name}` : m;
    })
    .replace(/<a?:([A-Za-z0-9_]+):[a-z0-9]+>/g, ':$1:');
}
