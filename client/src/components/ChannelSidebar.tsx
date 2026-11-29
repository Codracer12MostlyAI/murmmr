import { Permissions } from '@shared/constants';
import { ChevronDown, ChevronRight, FolderPlus, Hash, LogOut, MicOff, PenLine, Plus, Rocket, Settings, UserPlus, Volume2, X, HeadphoneOff, MonitorUp } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import type { Channel, Server } from '../lib/types';
import { can, cx, readLocal, writeLocal } from '../lib/utils';
import { voice } from '../lib/voice';
import { isChannelUnread, useStore } from '../store/store';
import { Avatar, MenuItem, MenuPanel, usePopover } from './ui';

type DragItem = { kind: 'channel' | 'category'; id: string } | null;

function BoostProgress({ server }: { server: Server }) {
  const { boostCount, level, nextLevelAt } = server.perks;
  const pct = nextLevelAt ? Math.min(100, (boostCount / nextLevelAt) * 100) : 100;
  return (
    <div className="px-2 py-1.5">
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="flex items-center gap-1 font-semibold text-[#ff6fb1]">
          <Rocket size={12} /> {level > 0 ? `Level ${level}` : 'No level yet'}
        </span>
        <span className="text-faint">{nextLevelAt ? `${boostCount}/${nextLevelAt} boosts` : `${boostCount} boosts · max`}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-active">
        <div className="chorus-gradient h-full rounded-full transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ServerHeader({ server }: { server: Server }) {
  const { open, setOpen, ref } = usePopover();
  const me = useStore((s) => s.me!);
  const { openModal, toast } = useStore.getState();
  const navigate = useNavigate();
  const isOwner = server.ownerId === me.id;
  const manageServer = can(server, Permissions.MANAGE_SERVER) || can(server, Permissions.MANAGE_ROLES) || can(server, Permissions.MANAGE_EMOJIS) || can(server, Permissions.BAN_MEMBERS);
  const act = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <div ref={ref} className="relative shrink-0">
      {server.bannerUrl && <img src={server.bannerUrl} alt="" className="h-24 w-full object-cover" />}
      <button
        onClick={() => setOpen(!open)}
        className={cx(
          'flex h-12 w-full items-center justify-between border-b border-line px-4 text-left font-semibold transition-colors hover:bg-hover',
          server.bannerUrl && 'absolute top-0 border-none bg-gradient-to-b from-black/60 to-transparent text-white hover:bg-transparent',
        )}
      >
        <span className="truncate">{server.name}</span>
        {open ? <X size={18} /> : <ChevronDown size={18} />}
      </button>
      {open && (
        <MenuPanel className="absolute top-12 right-2 left-2">
          <button onClick={act(() => openModal({ type: 'boost', serverId: server.id }))} className="w-full rounded hover:bg-hover">
            <BoostProgress server={server} />
          </button>
          <div className="my-1 h-px bg-line" />
          {can(server, Permissions.CREATE_INVITE) && <MenuItem label="Invite People" icon={<UserPlus size={16} />} onClick={act(() => openModal({ type: 'invite', serverId: server.id }))} className="!text-brand hover:!text-brand-contrast" />}
          {manageServer && <MenuItem label="Server Settings" icon={<Settings size={16} />} onClick={act(() => openModal({ type: 'serverSettings', serverId: server.id }))} />}
          {can(server, Permissions.MANAGE_CHANNELS) && (
            <>
              <MenuItem label="Create Channel" icon={<Plus size={16} />} onClick={act(() => openModal({ type: 'createChannel', serverId: server.id }))} />
              <MenuItem label="Create Category" icon={<FolderPlus size={16} />} onClick={act(() => openModal({ type: 'createCategory', serverId: server.id }))} />
            </>
          )}
          <MenuItem label="Edit Server Profile" icon={<PenLine size={16} />} onClick={act(() => openModal({ type: 'nickname', serverId: server.id }))} />
          {!isOwner && (
            <>
              <div className="my-1 h-px bg-line" />
              <MenuItem
                danger
                label="Leave Server"
                icon={<LogOut size={16} />}
                onClick={act(() =>
                  openModal({
                    type: 'confirm',
                    title: `Leave '${server.name}'`,
                    body: `Are you sure you want to leave ${server.name}? You won't be able to rejoin unless you are re-invited.`,
                    confirmLabel: 'Leave Server',
                    danger: true,
                    onConfirm: async () => {
                      await api(`/servers/${server.id}/members/@me`, { method: 'DELETE' });
                      navigate('/channels/@me');
                      toast(`You left ${server.name}`);
                    },
                  }),
                )}
              />
            </>
          )}
        </MenuPanel>
      )}
    </div>
  );
}

