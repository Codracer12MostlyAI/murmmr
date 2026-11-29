import { Ban, Check, Menu, MessageCircle, MoreVertical, UserMinus, Users, Volume2, X } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import type { DMChannel, Relationship } from '../lib/types';
import { cx } from '../lib/utils';
import { useStore } from '../store/store';
import { Avatar, Button, EmptyState, MenuItem, MenuPanel, STATUS_LABELS, Tooltip, WaveIllustration, usePopover } from './ui';

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add';

function IconAction({ label, onClick, children, danger }: { label: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <Tooltip label={label}>
      <button
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className={cx('flex h-9 w-9 items-center justify-center rounded-full bg-elev text-muted transition', danger ? 'hover:text-danger' : 'hover:text-text')}
        aria-label={label}
      >
        {children}
      </button>
    </Tooltip>
  );
}

function FriendRow({ rel }: { rel: Relationship }) {
  const user = useStore((s) => s.users[rel.userId]) ?? rel.user;
  const { openModal, handleError } = useStore.getState();
  const navigate = useNavigate();
  const { open, setOpen, ref } = usePopover();

  const message = async () => {
    try {
      const dm = await api<DMChannel>('/dms', { body: { recipientIds: [rel.userId] } });
      useStore.setState({ dms: { ...useStore.getState().dms, [dm.id]: dm } });
      navigate(`/channels/@me/${dm.id}`);
    } catch (err) {
      handleError(err);
    }
  };
  const remove = () => api(`/relationships/${rel.userId}`, { method: 'DELETE' }).catch(handleError);
  const block = () => api(`/relationships/${rel.userId}`, { method: 'PUT', body: { type: 'blocked' } }).catch(handleError);

  const subtitle =
    rel.type === 'incoming' ? 'Incoming Friend Request' : rel.type === 'outgoing' ? 'Outgoing Friend Request' : rel.type === 'blocked' ? 'Blocked' : user.customStatus || STATUS_LABELS[user.presence];

  return (
    <div
      onClick={() => (rel.type === 'friend' ? message() : openModal({ type: 'profile', userId: rel.userId }))}
      className="group flex cursor-pointer items-center gap-3 border-t border-line px-2 py-3 transition first:border-transparent hover:rounded-lg hover:border-transparent hover:bg-hover"
    >
      <Avatar user={user} size={36} showStatus={rel.type === 'friend'} ring="var(--bg-chat)" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="truncate font-semibold">{user.displayName}</span>
          <span className="hidden truncate text-sm text-faint group-hover:inline">{user.username}</span>
        </div>
        <div className="truncate text-sm text-muted">{subtitle}</div>
      </div>
      <div className="flex gap-2">
        {rel.type === 'friend' && (
          <>
            <IconAction label="Message" onClick={message}>
              <MessageCircle size={18} />
            </IconAction>
            <div ref={ref} className="relative" onClick={(e) => e.stopPropagation()}>
              <IconAction label="More" onClick={() => setOpen(!open)}>
                <MoreVertical size={18} />
              </IconAction>
              {open && (
                <MenuPanel className="absolute top-10 right-0">
                  <MenuItem label="View Profile" onClick={() => openModal({ type: 'profile', userId: rel.userId })} />
                  <MenuItem
                    danger
                    label="Remove Friend"
                    icon={<UserMinus size={16} />}
                    onClick={() => {
                      setOpen(false);
                      openModal({ type: 'confirm', title: `Remove '${user.displayName}'`, body: `Are you sure you want to remove ${user.displayName} from your friends?`, confirmLabel: 'Remove Friend', danger: true, onConfirm: remove });
                    }}
                  />
                  <MenuItem danger label="Block" icon={<Ban size={16} />} onClick={block} />
                </MenuPanel>
              )}
            </div>
          </>
        )}
        {rel.type === 'incoming' && (
          <>
            <IconAction label="Accept" onClick={() => api(`/relationships/${rel.userId}`, { method: 'PUT', body: { type: 'friend' } }).catch(handleError)}>
              <Check size={18} className="text-success" />
            </IconAction>
            <IconAction label="Ignore" danger onClick={remove}>
              <X size={18} />
            </IconAction>
          </>
        )}
        {rel.type === 'outgoing' && (
          <IconAction label="Cancel" danger onClick={remove}>
            <X size={18} />
          </IconAction>
        )}
        {rel.type === 'blocked' && (
          <IconAction label="Unblock" danger onClick={remove}>
            <UserMinus size={18} />
          </IconAction>
        )}
      </div>
    </div>
  );
}

