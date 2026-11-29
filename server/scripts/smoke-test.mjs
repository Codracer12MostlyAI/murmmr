// End-to-end smoke test against a running API (default http://localhost:3001).
// Run after `npm run seed`: node server/scripts/smoke-test.mjs
import { io } from 'socket.io-client';

const BASE = process.env.API_URL ?? 'http://localhost:3001';
let failures = 0;
const ok = (cond, label) => {
  console.log(`${cond ? '✔' : '✘'} ${label}`);
  if (!cond) failures++;
};

async function api(path, { token, method = 'GET', body, form } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers['content-type'] = 'application/json';
  const res = await fetch(`${BASE}/api${path}`, { method, headers, body: form ?? (body ? JSON.stringify(body) : undefined) });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const login = async (login) => (await api('/auth/login', { method: 'POST', body: { login, password: 'password123' } })).data.token;
const connect = (token) =>
  new Promise((resolve, reject) => {
    const s = io(BASE, { auth: { token }, transports: ['websocket'] });
    s.on('connect', () => resolve(s));
    s.on('connect_error', reject);
  });
const waitFor = (socket, event, pred = () => true, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    const h = (p) => {
      if (pred(p)) {
        clearTimeout(t);
        socket.off(event, h);
        resolve(p);
      }
    };
    socket.on(event, h);
  });

// ---------------------------------------------------------------- phase 1: auth
const uname = `test${Date.now().toString(36)}`;
const reg = await api('/auth/register', { method: 'POST', body: { email: `${uname}@example.com`, username: uname, password: 'supersecret1' } });
ok(reg.status === 201 && reg.data.token, 'register returns a token');
ok((await api('/auth/register', { method: 'POST', body: { email: `${uname}@example.com`, username: `${uname}x`, password: 'supersecret1' } })).status === 400, 'duplicate email rejected');
ok((await api('/auth/login', { method: 'POST', body: { login: uname, password: 'wrong-password' } })).status === 401, 'wrong password rejected');
ok((await api('/users/me')).status === 401, 'unauthenticated /me rejected');
const testToken = reg.data.token;
ok((await api('/users/me', { token: testToken })).data.username === uname, '/me returns the user');

// ---------------------------------------------------------------- phase 2: servers + messaging
const alice = await login('alice');
const bob = await login('bob');
const dave = await login('dave');
const boot = (await api('/users/bootstrap', { token: alice })).data;
ok(boot.servers.length === 1 && boot.dms.length === 2, 'bootstrap has seeded server and DMs');
const lounge = boot.servers[0];
const general = lounge.channels.find((c) => c.name === 'general');
ok(lounge.perks.level === 1, 'seeded server is at boost level 1');

const history = (await api(`/channels/${general.id}/messages?limit=10`, { token: alice })).data;
ok(history.messages.length === 10 && history.hasMore, 'message history paginates');
const older = (await api(`/channels/${general.id}/messages?limit=10&before=${history.messages[0].id}`, { token: alice })).data;
ok(older.messages.length > 0 && new Date(older.messages.at(-1).createdAt) <= new Date(history.messages[0].createdAt), 'before-cursor returns older messages');

const sa = await connect(alice);
const sb = await connect(bob);
const nonce = `n${Date.now()}`;
const got = waitFor(sb, 'message:create', (p) => p.nonce === nonce);
const sent = await api(`/channels/${general.id}/messages`, { token: alice, method: 'POST', body: { content: `hello **bob** <@${boot.relationships.find((r) => r.user.username === 'bob').userId}>`, nonce } });
ok(sent.status === 201, 'send message');
const evt = await got;
ok(evt.message.id === sent.data.message.id, 'bob receives message:create in real time with nonce');
ok(evt.message.mentions.length === 1, 'mention parsed');

const typing = waitFor(sb, 'typing:start', (p) => p.channelId === general.id);
sa.emit('typing:start', { channelId: general.id });
ok((await typing).userId === boot.user.id, 'typing indicator relayed');