function VoiceMembers({ server, channelId }: { server: Server; channelId: string }) {
  const states = server.voiceStates[channelId] ?? [];
  const users = useStore((s) => s.users);
  const members = useStore((s) => s.members[server.id]);
  const meId = useStore((s) => s.me!.id);
  const localSpeaking = useStore((s) => s.localSpeaking);
  if (!states.length) return null;
  return (
    <div className="mb-1 ml-8 space-y-0.5">
      {states.map((st) => {
        const u = users[st.userId];
        if (!u) return null;
        const speaking = st.userId === meId ? localSpeaking : st.speaking;
        return (
          <div key={st.userId} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm text-muted hover:bg-hover">
            <Avatar user={u} size={22} speaking={speaking && !st.muted} />
            <span className="flex-1 truncate">{members?.[st.userId]?.nickname || u.displayName}</span>
            {st.streaming && <span className="rounded bg-danger px-1 text-[10px] font-bold text-white">LIVE</span>}
            {st.deafened ? <HeadphoneOff size={14} className="text-danger" /> : st.muted ? <MicOff size={14} className="text-danger" /> : null}
          </div>
        );
      })}
    </div>
  );
}

function ChannelItem({ server, channel, active, onDragStart, onDrop, canManage }: { server: Server; channel: Channel; active: boolean; onDragStart: () => void; onDrop: () => void; canManage: boolean }) {
  const navigate = useNavigate();
  const state = useStore();
  const unread = channel.type === 'text' && isChannelUnread(state, channel, server.myJoinedAt);
  const mentions = state.readStates[channel.id]?.mentionCount ?? 0;
  const inThisVoice = state.voice?.channelId === channel.id;
  const [over, setOver] = useState(false);

  const click = async () => {
    if (channel.type === 'voice') {
      navigate(`/channels/${server.id}/${channel.id}`);
      if (!inThisVoice) {
        try {
          await voice.join(server.id, channel.id);
        } catch (err) {
          state.handleError(err);
        }
      }
    } else {
      navigate(`/channels/${server.id}/${channel.id}`);
    }
    state.setMobileNav(null);
  };

  return (
    <div>
      <div
        draggable={canManage}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          onDragStart();
        }}
        onDragOver={(e) => {
          if (!canManage) return;
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          onDrop();
        }}
        className={cx('group relative mx-2 my-px', over && 'before:absolute before:-top-px before:right-0 before:left-0 before:h-0.5 before:rounded before:bg-brand')}
      >
        {unread && !active && <span className="absolute top-1/2 -left-2 h-2 w-1 -translate-y-1/2 rounded-r-full bg-text" />}
        <button
          onClick={click}
          className={cx(
            'flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[15px] transition-colors',
            active ? 'bg-brand-soft text-text [&>svg:first-child]:text-brand [&>svg:first-child]:opacity-100' : unread ? 'font-semibold text-text hover:bg-hover' : 'text-faint hover:bg-hover hover:text-muted',
          )}
        >
          {channel.type === 'voice' ? <Volume2 size={18} className="shrink-0 opacity-70" /> : <Hash size={18} className="shrink-0 opacity-70" />}
          <span className="flex-1 truncate">{channel.name}</span>
          {mentions > 0 && !active && <span className="rounded-full bg-accent px-1.5 text-[11px] font-bold text-white">{mentions}</span>}
          <span className="hidden items-center gap-1 group-hover:flex">
            {can(server, Permissions.CREATE_INVITE) && (
              <span
                role="button"
                title="Create Invite"
                onClick={(e) => {
                  e.stopPropagation();
                  state.openModal({ type: 'invite', serverId: server.id });
                }}
                className="text-muted hover:text-text"
              >
                <UserPlus size={15} />
              </span>
            )}
            {canManage && (
              <span
                role="button"
                title="Edit Channel"
                onClick={(e) => {
                  e.stopPropagation();
                  state.openModal({ type: 'editChannel', serverId: server.id, channelId: channel.id });
                }}
                className="text-muted hover:text-text"
              >
                <Settings size={15} />
              </span>
            )}
          </span>
          {inThisVoice && state.voice?.streaming && <MonitorUp size={14} className="text-success" />}
        </button>
      </div>
      {channel.type === 'voice' && <VoiceMembers server={server} channelId={channel.id} />}
    </div>
  );
}