function AddFriend() {
  const [username, setUsername] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    setBusy(true);
    try {
      const rel = await api<Relationship>('/relationships', { body: { username: username.trim().replace(/^@/, '') } });
      setResult({ ok: true, text: rel.type === 'friend' ? `You're now friends with ${rel.user.displayName}!` : `Success! Your friend request to ${rel.user.username} was sent.` });
      setUsername('');
    } catch (err) {
      setResult({ ok: false, text: err instanceof Error ? err.message : 'Failed' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="border-b border-line px-2 pb-6">
      <h2 className="text-base font-bold uppercase">Add Friend</h2>
      <p className="mt-1 text-sm text-muted">You can add friends with their Murmur username.</p>
      <form onSubmit={submit} className={cx('mt-4 flex items-center gap-2 rounded-lg border bg-rail p-1.5 pl-3 transition focus-within:border-brand', result ? (result.ok ? 'border-success' : 'border-danger') : 'border-line')}>
        <input
          autoFocus
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            setResult(null);
          }}
          placeholder="You can add friends with their username."
          className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-faint"
        />
        <Button type="submit" loading={busy} disabled={!username.trim()} className="h-8 text-xs">
          Send Friend Request
        </Button>
      </form>
      {result && <p className={cx('mt-2 text-sm', result.ok ? 'text-success' : 'text-danger')}>{result.text}</p>}
    </div>
  );
}

export function FriendsView() {
  const [tab, setTab] = useState<Tab>('online');
  const relationships = useStore((s) => s.relationships);
  const users = useStore((s) => s.users);
  const setMobileNav = useStore((s) => s.setMobileNav);
  const all = Object.values(relationships).sort((a, b) => a.user.displayName.localeCompare(b.user.displayName));
  const pendingCount = all.filter((r) => r.type === 'incoming').length;
  const shown = all.filter((r) => {
    if (tab === 'online') return r.type === 'friend' && (users[r.userId]?.presence ?? r.user.presence) !== 'offline';
    if (tab === 'all') return r.type === 'friend';
    if (tab === 'pending') return r.type === 'incoming' || r.type === 'outgoing';
    if (tab === 'blocked') return r.type === 'blocked';
    return false;
  });
  const labels: Record<Exclude<Tab, 'add'>, string> = { online: 'Online', all: 'All', pending: 'Pending', blocked: 'Blocked' };

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-chat">
      <header className="no-scrollbar flex h-12 shrink-0 items-center gap-3 overflow-x-auto border-b border-line px-3">
        <button onClick={() => setMobileNav('left')} className="rounded p-1 text-muted hover:text-text md:hidden" aria-label="Open navigation">
          <Menu size={22} />
        </button>
        <div className="flex items-center gap-2 font-semibold">
          <Users size={20} className="text-faint" /> Friends
        </div>
        <div className="mx-1 h-6 w-px bg-line" />
        {(Object.keys(labels) as Exclude<Tab, 'add'>[]).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cx('flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 text-[15px] font-medium transition', tab === t ? 'bg-active text-text' : 'text-muted hover:bg-hover hover:text-text')}>
            {labels[t]}
            {t === 'pending' && pendingCount > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-bold text-white">{pendingCount}</span>}
          </button>
        ))}
        <button onClick={() => setTab('add')} className={cx('shrink-0 rounded px-2 py-0.5 text-[15px] font-medium transition', tab === 'add' ? 'bg-transparent text-success' : 'bg-success text-[#04211c] hover:brightness-110')}>
          Add Friend
        </button>
      </header>
      <div className="flex min-h-0 flex-1">
      <div className="flex-1 overflow-y-auto px-4 pt-4 md:px-6">
        {tab === 'add' ? (
          <AddFriend />
        ) : (
          <>
            <h3 className="mb-2 px-2 text-xs font-bold uppercase tracking-wide text-faint">
              {labels[tab]} — {shown.length}
            </h3>
            {shown.map((r) => (
              <FriendRow key={r.userId} rel={r} />
            ))}
            {shown.length === 0 && (
              <EmptyState
                icon={<WaveIllustration />}
                title={tab === 'online' ? 'No one is around right now.' : tab === 'pending' ? 'There are no pending friend requests.' : tab === 'blocked' ? "You haven't blocked anyone." : 'No friends yet.'}
                body={tab === 'all' || tab === 'online' ? 'Add friends by username from the Add Friend tab.' : undefined}
              />
            )}
          </>
        )}
      </div>
      <ActiveNow />
      </div>
    </div>
  );
}

