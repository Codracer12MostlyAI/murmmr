// Demo data: users, friendships, a server with roles/channels/messages, DMs.
// Run with `npm run seed` (wipes the database first).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_EVERYONE_PERMISSIONS, Permissions } from '../../shared/constants.js';
import { env } from '../src/env.js';

const prisma = new PrismaClient();
const DAY = 24 * 3600 * 1000;
export const DEMO_PASSWORD = 'password123';

// --- tiny PNG encoder so the seed can ship custom emoji without image deps
function crc32(buf: Buffer) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}
function png(size: number, pixel: (x: number, y: number) => [number, number, number, number]) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw.set([r, g, b, a], y * (size * 4 + 1) + 1 + x * 4);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function blobFace(base: [number, number, number], mouth: 'smile' | 'o' | 'flat') {
  const s = 64;
  return png(s, (x, y) => {
    const dx = x - 32, dy = y - 32, d = Math.hypot(dx, dy);
    if (d > 29) return [0, 0, 0, 0];
    const eye = Math.hypot(x - 22, y - 26) < 4 || Math.hypot(x - 42, y - 26) < 4;
    let m = false;
    if (mouth === 'smile') m = Math.abs(Math.hypot(dx, dy - 2) - 14) < 2 && y > 36;
    if (mouth === 'o') m = Math.abs(Math.hypot(dx, y - 42) - 5) < 2;
    if (mouth === 'flat') m = Math.abs(y - 42) < 2 && Math.abs(dx) < 10;
    if (eye || m) return [20, 24, 30, 255];
    const shade = 1 - d / 90;
    return [Math.round(base[0] * shade), Math.round(base[1] * shade), Math.round(base[2] * shade), 255];
  });
}
function saveUpload(folder: string, name: string, data: Buffer) {
  const dir = path.join(env.uploadDir, folder);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), data);
  return `/uploads/${folder}/${name}`;
}