const edited = waitFor(sb, 'message:update', (p) => p.message.id === sent.data.message.id);
await api(`/messages/${sent.data.message.id}`, { token: alice, method: 'PATCH', body: { content: 'edited!' } });
ok((await edited).message.editedAt, 'edit broadcast');

const reacted = waitFor(sb, 'reaction:add');
await api(`/messages/${sent.data.message.id}/reactions/${encodeURIComponent('🔥')}`, { token: alice, method: 'PUT' });
ok((await reacted).emoji === '🔥', 'reaction broadcast');

ok((await api(`/messages/${sent.data.message.id}`, { token: bob, method: 'PATCH', body: { content: 'hijack' } })).status === 403, "can't edit someone else's message");
ok((await api(`/messages/${sent.data.message.id}`, { token: dave, method: 'DELETE' })).status === 403, 'member without Manage Messages cannot delete others');
const deleted = waitFor(sb, 'message:delete');
ok((await api(`/messages/${sent.data.message.id}`, { token: bob, method: 'DELETE' })).status === 200, 'moderator can delete others');
await deleted;

const search = (await api(`/servers/${lounge.id}/search?q=markdown`, { token: alice })).data;
ok(search.total >= 1, 'server search finds messages');

// ---------------------------------------------------------------- phase 3: DMs, friends, presence
const presence = waitFor(sa, 'presence:update', (p) => p.presence === 'offline');
sb.disconnect();
ok((await presence).presence === 'offline', 'presence goes offline on disconnect');

const daveBoot = (await api('/users/bootstrap', { token: dave })).data;
const aliceId = boot.user.id;
ok(daveBoot.relationships.some((r) => r.userId === aliceId && r.type === 'outgoing'), 'dave has outgoing request to alice');
const relEvt = waitFor(sa, 'relationship:update', (p) => p.userId === daveBoot.user.id);
await api(`/relationships/${daveBoot.user.id}`, { token: alice, method: 'PUT', body: { type: 'friend' } });
ok((await relEvt).type === 'friend', 'accepting a friend request updates in real time');
const dm = (await api('/dms', { token: dave, method: 'POST', body: { recipientIds: [aliceId] } })).data;
ok(dm.type === 'dm', 'open DM');
const dmMsg = waitFor(sa, 'message:create', (p) => p.message.channelId === dm.id);
await api(`/channels/${dm.id}/messages`, { token: dave, method: 'POST', body: { content: 'hi alice' } });
await dmMsg;
ok(true, 'DM delivered in real time');
await api(`/relationships/${aliceId}`, { token: dave, method: 'PUT', body: { type: 'blocked' } });
ok((await api(`/channels/${dm.id}/messages`, { token: alice, method: 'POST', body: { content: 'hey?' } })).status === 403, 'blocked users cannot DM');
await api(`/relationships/${aliceId}`, { token: dave, method: 'DELETE' });

