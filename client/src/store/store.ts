import type { UpsellCode } from '@shared/constants';
import { create } from 'zustand';
import { ApiError, api, tokenStore, upload } from '../lib/api';
import { getSocket } from '../lib/socket';
import type {
  AppConfig,
  Bootstrap,
  Channel,
  DMChannel,
  Member,
  Message,
  PublicUser,
  ReadState,
  Relationship,
  SelfUser,
  Server,
  VoiceMemberState,
} from '../lib/types';

export type ModalState =
  | { type: 'createServer' }
  | { type: 'invite'; serverId: string }
  | { type: 'serverSettings'; serverId: string; tab?: string }
  | { type: 'userSettings'; tab?: string }
  | { type: 'createChannel'; serverId: string; categoryId?: string | null; channelType?: 'text' | 'voice' }
  | { type: 'editChannel'; serverId: string; channelId: string }
  | { type: 'createCategory'; serverId: string }
  | { type: 'profile'; userId: string; serverId?: string }
  | { type: 'confirm'; title: string; body: string; confirmLabel?: string; danger?: boolean; onConfirm: () => Promise<unknown> | void }
  | { type: 'boost'; serverId: string }
  | { type: 'gift'; channelId?: string }
  | { type: 'newDM' }
  | { type: 'quickSwitcher' }
  | { type: 'lightbox'; url: string; name?: string }
  | { type: 'nickname'; serverId: string }
  | { type: 'keybinds' };

export interface UpsellState {
  code: UpsellCode;
  message?: string;
  limit?: number;
  perk?: string;
}

export interface ChannelMessages {
  list: Message[];
  hasMore: boolean;
  hasNewer: boolean;
  loading: boolean;
  loaded: boolean;
}

export interface VoiceSession {
  channelId: string;
  serverId: string;
  connecting: boolean;
  streaming: boolean;
  error?: string;
}

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
}

type RightPanel = 'members' | 'pins' | 'search' | null;

interface State {
  status: 'loading' | 'ready' | 'anon';
  me: SelfUser | null;
  config: AppConfig | null;
  servers: Record<string, Server>;
  serverOrder: string[];
  members: Record<string, Record<string, Member>>;
  users: Record<string, PublicUser>;
  dms: Record<string, DMChannel>;
  relationships: Record<string, Relationship>;
  messages: Record<string, ChannelMessages>;
  readStates: Record<string, ReadState>;
  typing: Record<string, Record<string, number>>;
  activeChannelId: string | null;
  highlightMessageId: string | null;

  voice: VoiceSession | null;
  selfMuted: boolean;
  selfDeafened: boolean;
  remoteStreams: Record<string, MediaStream>;
  localScreen: MediaStream | null;
  localSpeaking: boolean;

  modals: ModalState[];
  upsell: UpsellState | null;
  toasts: Toast[];
  rightPanel: RightPanel;
  searchQuery: string;
  mobileNav: 'left' | 'right' | null;
}

interface Actions {
  bootstrap(): Promise<void>;
  setAuth(token: string): Promise<void>;
  logout(): void;
  patchMe(patch: Partial<SelfUser>): void;
  updateProfile(patch: Record<string, unknown>): Promise<void>;

  upsertServer(server: Server): void;
  removeServer(serverId: string): void;
  refreshServer(serverId: string): Promise<void>;
  loadMembers(serverId: string, force?: boolean): Promise<void>;
  upsertMember(member: Member): void;
  upsertUser(user: PublicUser): void;

  loadMessages(channelId: string, opts?: { before?: string }): Promise<void>;
  jumpToMessage(channelId: string, messageId: string): Promise<void>;
  jumpToPresent(channelId: string): Promise<void>;
  sendMessage(channelId: string, content: string, opts?: { replyToId?: string | null; files?: File[]; stickerId?: string; onProgress?: (f: number) => void }): Promise<void>;
  retryMessage(channelId: string, nonce: string): Promise<void>;
  discardMessage(channelId: string, nonce: string): void;
  receiveMessage(message: Message, nonce?: string): void;
  replaceMessage(message: Message): void;
  removeMessage(channelId: string, id: string): void;
  toggleReaction(message: Message, emoji: string, isSuper?: boolean): Promise<void>;
  applyReaction(p: { messageId: string; channelId: string; emoji: string; userId: string; isSuper?: boolean }, add: boolean): void;
  ackChannel(channelId: string): void;
  setActiveChannel(channelId: string | null): void;