export async function seed() {
  await prisma.server.deleteMany();
  await prisma.channel.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const now = Date.now();
  const mk = (username: string, displayName: string, extra: Record<string, unknown> = {}) =>
    prisma.user.create({ data: { username, displayName, email: `${username}@murmur.dev`, passwordHash, ...extra } });

  const alice = await mk('alice', 'Alice', {
    bio: 'Building things that hum. Coffee-powered.',
    customStatus: 'shipping the voice update 🚀',
    subTier: 'premium',
    subUntil: new Date(now + 365 * DAY),
    premiumSince: new Date(now - 200 * DAY),
    themePrimary: '#0f766e',
    themeAccent: '#7c3aed',
  });
  const bob = await mk('bob', 'Bob', { bio: 'Moderator. Ask me about synths.', customStatus: 'in the zone', status: 'dnd', subTier: 'basic', subUntil: new Date(now + 30 * DAY), premiumSince: new Date(now - 20 * DAY) });
  const carol = await mk('carol', 'Carol', { bio: 'Illustrator · cat person', customStatus: '' });
  const dave = await mk('dave', 'Dave', { bio: 'Just here for the memes.' });
  const erin = await mk('erin', 'Erin', { bio: 'Backend dev, frontend tourist.', status: 'idle' });
  const users = [alice, bob, carol, dave, erin];

  // Friends: alice↔bob, alice↔carol, bob↔erin; dave → alice pending
  const friends: [string, string][] = [[alice.id, bob.id], [alice.id, carol.id], [bob.id, erin.id]];
  for (const [a, b] of friends) {
    await prisma.relationship.createMany({ data: [{ userId: a, targetId: b, type: 'friend' }, { userId: b, targetId: a, type: 'friend' }] });
  }
  await prisma.relationship.createMany({ data: [{ userId: dave.id, targetId: alice.id, type: 'outgoing' }, { userId: alice.id, targetId: dave.id, type: 'incoming' }] });

  // --- Server
  const server = await prisma.server.create({ data: { name: 'Murmur Lounge', ownerId: alice.id } });
  await prisma.role.create({ data: { serverId: server.id, name: '@everyone', isDefault: true, permissions: DEFAULT_EVERYONE_PERMISSIONS, position: 0, hoist: false } });
  const admin = await prisma.role.create({ data: { serverId: server.id, name: 'Admin', color: '#ff7a59', permissions: Permissions.ADMINISTRATOR, position: 3 } });
  const mod = await prisma.role.create({
    data: {
      serverId: server.id,
      name: 'Moderator',
      color: '#2dd4bf',
      position: 2,
      permissions: DEFAULT_EVERYONE_PERMISSIONS | Permissions.KICK_MEMBERS | Permissions.BAN_MEMBERS | Permissions.MANAGE_MESSAGES | Permissions.MENTION_EVERYONE | Permissions.MANAGE_CHANNELS,
    },
  });
  const artist = await prisma.role.create({ data: { serverId: server.id, name: 'Artists', color: '#c084fc', position: 1, permissions: DEFAULT_EVERYONE_PERMISSIONS } });

  const members = new Map<string, string>();
  for (const [i, u] of users.entries()) {
    const m = await prisma.member.create({ data: { serverId: server.id, userId: u.id, joinedAt: new Date(now - (30 - i) * DAY) } });
    members.set(u.id, m.id);
  }
  await prisma.memberRole.createMany({
    data: [
      { memberId: members.get(alice.id)!, roleId: admin.id },
      { memberId: members.get(bob.id)!, roleId: mod.id },
      { memberId: members.get(carol.id)!, roleId: artist.id },
    ],
  });

  const info = await prisma.category.create({ data: { serverId: server.id, name: 'Information', position: 0 } });
  const text = await prisma.category.create({ data: { serverId: server.id, name: 'Text Channels', position: 1 } });
  const voice = await prisma.category.create({ data: { serverId: server.id, name: 'Voice Channels', position: 2 } });
  const ch = async (name: string, categoryId: string, position: number, type = 'text', topic = '') =>
    prisma.channel.create({ data: { serverId: server.id, categoryId, name, position, type, topic } });
  const welcome = await ch('welcome', info.id, 0, 'text', 'Start here — rules and a quick tour.');
  const announcements = await ch('announcements', info.id, 1, 'text', 'Product news and release notes.');
  const general = await ch('general', text.id, 0, 'text', 'Talk about anything. Be kind.');
  const art = await ch('art-share', text.id, 1, 'text', 'Show off what you made 🎨');
  const dev = await ch('dev-talk', text.id, 2, 'text', 'Code, tools and `npm install` horror stories.');
  await ch('Lounge', voice.id, 0, 'voice');
  await ch('Focus Room', voice.id, 1, 'voice');

  // Custom emoji (procedurally drawn)
  const emojiDefs: [string, [number, number, number], 'smile' | 'o' | 'flat'][] = [
    ['blob_happy', [45, 212, 191], 'smile'],
    ['blob_wow', [251, 191, 36], 'o'],
    ['blob_meh', [167, 139, 250], 'flat'],
  ];
  const emojis = [];
  for (const [name, color, mouth] of emojiDefs) {
    const url = saveUpload('emojis', `${name}.png`, blobFace(color, mouth));
    emojis.push(await prisma.emoji.create({ data: { serverId: server.id, name, url } }));
  }
  const stickerUrl = saveUpload('stickers', 'wave.png', blobFace([255, 122, 89], 'smile'));
  await prisma.sticker.create({ data: { serverId: server.id, name: 'hello_wave', url: stickerUrl } });

  // Boosts: alice's two included Chorus boosts on the Lounge → level 1
  await prisma.boost.createMany({
    data: [0, 1].map(() => ({ userId: alice.id, serverId: server.id, source: 'premium', expiresAt: new Date(now + 366 * DAY), assignedAt: new Date(now - 60 * DAY) })),
  });

  // --- Messages
  const post = async (channelId: string, author: { id: string }, content: string, minutesAgo: number, extra: Record<string, unknown> = {}) => {
    const createdAt = new Date(now - minutesAgo * 60 * 1000);
    const msg = await prisma.message.create({ data: { channelId, authorId: author.id, content, createdAt, ...extra } });
    await prisma.channel.update({ where: { id: channelId }, data: { lastMessageAt: createdAt } });
    return msg;
  };

  await post(
    welcome.id,
    alice,
    `# Welcome to **Murmur Lounge**! 👋\n\nA few ground rules:\n> Be kind. Keep it on-topic. No spam.\n\nHead over to <#${general.id}> to say hi, and grab a seat in a voice channel any time.`,
    60 * 24 * 3,
    { pinned: true },
  );
  await post(announcements.id, alice, '**v1.0 is live!** Voice channels, screen share and **Chorus** perks are all in. Report bugs in <#' + dev.id + '>. @everyone', 60 * 24 * 2, { mentionEveryone: true });

  const script: [typeof alice, string, number][] = [
    [alice, 'Morning everyone ☀️', 60 * 50],
    [bob, 'morning! anyone else up way too early?', 60 * 49.9],
    [carol, 'always 😅', 60 * 49.8],
    [erin, 'I never went to bed, does that count', 60 * 49.7],
    [dave, 'that counts double', 60 * 49.6],
    [alice, 'Reminder: game night in the **Lounge** voice channel tonight at 8.', 60 * 26],
    [bob, "I'll bring the snacks (virtually)", 60 * 25.9],
    [carol, '||I already know who wins||', 60 * 25.5],
    [dave, 'spoilers!! 🙈', 60 * 25.4],
    [erin, 'Quick question — does anyone know a good markdown cheat sheet?', 60 * 3],
    [alice, 'Sure! You can use **bold**, *italic*, __underline__, ~~strike~~, `inline code`, ||spoilers|| and code blocks:', 60 * 2.9],
    [alice, '```ts\nfunction greet(name: string) {\n  return `hi ${name}!`;\n}\n```', 60 * 2.85],
    [erin, 'perfect, thank you!', 60 * 2.8],
    [bob, `<@${carol.id}> loved the sketch you posted yesterday btw <:blob_happy:${emojis[0].id}>`, 60 * 1.5],
    [carol, 'aww thank you!! working on a colored version now', 60 * 1.4],
    [dave, 'has anyone tried the new Chorus profile themes? they look slick', 40],
    [alice, 'yes! you can pick two colours and your whole profile card gets a gradient ✨', 38],
    [erin, 'ok that sold me', 37],
    [bob, 'Check this out: https://github.com', 20],
    [carol, 'brb, grabbing coffee ☕', 5],
  ];
  const posted = [];
  for (const [u, content, mins] of script) {
    const mentions = [...content.matchAll(/<@([a-z0-9]+)>/g)].map((m) => m[1]);
    posted.push(await post(general.id, u, content, mins, { mentions: JSON.stringify(mentions) }));
  }
  // A reply and some reactions
  await post(general.id, erin, 'counting down the minutes 🎲', 60 * 25.3, { replyToId: posted[5].id });
  const react = (messageId: string, userId: string, emoji: string, isSuper = false) => prisma.reaction.create({ data: { messageId, userId, emoji, isSuper } });
  await react(posted[0].id, bob.id, '👋');
  await react(posted[0].id, carol.id, '👋');
  await react(posted[0].id, erin.id, '☀️');
  await react(posted[5].id, dave.id, '🎉');
  await react(posted[5].id, carol.id, '🎉');
  await react(posted[5].id, alice.id, '🎉', true);
  await react(posted[10].id, erin.id, '🙏');
  await react(posted[13].id, carol.id, `blob_happy:${emojis[0].id}`);
  await react(posted[16].id, erin.id, '😍');
  await react(posted[16].id, dave.id, '😍');

  await post(art.id, carol, 'New sketch — a lighthouse at dusk. Thoughts?', 60 * 30);
  await post(art.id, alice, 'The lighting is gorgeous 😍', 60 * 29);
  await post(dev.id, erin, 'Anyone using Prisma with both SQLite and Postgres?', 60 * 8);
  await post(dev.id, bob, 'Yep — keep the schema to portable types and swap the provider at build time.', 60 * 7.5);

  // --- DMs
  const dmAB = await prisma.channel.create({
    data: { type: 'dm', dmKey: [alice.id, bob.id].sort().join(':'), recipients: { create: [{ userId: alice.id }, { userId: bob.id }] } },
  });
  await post(dmAB.id, bob, 'hey, can you give me Manage Roles for the event?', 90);
  await post(dmAB.id, alice, 'done ✅ have fun', 85);
  await post(dmAB.id, bob, 'you\'re the best', 84);
  const group = await prisma.channel.create({
    data: { type: 'group_dm', name: 'Weekend plans', ownerId: alice.id, recipients: { create: [{ userId: alice.id }, { userId: bob.id }, { userId: carol.id }] } },
  });
  await post(group.id, carol, 'hike on saturday?', 300);
  await post(group.id, alice, "I'm in!", 290);

  // Posts above aren't in chronological order, so derive lastMessageAt from the newest message.
  for (const c of await prisma.channel.findMany({ select: { id: true } })) {
    const last = await prisma.message.findFirst({ where: { channelId: c.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
    if (last) await prisma.channel.update({ where: { id: c.id }, data: { lastMessageAt: last.createdAt } });
  }

  // Mark everything as read for alice except #general so the unread UI shows up.
  for (const c of [welcome, announcements, art, dev, dmAB, group]) {
    await prisma.readState.create({ data: { userId: alice.id, channelId: c.id, lastReadAt: new Date(now) } });
  }
  await prisma.readState.create({ data: { userId: alice.id, channelId: general.id, lastReadAt: new Date(now - 45 * 60 * 1000) } });

  console.log(`[seed] done. Log in as alice, bob, carol, dave or erin with password "${DEMO_PASSWORD}"`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seed()
    .catch((err) => {
      console.error(err);
      process.exit(1);
    })
    .finally(() => prisma.$disconnect());
}