/** Right column on wide screens: online friends and where they're hanging out in voice. */
function ActiveNow() {
  const relationships = useStore((s) => s.relationships);
  const users = useStore((s) => s.users);
  const servers = useStore((s) => s.servers);
  const openModal = useStore((s) => s.openModal);
  const navigate = useNavigate();
  const friends = Object.values(relationships)
    .filter((r) => r.type === 'friend')
    .map((r) => users[r.userId] ?? r.user)
    .filter((u) => u.presence !== 'offline');

  const voiceOf = (userId: string) => {
    for (const server of Object.values(servers)) {
      for (const [channelId, states] of Object.entries(server.voiceStates)) {
        if (states.some((st) => st.userId === userId)) return { server, channel: server.channels.find((c) => c.id === channelId), states };
      }
    }
    return null;
  };

  return (
    <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-line p-4 xl:block">
      <h2 className="mb-4 text-lg font-extrabold">Active Now</h2>
      {friends.length === 0 ? (
        <div className="rounded-xl border border-line bg-elev/40 p-5 text-center">
          <div className="font-semibold">It's quiet for now…</div>
          <p className="mt-1 text-sm text-muted">When friends come online or hop into voice, they'll show up here.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {friends.map((u) => {
            const v = voiceOf(u.id);
            return (
              <div key={u.id} className="rounded-xl border border-line bg-elev/40 p-3 transition hover:bg-elev">
                <button onClick={() => openModal({ type: 'profile', userId: u.id })} className="flex w-full items-center gap-3 text-left">
                  <Avatar user={u} size={36} showStatus ring="var(--bg-elev)" />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{u.displayName}</div>
                    <div className="truncate text-xs text-muted">{v ? 'In a voice channel' : u.customStatus || STATUS_LABELS[u.presence]}</div>
                  </div>
                </button>
                {v && v.channel && (
                  <button
                    onClick={() => navigate(`/channels/${v.server.id}/${v.channel!.id}`)}
                    className="mt-3 flex w-full items-center gap-2 rounded-lg bg-chat/60 px-2.5 py-2 text-left text-sm hover:bg-chat"
                  >
                    <Volume2 size={16} className="shrink-0 text-success" />
                    <span className="min-w-0 flex-1 truncate">
                      {v.channel.name} <span className="text-faint">· {v.server.name}</span>
                    </span>
                    <span className="flex -space-x-1.5">
                      {v.states.slice(0, 3).map((st) => users[st.userId] && <Avatar key={st.userId} user={users[st.userId]} size={20} className="ring-2 ring-chat rounded-full" />)}
                    </span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