  openModal(modal: ModalState): void;
  closeModal(): void;
  openUpsell(u: UpsellState): void;
  closeUpsell(): void;
  toast(text: string, kind?: Toast['kind']): void;
  handleError(err: unknown): void;
  setRightPanel(panel: RightPanel): void;
  setMobileNav(nav: 'left' | 'right' | null): void;
}

export type Store = State & Actions;

const emptyChannel = (): ChannelMessages => ({ list: [], hasMore: true, hasNewer: false, loading: false, loaded: false });

const initialState: State = {
  status: tokenStore.get() ? 'loading' : 'anon',
  me: null,
  config: null,
  servers: {},
  serverOrder: [],
  members: {},
  users: {},
  dms: {},
  relationships: {},
  messages: {},
  readStates: {},
  typing: {},
  activeChannelId: null,
  highlightMessageId: null,
  voice: null,
  selfMuted: false,
  selfDeafened: false,
  remoteStreams: {},
  localScreen: null,
  localSpeaking: false,
  modals: [],
  upsell: null,
  toasts: [],
  rightPanel: typeof window !== 'undefined' && window.innerWidth >= 1100 ? 'members' : null,
  searchQuery: '',
  mobileNav: null,
};

let toastId = 0;
let ackTimers: Record<string, ReturnType<typeof setTimeout>> = {};

function sortedInsert(list: Message[], m: Message) {
  // Keep messages ordered by createdAt (optimistic ones have local times).
  const idx = list.findIndex((x) => x.createdAt > m.createdAt && !x.pending);
  if (idx === -1) return [...list, m];
  return [...list.slice(0, idx), m, ...list.slice(idx)];
}