export function ChannelSidebar({ server }: { server: Server }) {
  const { channelId } = useParams();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => readLocal(`murmur.collapsed.${server.id}`, {}));
  const [drag, setDrag] = useState<DragItem>(null);
  const { openModal, upsertServer, handleError } = useStore.getState();
  const canManage = can(server, Permissions.MANAGE_CHANNELS);

  const toggle = (id: string) => {
    const next = { ...collapsed, [id]: !collapsed[id] };
    setCollapsed(next);
    writeLocal(`murmur.collapsed.${server.id}`, next);
  };

  const categories = [...server.categories].sort((a, b) => a.position - b.position);
  const channelsIn = (catId: string | null) => server.channels.filter((c) => c.categoryId === catId).sort((a, b) => a.position - b.position || (a.type === 'voice' ? 1 : -1));

  /** Apply a new ordering locally and persist it. */
  const commit = async (cats: string[], layout: Record<string, string[]>) => {
    const channels = Object.entries(layout).flatMap(([cat, ids]) => ids.map((id, position) => ({ id, categoryId: cat === 'none' ? null : cat, position })));
    const next: Server = {
      ...server,
      categories: server.categories.map((c) => ({ ...c, position: cats.indexOf(c.id) })),
      channels: server.channels.map((c) => {
        const n = channels.find((x) => x.id === c.id)!;
        return { ...c, categoryId: n.categoryId, position: n.position };
      }),
    };
    upsertServer(next);
    try {
      await api(`/servers/${server.id}/layout`, { method: 'PUT', body: { categories: cats.map((id, position) => ({ id, position })), channels } });
    } catch (err) {
      upsertServer(server);
      handleError(err);
    }
  };

  const currentLayout = () => {
    const layout: Record<string, string[]> = { none: channelsIn(null).map((c) => c.id) };
    for (const c of categories) layout[c.id] = channelsIn(c.id).map((ch) => ch.id);
    return layout;
  };

  const dropOnChannel = (target: Channel) => {
    if (!drag) return;
    if (drag.kind === 'channel' && drag.id !== target.id) {
      const layout = currentLayout();
      for (const k of Object.keys(layout)) layout[k] = layout[k].filter((id) => id !== drag.id);
      const key = target.categoryId ?? 'none';
      const idx = layout[key].indexOf(target.id);
      layout[key].splice(idx, 0, drag.id);
      void commit(categories.map((c) => c.id), layout);
    }
    setDrag(null);
  };

  const dropOnCategory = (catId: string) => {
    if (!drag) return;
    if (drag.kind === 'channel') {
      const layout = currentLayout();
      for (const k of Object.keys(layout)) layout[k] = layout[k].filter((id) => id !== drag.id);
      layout[catId].push(drag.id);
      void commit(categories.map((c) => c.id), layout);
    } else if (drag.id !== catId) {
      const order = categories.map((c) => c.id).filter((id) => id !== drag.id);
      order.splice(order.indexOf(catId), 0, drag.id);
      void commit(order, currentLayout());
    }
    setDrag(null);
  };

  const renderChannels = (list: Channel[], catId: string | null) =>
    list
      .filter((c) => !catId || !collapsed[catId] || c.id === channelId || (useStore.getState().voice?.channelId === c.id))
      .map((c) => <ChannelItem key={c.id} server={server} channel={c} active={c.id === channelId} canManage={canManage} onDragStart={() => setDrag({ kind: 'channel', id: c.id })} onDrop={() => dropOnChannel(c)} />);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ServerHeader server={server} />
      <div className="flex-1 overflow-y-auto pt-3 pb-2">
        {renderChannels(channelsIn(null), null)}
        {categories.map((cat) => (
          <div key={cat.id} className="mt-4 first:mt-0">
            <div
              draggable={canManage}
              onDragStart={() => setDrag({ kind: 'category', id: cat.id })}
              onDragOver={(e) => canManage && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                dropOnCategory(cat.id);
              }}
              className="group flex items-center justify-between px-2 pr-3"
            >
              <button onClick={() => toggle(cat.id)} className="flex flex-1 items-center gap-0.5 text-xs font-bold uppercase tracking-wide text-faint hover:text-muted">
                {collapsed[cat.id] ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                <span className="truncate">{cat.name}</span>
              </button>
              {canManage && (
                <button title="Create Channel" onClick={() => openModal({ type: 'createChannel', serverId: server.id, categoryId: cat.id })} className="text-faint opacity-0 transition hover:text-text group-hover:opacity-100">
                  <Plus size={16} />
                </button>
              )}
            </div>
            <div className="mt-1">{renderChannels(channelsIn(cat.id), cat.id)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
