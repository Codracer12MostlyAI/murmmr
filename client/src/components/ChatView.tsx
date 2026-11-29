import { Permissions } from '@shared/constants';
import { ArrowDown, AtSign, Hash, Menu, Pin, Search, Upload, Users, X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ComposeContext } from '../lib/compose';
import type { MarkdownContext } from '../lib/markdown';
import type { DMChannel, Message, PublicUser, Server } from '../lib/types';
import { can, cx, formatDateDivider, isGrouped, isSameDay, memberColor } from '../lib/utils';
import { dmName, useStore } from '../store/store';
import { MemberList } from './MemberList';
import { MessageInput, type MessageInputHandle } from './MessageInput';
import { MessageItem } from './MessageItem';
import { PinsPanel, SearchPanel } from './Panels';
import { Avatar, Spinner } from './ui';

interface Props {
  channelId: string;
  server?: Server;
  dm?: DMChannel;
}

function TypingIndicator({ channelId }: { channelId: string }) {
  const typing = useStore((s) => s.typing[channelId]);
  const users = useStore((s) => s.users);
  const meId = useStore((s) => s.me!.id);
  const ids = Object.keys(typing ?? {}).filter((id) => id !== meId);
  const names = ids.map((id) => users[id]?.displayName ?? 'Someone');
  let text = '';
  if (names.length === 1) text = `${names[0]} is typing…`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing…`;
  else if (names.length === 3) text = `${names[0]}, ${names[1]} and ${names[2]} are typing…`;
  else if (names.length > 3) text = 'Several people are typing…';
  return (
    <div className="flex h-6 items-center gap-1.5 px-4 text-xs text-muted">
      {text && (
        <>
          <span className="flex gap-0.5">
            <span className="typing-dot" />
            <span className="typing-dot" />
            <span className="typing-dot" />
          </span>
          <span className="truncate">
            <strong className="font-semibold text-text">{text.split(' is ')[0].split(' are ')[0]}</strong>
            {text.slice(text.split(' is ')[0].split(' are ')[0].length)}
          </span>
        </>
      )}
    </div>
  );
}

function MessageSkeleton() {
  // Fixed widths so the placeholder looks like a conversation, not a grid.
  const rows = [[38, 62], [24], [52, 30], [44], [28, 70], [36]];
  return (
    <div className="flex h-full flex-col justify-end gap-5 px-4 pb-6" aria-label="Loading messages">
      {rows.map((lines, i) => (
        <div key={i} className="flex gap-4" style={{ opacity: 1 - i * 0.08 }}>
          <div className="skeleton h-10 w-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2 pt-1">
            <div className="skeleton h-3 w-28" />
            {lines.map((w, j) => (
              <div key={j} className="skeleton h-3" style={{ width: `${w}%` }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ChatView({ channelId, server, dm }: Props) {
  const navigate = useNavigate();
  const state = useStore();
  const me = state.me!;
  const channel = server?.channels.find((c) => c.id === channelId);
  const data = state.messages[channelId];
  const members = server ? state.members[server.id] : undefined;
  const { loadMessages, ackChannel, setActiveChannel, setRightPanel, jumpToPresent, setMobileNav } = useStore.getState();
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // Where the "new messages" line goes: captured once per mount (ChatView is keyed by channel).
  const [markerAt] = useState<string | null>(() => useStore.getState().readStates[channelId]?.lastReadAt ?? server?.myJoinedAt ?? null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const prevFirstId = useRef<string | undefined>(undefined);
  const prevHeight = useRef(0);
  const input = useRef<MessageInputHandle>(null);
  const highlight = state.highlightMessageId;
  // Messages newer than this slide in; history loaded on open doesn't.
  const [mountedAt] = useState(() => Date.now());
  const [showJump, setShowJump] = useState(false);

  // Load + mark read on open, remember where the "new messages" line goes.
  useEffect(() => {
    setActiveChannel(channelId);
    if (!useStore.getState().messages[channelId]?.loaded) void loadMessages(channelId);
    ackChannel(channelId);
    setReplyTo(null);
    setEditingId(null);
    atBottom.current = true;
    return () => setActiveChannel(null);
  }, [channelId]);

  useEffect(() => {
    const onFocus = () => useStore.getState().activeChannelId === channelId && atBottom.current && ackChannel(channelId);
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [channelId]);

  const list = data?.list ?? [];

  // Scroll management: keep position when older messages are prepended,
  // stick to the bottom for new ones.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const firstId = list[0]?.id;
    if (prevFirstId.current && firstId !== prevFirstId.current && prevHeight.current && !highlight) {
      el.scrollTop += el.scrollHeight - prevHeight.current;
    } else if (atBottom.current && !highlight) {
      el.scrollTop = el.scrollHeight;
    }
    prevFirstId.current = firstId;
    prevHeight.current = el.scrollHeight;
  }, [list, highlight]);

  // Stay pinned to the newest message when the view resizes or images finish loading.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const keepBottom = () => {
      if (atBottom.current && !useStore.getState().highlightMessageId) el.scrollTop = el.scrollHeight;
    };
    const observer = new ResizeObserver(keepBottom);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [data?.loaded]);

  useEffect(() => {
    if (!highlight) return;
    const t = setTimeout(() => useStore.setState({ highlightMessageId: null }), 2500);
    return () => clearTimeout(t);
  }, [highlight]);

  const onScroll = () => {
    const el = scroller.current!;
    const wasAtBottom = atBottom.current;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    setShowJump(el.scrollHeight - el.scrollTop - el.clientHeight > 600);
    if (atBottom.current && !wasAtBottom && document.hasFocus()) ackChannel(channelId);
    if (el.scrollTop < 400 && data?.hasMore && !data.loading && list.length) void loadMessages(channelId, { before: list.find((m) => !m.pending)?.id });
    prevHeight.current = el.scrollHeight;
  };

  // Lists for mentions/autocomplete.
  const userList: PublicUser[] = useMemo(() => {
    if (server) return Object.values(members ?? {}).map((m) => state.users[m.userId] ?? m.user);
    return dm?.recipients.map((r) => state.users[r.id] ?? r) ?? [];
  }, [server, members, dm, state.users]);

  const allEmojis = useMemo(() => state.serverOrder.flatMap((id) => state.servers[id]?.emojis ?? []), [state.serverOrder, state.servers]);

  const compose: ComposeContext = useMemo(
    () => ({ users: userList, members, roles: server?.roles ?? [], channels: server?.channels ?? [], emojis: allEmojis, currentServerId: server?.id ?? null }),
    [userList, members, server, allEmojis],
  );

  const md: MarkdownContext = useMemo(
    () => ({
      meId: me.id,
      resolveUser: (id) => {
        const u = state.users[id];
        if (!u) return null;
        const m = members?.[id];
        return { name: m?.nickname || u.displayName, color: server ? memberColor(m, server.roles) : undefined };
      },
      resolveRole: (id) => server?.roles.find((r) => r.id === id) ?? null,
      resolveChannel: (id) => server?.channels.find((c) => c.id === id) ?? null,
      onUserClick: (id) => state.openModal({ type: 'profile', userId: id, serverId: server?.id }),
      onChannelClick: (id) => server && navigate(`/channels/${server.id}/${id}`),
    }),
    [me.id, state.users, members, server],
  );

  const onReply = useCallback((m: Message) => setReplyTo(m), []);

  const editLast = () => {
    const mine = [...list].reverse().find((m) => m.author.id === me.id && m.type === 'default' && !m.pending);
    if (mine) setEditingId(mine.id);
  };

  // Permissions / blocked state for the input.
  let disabledReason: string | undefined;
  if (server && !can(server, Permissions.SEND_MESSAGES)) disabledReason = 'You do not have permission to send messages in this channel.';
  const other = dm?.type === 'dm' ? dm.recipients.find((r) => r.id !== me.id) : undefined;
  if (other && state.relationships[other.id]?.type === 'blocked') disabledReason = "You can't send messages to a user you've blocked.";
  const canAttach = !server || can(server, Permissions.ATTACH_FILES);

  const title = server ? channel?.name ?? '' : dm ? dmName(dm, me.id) : '';
  const placeholder = server ? `Message #${title}` : `Message ${dm?.type === 'dm' ? '@' : ''}${title}`;
  const firstNewIndex = markerAt ? list.findIndex((m) => m.author.id !== me.id && !m.pending && new Date(m.createdAt) > new Date(markerAt)) : -1;
  const panel = state.rightPanel;
  const showMembersButton = !!server || dm?.type === 'group_dm';

  return (
    <div className="flex min-w-0 flex-1">
      <div
        className="relative flex min-w-0 flex-1 flex-col bg-chat"
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes('Files') && canAttach && !disabledReason) setDragging(true);
        }}
      >
        {/* header */}
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 shadow-sm">
          <button onClick={() => setMobileNav('left')} className="rounded p-1 text-muted hover:text-text md:hidden" aria-label="Open navigation">
            <Menu size={22} />
          </button>
          {server ? <Hash size={22} className="shrink-0 text-faint" /> : other ? <Avatar user={state.users[other.id] ?? other} size={26} showStatus ring="var(--bg-chat)" /> : <AtSign size={22} className="shrink-0 text-faint" />}
          <h1 className="truncate font-semibold">{title}</h1>
          {channel?.topic && (
            <>
              <div className="mx-1 hidden h-6 w-px bg-line sm:block" />
              <p className="hidden min-w-0 flex-1 truncate text-sm text-muted sm:block" title={channel.topic}>
                {channel.topic}
              </p>
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            <button onClick={() => setRightPanel(panel === 'pins' ? null : 'pins')} className={cx('rounded p-1.5 transition hover:text-text', panel === 'pins' ? 'text-text' : 'text-muted')} title="Pinned Messages" aria-label="Pinned messages">
              <Pin size={20} />
            </button>
            {showMembersButton && (
              <button onClick={() => (window.innerWidth < 1024 ? setMobileNav('right') : setRightPanel(panel === 'members' ? null : 'members'))} className={cx('rounded p-1.5 transition hover:text-text', panel === 'members' ? 'text-text' : 'text-muted')} title="Member List" aria-label="Member list">
                <Users size={20} />
              </button>
            )}
            {server && (
              <div className="relative hidden sm:block">
                <input
                  value={state.searchQuery}
                  onChange={(e) => useStore.setState({ searchQuery: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && setRightPanel('search')}
                  placeholder="Search"
                  className="h-7 w-36 rounded bg-rail pr-7 pl-2 text-sm outline-none transition-all placeholder:text-faint focus:w-56"
                />
                {state.searchQuery ? (
                  <button onClick={() => useStore.setState({ searchQuery: '' })} className="absolute top-1/2 right-1.5 -translate-y-1/2 text-faint">
                    <X size={14} />
                  </button>
                ) : (
                  <Search size={14} className="absolute top-1/2 right-2 -translate-y-1/2 text-faint" />
                )}
              </div>
            )}
            {server && (
              <button onClick={() => setRightPanel('search')} className="rounded p-1.5 text-muted hover:text-text sm:hidden" aria-label="Search">
                <Search size={20} />
              </button>
            )}
          </div>
        </header>

        {/* unread banner */}
        {firstNewIndex !== -1 && !atBottom.current && (
          <button
            onClick={() => ackChannel(channelId)}
            className="absolute top-14 left-1/2 z-10 -translate-x-1/2 animate-slide-up rounded-full bg-brand px-4 py-1.5 text-sm font-semibold text-brand-contrast shadow-lg transition hover:brightness-110"
          >
            {list.length - firstNewIndex} new message{list.length - firstNewIndex === 1 ? '' : 's'} · Mark as read
          </button>
        )}

        {/* messages */}
        <div ref={scroller} onScroll={onScroll} className="relative flex-1 overflow-y-auto overflow-x-hidden">
          {!data?.loaded ? (
            <MessageSkeleton />
          ) : (
            <div className="flex min-h-full flex-col justify-end pb-4">
              {!data.hasMore ? (
                <div className="brand-glow mx-4 mt-10 mb-2 rounded-2xl border border-line p-6">
                  {server ? (
                    <>
                      <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-soft text-brand">
                        <Hash size={36} />
                      </div>
                      <h2 className="text-3xl font-extrabold">Welcome to #{channel?.name}!</h2>
                      <p className="mt-1 text-muted">This is the start of the #{channel?.name} channel.{channel?.topic ? ` ${channel.topic}` : ''}</p>
                    </>
                  ) : (
                    <>
                      {other ? <Avatar user={state.users[other.id] ?? other} size={80} /> : <div className="flex h-20 w-20 items-center justify-center rounded-full bg-[#7c5cff] text-3xl text-white"><Users size={36} /></div>}
                      <h2 className="mt-3 text-3xl font-extrabold">{title}</h2>
                      {other && <div className="text-lg text-muted">{other.username}</div>}
                      <p className="mt-2 text-muted">{other ? `This is the beginning of your direct message history with ${other.displayName}.` : `Welcome to the beginning of the ${title} group.`}</p>
                    </>
                  )}
                </div>
              ) : (
                <div className="flex justify-center py-4">{data.loading && <Spinner className="h-6 w-6" />}</div>
              )}
              {list.map((m, i) => {
                const prev = list[i - 1];
                const newDay = !prev || !isSameDay(prev.createdAt, m.createdAt);
                const isFirstNew = i === firstNewIndex;
                return (
                  <div key={m.nonce ?? m.id} className={cx((m.pending || new Date(m.createdAt).getTime() > mountedAt) && 'msg-enter')}>
                    {(newDay || isFirstNew) && (
                      <div className={cx('relative mx-4 mt-6 mb-1 flex h-0 items-center justify-center border-t', isFirstNew ? 'border-accent' : 'border-line')}>
                        {newDay && <span className="rounded-full border border-line bg-chat px-3 py-0.5 text-[11px] font-semibold text-faint">{formatDateDivider(m.createdAt)}</span>}
                        {isFirstNew && <span className="absolute -top-2 right-0 rounded-sm bg-accent px-1 text-[10px] leading-4 font-bold text-white uppercase">New</span>}
                      </div>
                    )}
                    <MessageItem
                      message={m}
                      grouped={!newDay && !isFirstNew && isGrouped(prev, m)}
                      server={server}
                      members={members}
                      md={md}
                      compose={compose}
                      editing={editingId === m.id}
                      setEditing={setEditingId}
                      onReply={onReply}
                      highlighted={highlight === m.id}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {showJump && !data?.hasNewer && (
          <button
            onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })}
            className="glass absolute right-6 bottom-28 z-10 flex animate-slide-up items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-semibold shadow-lg transition hover:text-brand"
          >
            <ArrowDown size={15} /> Jump to latest
          </button>
        )}

        {data?.hasNewer && (
          <button onClick={() => jumpToPresent(channelId)} className="mx-4 mb-1 rounded-lg bg-elev px-4 py-2 text-left text-sm text-muted hover:text-text">
            You're viewing older messages. <span className="font-semibold text-brand">Jump to present</span>
          </button>
        )}

        <MessageInput
          ref={input}
          channelId={channelId}
          placeholder={placeholder}
          server={server}
          compose={compose}
          replyTo={replyTo}
          clearReply={() => setReplyTo(null)}
          disabledReason={disabledReason}
          canAttach={canAttach}
          onEditLast={editLast}
        />
        <div className="-mt-6">
          <TypingIndicator channelId={channelId} />
        </div>

        {dragging && (
          <div
            className="absolute inset-0 z-40 flex animate-fade items-center justify-center bg-black/60 p-8"
            onDragOver={(e) => e.preventDefault()}
            onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              input.current?.addFiles([...e.dataTransfer.files]);
            }}
          >
            <div className="pointer-events-none flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-white/50 bg-brand p-10 text-brand-contrast">
              <Upload size={48} />
              <div className="text-xl font-bold">Upload to {server ? `#${title}` : title}</div>
              <div className="text-sm opacity-80">Drop files to attach them to your message</div>
            </div>
          </div>
        )}
      </div>

      {panel === 'members' && showMembersButton && (
        <div className="hidden lg:flex">
          <MemberList server={server} dm={dm} />
        </div>
      )}
      {panel === 'pins' && <PinsPanel channelId={channelId} server={server} md={md} />}
      {panel === 'search' && server && <SearchPanel server={server} md={md} />}
    </div>
  );
}