// ---------------------------------------------------------------- phase 4: permissions, invites, premium limits
ok((await api(`/servers/${lounge.id}/channels`, { token: dave, method: 'POST', body: { name: 'nope' } })).status === 403, 'member cannot create channels');
const inv = (await api(`/servers/${lounge.id}/invites`, { token: alice, method: 'POST', body: { maxAgeSeconds: 3600, maxUses: 1 } })).data;
ok(inv.code, 'create invite');
ok((await api(`/invites/${inv.code}`, { token: testToken, method: 'POST' })).status === 200, 'join via invite');
ok((await api(`/invites/${inv.code}`, { token: testToken })).status === 404, 'invite expires after max uses');
const long = 'x'.repeat(2500);
const tooLong = await api(`/channels/${general.id}/messages`, { token: testToken, method: 'POST', body: { content: long } });
ok(tooLong.status === 400 && tooLong.data.code === 'MESSAGE_TOO_LONG', 'free user hits 2000-char limit');
ok((await api(`/channels/${general.id}/messages`, { token: alice, method: 'POST', body: { content: long } })).status === 201, 'Chorus user can send 4000 chars');
const emojiId = lounge.emojis[0].id;
const ownServer = (await api('/servers', { token: testToken, method: 'POST', body: { name: 'Test Server' } })).data;
const otherChannel = ownServer.channels.find((c) => c.type === 'text');
const foreignEmoji = await api(`/channels/${otherChannel.id}/messages`, { token: testToken, method: 'POST', body: { content: `<:blob_happy:${emojiId}>` } });
ok(foreignEmoji.status === 403 && foreignEmoji.data.code === 'PREMIUM_EMOJI', 'free user cannot use emoji from another server');
const superR = await api(`/messages/${evt.message.id}/reactions/x?super=1`, { token: testToken, method: 'PUT' });
ok(superR.status === 403 || superR.status === 404, 'super reactions gated');
const big = new FormData();
big.append('content', 'big file');
big.append('files', new Blob([new Uint8Array(11 * 1024 * 1024)]), 'big.bin');
const bigRes = await api(`/channels/${otherChannel.id}/messages`, { token: testToken, method: 'POST', form: big });
ok(bigRes.status === 413 && bigRes.data.code === 'UPLOAD_TOO_LARGE', 'free user hits 10 MB upload limit');
const small = new FormData();
small.append('content', 'small file');
small.append('files', new Blob(['hello world']), 'hello.txt');
const smallRes = await api(`/channels/${otherChannel.id}/messages`, { token: testToken, method: 'POST', form: small });
ok(smallRes.status === 201 && smallRes.data.message.attachments.length === 1, 'small upload works');

const checkout = await api('/billing/checkout', { token: testToken, method: 'POST', body: { plan: 'premium_monthly' } });
ok(checkout.data.simulated || checkout.data.url, 'checkout returns a Stripe URL or activates in simulated mode');
if (checkout.data.simulated) {
  const status = (await api('/billing/status', { token: testToken })).data;
  ok(status.tier === 'premium', 'simulated subscription activates Chorus');
  const boosts = (await api('/boosts/me', { token: testToken })).data;
  ok(boosts.length === 2, 'Chorus includes 2 boosts');
  const gift = (await api('/billing/gifts/checkout', { token: alice, method: 'POST', body: { tier: 'basic' } })).data;
  ok(gift.code, 'buy a gift code');
  ok((await api(`/billing/gifts/${gift.code}/redeem`, { token: dave, method: 'POST' })).data.tier === 'basic', 'friend redeems gift');
  ok((await api(`/billing/gifts/${gift.code}/redeem`, { token: bob, method: 'POST' })).status === 400, 'gift cannot be redeemed twice');
}
await api(`/servers/${ownServer.id}`, { token: testToken, method: 'DELETE' });

// ---------------------------------------------------------------- phase 5: voice signaling
const voiceChannel = lounge.channels.find((c) => c.type === 'voice');
const sb2 = await connect(bob);
const joinA = await new Promise((r) => sa.emit('voice:join', { channelId: voiceChannel.id }, r));
ok(joinA.ok && joinA.peers.length === 0, 'alice joins voice');
const peerJoined = waitFor(sa, 'voice:peer-joined');
const joinB = await new Promise((r) => sb2.emit('voice:join', { channelId: voiceChannel.id }, r));
ok(joinB.ok && joinB.peers.includes(aliceId), 'bob joins and sees alice as a peer');
await peerJoined;
const signal = waitFor(sa, 'voice:signal');
sb2.emit('voice:signal', { to: aliceId, data: { description: { type: 'offer', sdp: 'x' } } });
ok((await signal).data.description.type === 'offer', 'signaling relayed between peers');
const stream = await new Promise((r) => sa.emit('voice:stream', { streaming: true }, r));
ok(stream.hd === true && stream.maxHeight === 1080, 'Chorus user gets HD screen share');

sa.disconnect();
sb2.disconnect();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
