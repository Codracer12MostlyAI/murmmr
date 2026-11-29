import { Compass, Plus } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import type { Server } from '../lib/types';
import { cx, initials } from '../lib/utils';
import { dmName, serverUnread, useStore } from '../store/store';
import { Avatar, LogoMark, Tooltip } from './ui';

function Badge({ count }: { count: number }) {
  return (
    <span className="absolute -right-1 -bottom-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-white ring-4 ring-frame">
      {count > 99 ? '99+' : count}
    </span>
  );
}

function RailItem({ active, unread, label, onClick, children, mentions = 0 }: { active: boolean; unread?: boolean; label: string; onClick: () => void; children: React.ReactNode; mentions?: number }) {
  return (
    <div className="group relative flex w-full justify-center">
      <span
        className={cx(
          'rail-pill absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-text',
          active ? 'h-10' : unread ? 'h-2 group-hover:h-5' : 'h-0 group-hover:h-5',
        )}
      />
      <Tooltip label={label} side="right">
        <button
          onClick={onClick}
          aria-label={label}
          className={cx(
            'relative flex h-12 w-12 items-center justify-center overflow-visible transition-all duration-200',
            active ? 'rounded-2xl' : 'rounded-3xl hover:rounded-2xl',
          )}
        >
          {children}
          {mentions > 0 && <Badge count={mentions} />}
        </button>
      </Tooltip>
    </div>
  );
}

function ServerIcon({ server, active }: { server: Server; active: boolean }) {
  return (
    <div
      className={cx(
        'flex h-12 w-12 items-center justify-center overflow-hidden text-sm font-semibold transition-all duration-200',
        active ? 'rounded-2xl bg-brand text-brand-contrast' : 'rounded-3xl bg-elev text-text group-hover:rounded-2xl group-hover:bg-brand group-hover:text-brand-contrast',
      )}
    >
      {server.iconUrl ? <img src={server.iconUrl} alt="" className="h-full w-full object-cover" /> : initials(server.name)}
    </div>
  );
}

export function ServerRail() {
  const navigate = useNavigate();
  const { serverId } = useParams();
  const servers = useStore(useShallow((s) => s.serverOrder.map((id) => s.servers[id]).filter(Boolean)));
  const state = useStore();
  const me = state.me!;
  const openModal = state.openModal;
  const setMobileNav = state.setMobileNav;

  // DMs with unread messages show up under the home button.
  const unreadDms = Object.values(state.dms)
    .filter((d) => (state.readStates[d.id]?.mentionCount ?? 0) > 0)
    .sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''))
    .slice(0, 5);
  const pending = Object.values(state.relationships).filter((r) => r.type === 'incoming').length;
  const home = !serverId || serverId === '@me';

  const go = (path: string) => {
    navigate(path);
  };

  return (
    <nav className="no-scrollbar flex h-full w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto py-3" aria-label="Servers">
      <RailItem active={home} label="Direct Messages" onClick={() => go('/channels/@me')} mentions={pending}>
        <div className={cx('flex h-12 w-12 items-center justify-center transition-all duration-200', home ? 'rounded-2xl bg-brand-soft' : 'rounded-3xl bg-elev group-hover:rounded-2xl group-hover:bg-brand-soft')}>
          <LogoMark size={30} />
        </div>
      </RailItem>

      {unreadDms.map((dm) => {
        const other = dm.recipients.find((r) => r.id !== me.id) ?? dm.recipients[0];
        return (
          <RailItem key={dm.id} active={false} unread label={dmName(dm, me.id)} onClick={() => go(`/channels/@me/${dm.id}`)} mentions={state.readStates[dm.id]?.mentionCount}>
            {dm.type === 'dm' && other ? (
              <Avatar user={other} size={48} />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#7c5cff] text-sm font-bold text-white">{initials(dmName(dm, me.id))}</div>
            )}
          </RailItem>
        );
      })}

      <div className="mx-auto h-0.5 w-8 shrink-0 rounded bg-line" />

      {servers.map((server) => {
        const { unread, mentions } = serverUnread(state, server);
        return (
          <RailItem key={server.id} active={serverId === server.id} unread={unread} mentions={mentions} label={server.name} onClick={() => go(`/channels/${server.id}`)}>
            <ServerIcon server={server} active={serverId === server.id} />
          </RailItem>
        );
      })}

      <RailItem
        active={false}
        label="Add a Server"
        onClick={() => {
          setMobileNav(null);
          openModal({ type: 'createServer' });
        }}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-3xl bg-elev text-success transition-all duration-200 group-hover:rounded-2xl group-hover:bg-success group-hover:text-white">
          <Plus size={24} />
        </div>
      </RailItem>
      <RailItem active={false} label="Join with an invite" onClick={() => openModal({ type: 'createServer' })}>
        <div className="flex h-12 w-12 items-center justify-center rounded-3xl bg-elev text-success transition-all duration-200 group-hover:rounded-2xl group-hover:bg-success group-hover:text-white">
          <Compass size={22} />
        </div>
      </RailItem>
    </nav>
  );
}