export const useStore = create<Store>((set, get) => ({
  ...initialState,

  async bootstrap() {
    try {
      const data = await api<Bootstrap>('/users/bootstrap');
      const users: Record<string, PublicUser> = {};
      for (const dm of data.dms) for (const u of dm.recipients) users[u.id] = u;
      for (const r of data.relationships) users[r.user.id] = r.user;
      users[data.user.id] = data.user;
      set({
        status: 'ready',
        me: data.user,
        config: data.config,
        servers: Object.fromEntries(data.servers.map((s) => [s.id, s])),
        serverOrder: data.servers.map((s) => s.id),
        dms: Object.fromEntries(data.dms.map((d) => [d.id, d])),
        relationships: Object.fromEntries(data.relationships.map((r) => [r.userId, r])),
        readStates: Object.fromEntries(data.readStates.map((r) => [r.channelId, r])),
        users: { ...get().users, ...users },
        selfMuted: !!data.user.settings.selfMuted,
        selfDeafened: !!data.user.settings.selfDeafened,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        tokenStore.set(null);
        set({ status: 'anon' });
      } else {
        throw err;
      }
    }
  },

  async setAuth(token) {
    // Session (App.tsx) bootstraps whenever status becomes 'loading'.
    tokenStore.set(token);
    set({ status: 'loading' });
  },

  logout() {
    tokenStore.set(null);
    set({ ...initialState, status: 'anon' });
  },

  patchMe(patch) {
    const me = get().me;
    if (!me) return;
    const next = { ...me, ...patch };
    set({ me: next, users: { ...get().users, [me.id]: { ...get().users[me.id], ...next } } });
  },

  async updateProfile(patch) {
    const me = await api<SelfUser>('/users/me', { method: 'PATCH', body: patch });
    get().patchMe(me);
  },

  upsertServer(server) {
    const { servers, serverOrder } = get();
    set({
      servers: { ...servers, [server.id]: server },
      serverOrder: serverOrder.includes(server.id) ? serverOrder : [...serverOrder, server.id],
    });
  },

  removeServer(serverId) {
    const servers = { ...get().servers };
    delete servers[serverId];
    set({
      servers,
      serverOrder: get().serverOrder.filter((id) => id !== serverId),
      modals: get().modals.filter((m) => !('serverId' in m) || m.serverId !== serverId),
    });
  },

  async refreshServer(serverId) {
    try {
      const server = await api<Server>(`/servers/${serverId}`);
      get().upsertServer(server);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) get().removeServer(serverId);
    }
  },

  async loadMembers(serverId, force) {
    if (get().members[serverId] && !force) return;
    const list = await api<Member[]>(`/servers/${serverId}/members`);
    const users = { ...get().users };
    for (const m of list) users[m.userId] = m.user;
    set({ members: { ...get().members, [serverId]: Object.fromEntries(list.map((m) => [m.userId, m])) }, users });
  },

  upsertMember(member) {
    const current = get().members[member.serverId];
    set({ users: { ...get().users, [member.userId]: member.user } });
    if (!current) return;
    set({ members: { ...get().members, [member.serverId]: { ...current, [member.userId]: member } } });
  },

  upsertUser(user) {
    const s = get();
    const users = { ...s.users, [user.id]: { ...s.users[user.id], ...user } };
    const patch: Partial<State> = { users };
    if (s.me?.id === user.id) patch.me = { ...s.me, ...user };
    // Keep DM recipient copies fresh too.
    let dmsChanged = false;
    const dms = { ...s.dms };
    for (const dm of Object.values(dms)) {
      if (dm.recipients.some((r) => r.id === user.id)) {
        dms[dm.id] = { ...dm, recipients: dm.recipients.map((r) => (r.id === user.id ? { ...r, ...user } : r)) };
        dmsChanged = true;
      }
    }
    if (dmsChanged) patch.dms = dms;
    if (s.relationships[user.id]) patch.relationships = { ...s.relationships, [user.id]: { ...s.relationships[user.id], user: { ...s.relationships[user.id].user, ...user } } };
    set(patch);
  },

  async loadMessages(channelId, opts = {}) {
    const current = get().messages[channelId] ?? emptyChannel();
    if (current.loading || (opts.before && !current.hasMore)) return;
    set({ messages: { ...get().messages, [channelId]: { ...current, loading: true } } });
    try {
      const q = new URLSearchParams({ limit: '50' });
      if (opts.before) q.set('before', opts.before);
      const res = await api<{ messages: Message[]; hasMore: boolean }>(`/channels/${channelId}/messages?${q}`);
      const latest = get().messages[channelId] ?? emptyChannel();
      const pending = latest.list.filter((m) => m.pending || m.failed);
      const list = opts.before ? [...res.messages, ...latest.list] : [...res.messages, ...pending];
      const users = { ...get().users };
      for (const m of res.messages) if (!users[m.author.id]) users[m.author.id] = m.author;
      set({ users, messages: { ...get().messages, [channelId]: { list, hasMore: res.hasMore, hasNewer: opts.before ? latest.hasNewer : false, loading: false, loaded: true } } });
    } catch (err) {
      set({ messages: { ...get().messages, [channelId]: { ...current, loading: false } } });
      get().handleError(err);
    }
  },

  async jumpToMessage(channelId, messageId) {
    const current = get().messages[channelId];
    if (current?.list.some((m) => m.id === messageId)) {
      set({ highlightMessageId: messageId });
      return;
    }
    const res = await api<{ messages: Message[]; hasMore: boolean; hasNewer: boolean }>(`/channels/${channelId}/messages?around=${messageId}&limit=50`);
    set({
      messages: { ...get().messages, [channelId]: { list: res.messages, hasMore: res.hasMore, hasNewer: res.hasNewer, loading: false, loaded: true } },
      highlightMessageId: messageId,
    });
  },

  async jumpToPresent(channelId) {
    set({ messages: { ...get().messages, [channelId]: emptyChannel() } });
    await get().loadMessages(channelId);
  },

  async sendMessage(channelId, content, opts = {}) {
    const me = get().me!;
    const nonce = `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
    const replyTo = opts.replyToId ? get().messages[channelId]?.list.find((m) => m.id === opts.replyToId) : null;
    const optimistic: Message = {
      id: nonce,
      nonce,
      channelId,
      author: get().users[me.id] ?? me,
      content,
      type: 'default',
      editedAt: null,
      pinned: false,
      mentionEveryone: false,
      mentions: [],
      mentionRoles: [],
      embeds: [],
      attachments: (opts.files ?? []).map((f, i) => ({
        id: `${nonce}-${i}`,
        url: f.type.startsWith('image/') ? URL.createObjectURL(f) : '',
        filename: f.name,
        size: f.size,
        contentType: f.type,
        width: null,
        height: null,
      })),
      reactions: [],
      sticker: null,
      replyTo: replyTo ? { id: replyTo.id, content: replyTo.content, author: replyTo.author } : null,
      createdAt: new Date().toISOString(),
      pending: true,
      localFiles: opts.files,
    };
    const ch = get().messages[channelId] ?? { ...emptyChannel(), loaded: true };
    set({ messages: { ...get().messages, [channelId]: { ...ch, list: [...ch.list, optimistic] } } });
    await submit(channelId, optimistic, opts);
  },

  async retryMessage(channelId, nonce) {
    const ch = get().messages[channelId];
    const msg = ch?.list.find((m) => m.nonce === nonce);
    if (!msg) return;
    set({ messages: { ...get().messages, [channelId]: { ...ch, list: ch.list.map((m) => (m.nonce === nonce ? { ...m, pending: true, failed: false } : m)) } } });
    await submit(channelId, msg, { replyToId: msg.replyTo?.id, files: msg.localFiles });
  },

  discardMessage(channelId, nonce) {
    const ch = get().messages[channelId];
    if (!ch) return;
    set({ messages: { ...get().messages, [channelId]: { ...ch, list: ch.list.filter((m) => m.nonce !== nonce) } } });
  },

  receiveMessage(message, nonce) {
    const s = get();
    const ch = s.messages[message.channelId];
    if (ch?.loaded && !ch.hasNewer) {
      let list = ch.list;
      if (nonce && list.some((m) => m.nonce === nonce)) {
        // Swap the optimistic message in place, keeping its nonce so the row (React key) stays mounted.
        list = list.filter((m) => m.id !== message.id || m.nonce === nonce).map((m) => (m.nonce === nonce ? { ...message, nonce } : m));
      } else if (!list.some((m) => m.id === message.id)) {
        list = sortedInsert(list, message);
      }
      set({ messages: { ...s.messages, [message.channelId]: { ...ch, list } } });
    }
    set({ users: { ...get().users, [message.author.id]: { ...get().users[message.author.id], ...message.author } } });
    // Bump channel activity for unread tracking.
    const server = Object.values(s.servers).find((sv) => sv.channels.some((c) => c.id === message.channelId));
    if (server) {
      set({
        servers: {
          ...get().servers,
          [server.id]: { ...server, channels: server.channels.map((c) => (c.id === message.channelId ? { ...c, lastMessageAt: message.createdAt } : c)) },
        },
      });
    } else if (s.dms[message.channelId]) {
      set({ dms: { ...get().dms, [message.channelId]: { ...s.dms[message.channelId], lastMessageAt: message.createdAt } } });
    }
    if (message.author.id === s.me?.id) {
      set({ readStates: { ...get().readStates, [message.channelId]: { channelId: message.channelId, lastReadAt: message.createdAt, mentionCount: 0 } } });
    }
    // Clear typing for the author.
    const typing = get().typing[message.channelId];
    if (typing?.[message.author.id]) {
      const next = { ...typing };
      delete next[message.author.id];
      set({ typing: { ...get().typing, [message.channelId]: next } });
    }
  },

  replaceMessage(message) {
    const ch = get().messages[message.channelId];
    if (!ch) return;
    set({ messages: { ...get().messages, [message.channelId]: { ...ch, list: ch.list.map((m) => (m.id === message.id ? { ...message } : m)) } } });
  },

  removeMessage(channelId, id) {
    const ch = get().messages[channelId];
    if (!ch) return;
    set({ messages: { ...get().messages, [channelId]: { ...ch, list: ch.list.filter((m) => m.id !== id) } } });
  },

  async toggleReaction(message, emoji, isSuper) {
    const me = get().me!;
    const existing = message.reactions.find((r) => r.emoji === emoji);
    const mine = existing?.userIds.includes(me.id);
    const p = { messageId: message.id, channelId: message.channelId, emoji, userId: me.id, isSuper };
    get().applyReaction(p, !mine);
    try {
      await api(`/messages/${message.id}/reactions/${encodeURIComponent(emoji)}${isSuper ? '?super=1' : ''}`, { method: mine ? 'DELETE' : 'PUT' });
    } catch (err) {
      get().applyReaction(p, !!mine);
      get().handleError(err);
    }
  },

  applyReaction({ messageId, channelId, emoji, userId, isSuper }, add) {
    const ch = get().messages[channelId];
    if (!ch) return;
    const list = ch.list.map((m) => {
      if (m.id !== messageId) return m;
      let reactions = m.reactions.map((r) => ({ ...r }));
      let group = reactions.find((r) => r.emoji === emoji);
      if (add) {
        if (!group) {
          group = { emoji, userIds: [], superUserIds: [] };
          reactions.push(group);
        }
        if (!group.userIds.includes(userId)) group.userIds = [...group.userIds, userId];
        if (isSuper && !group.superUserIds.includes(userId)) group.superUserIds = [...group.superUserIds, userId];
      } else if (group) {
        group.userIds = group.userIds.filter((id) => id !== userId);
        group.superUserIds = group.superUserIds.filter((id) => id !== userId);
        reactions = reactions.filter((r) => r.userIds.length > 0);
      }
      return { ...m, reactions };
    });
    set({ messages: { ...get().messages, [channelId]: { ...ch, list } } });
  },

  ackChannel(channelId) {
    const now = new Date().toISOString();
    const rs = get().readStates[channelId];
    set({ readStates: { ...get().readStates, [channelId]: { channelId, lastReadAt: now, mentionCount: 0 } } });
    if (rs && rs.mentionCount === 0 && ackTimers[channelId]) return;
    clearTimeout(ackTimers[channelId]);
    ackTimers[channelId] = setTimeout(() => {
      delete ackTimers[channelId];
      getSocket()?.emit('channel:ack', { channelId });
    }, 400);
  },

  setActiveChannel(channelId) {
    set({ activeChannelId: channelId });
  },

  openModal(modal) {
    // Full-screen settings replace the stack; everything else stacks on top.
    const base = modal.type === 'userSettings' || modal.type === 'serverSettings' ? [] : get().modals.filter((m) => m.type !== modal.type);
    set({ modals: [...base, modal] });
  },
  closeModal() {
    set({ modals: get().modals.slice(0, -1) });
  },
  openUpsell(u) {
    set({ upsell: u });
  },
  closeUpsell() {
    set({ upsell: null });
  },
  toast(text, kind = 'info') {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, text, kind }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 4200);
  },
  handleError(err) {
    if (err instanceof ApiError && err.isUpsell) {
      get().openUpsell({ code: err.upsellCode, message: err.message, limit: err.data.limit as number | undefined, perk: err.data.perk as string | undefined });
      return;
    }
    get().toast(err instanceof Error ? err.message : 'Something went wrong', 'error');
  },
  setRightPanel(panel) {
    set({ rightPanel: panel });
  },
  setMobileNav(nav) {
    set({ mobileNav: nav });
  },
}));

async function submit(channelId: string, msg: Message, opts: { replyToId?: string | null; files?: File[]; stickerId?: string; onProgress?: (f: number) => void }) {
  const { getState, setState } = useStore;
  try {
    let res: { message: Message; nonce?: string };
    if (opts.files?.length) {
      const form = new FormData();
      form.append('content', msg.content);
      form.append('nonce', msg.nonce!);
      if (opts.replyToId) form.append('replyToId', opts.replyToId);
      for (const f of opts.files) form.append('files', f);
      res = await upload(`/channels/${channelId}/messages`, form, { onProgress: opts.onProgress });
    } else {
      res = await api(`/channels/${channelId}/messages`, { body: { content: msg.content, nonce: msg.nonce, replyToId: opts.replyToId ?? null, stickerId: opts.stickerId } });
    }
    getState().receiveMessage(res.message, msg.nonce);
  } catch (err) {
    const ch = getState().messages[channelId];
    if (ch) {
      // Upsell-type failures remove the optimistic message; others stay as "failed" with retry.
      const isUpsell = err instanceof ApiError && err.isUpsell;
      setState({
        messages: {
          ...getState().messages,
          [channelId]: { ...ch, list: isUpsell ? ch.list.filter((m) => m.nonce !== msg.nonce) : ch.list.map((m) => (m.nonce === msg.nonce ? { ...m, pending: false, failed: true } : m)) },
        },
      });
    }
    getState().handleError(err);
  }
}

// ---------------------------------------------------------------- selectors
export function isChannelUnread(s: State, channel: Pick<Channel, 'id' | 'lastMessageAt'>, fallbackReadAt?: string) {
  if (!channel.lastMessageAt) return false;
  const read = s.readStates[channel.id]?.lastReadAt ?? fallbackReadAt;
  if (!read) return true;
  return new Date(channel.lastMessageAt).getTime() > new Date(read).getTime();
}

export function serverUnread(s: State, server: Server) {
  let unread = false;
  let mentions = 0;
  for (const c of server.channels) {
    if (c.type !== 'text') continue;
    if (isChannelUnread(s, c, server.myJoinedAt)) unread = true;
    mentions += s.readStates[c.id]?.mentionCount ?? 0;
  }
  return { unread, mentions };
}

export function totalMentions(s: State) {
  let total = 0;
  for (const rs of Object.values(s.readStates)) total += rs.mentionCount;
  return total + Object.values(s.relationships).filter((r) => r.type === 'incoming').length;
}

export function voiceStatesFor(s: State, serverId: string, channelId: string): VoiceMemberState[] {
  return s.servers[serverId]?.voiceStates[channelId] ?? [];
}

export function dmName(dm: DMChannel, meId: string) {
  if (dm.type === 'group_dm') return dm.name || dm.recipients.filter((r) => r.id !== meId).map((r) => r.displayName).join(', ') || 'Empty group';
  return dm.recipients.find((r) => r.id !== meId)?.displayName ?? 'Unknown';
}
