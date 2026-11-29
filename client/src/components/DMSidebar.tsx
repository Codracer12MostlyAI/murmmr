import { Gem, Plus, Users, X } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { cx, initials } from '../lib/utils';
import { dmName, isChannelUnread, useStore } from '../store/store';
import { Avatar } from './ui';

export function DMSidebar() {
  const navigate = useNavigate();
  const { channelId } = useParams();
  const state = useStore();
  const me = state.me!;
  const pending = Object.values(state.relationships).filter((r) => r.type === 'incoming').length;
  const dms = Object.values(state.dms).sort((a, b) => (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? ''));

  const go = (path: string) => {
    navigate(path);
    state.setMobileNav(null);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b border-line px-2.5">
        <button onClick={() => state.openModal({ type: 'quickSwitcher' })} className="h-8 w-full rounded-lg border border-line bg-elev/60 px-2.5 text-left text-sm text-faint transition hover:border-faint/40 hover:text-muted">
          Find or start a conversation
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <button
          onClick={() => go('/channels/@me')}
          className={cx('flex w-full items-center gap-3 rounded-md px-3 py-2.5 font-medium transition-colors', !channelId ? 'bg-brand-soft text-text' : 'text-muted hover:bg-hover hover:text-text')}
        >
          <Users size={20} />
          <span className="flex-1 text-left">Friends</span>
          {pending > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-bold text-white">{pending}</span>}
        </button>
        <button
          onClick={() => state.openModal({ type: 'userSettings', tab: 'chorus' })}
          className="mt-0.5 flex w-full items-center gap-3 rounded-md px-3 py-2.5 font-medium text-muted transition-colors hover:bg-hover hover:text-text"
        >
          <Gem size={20} className="text-[#9a80ff]" />
          <span className="chorus-text flex-1 text-left font-semibold">Chorus</span>
        </button>

        <div className="mt-4 mb-1 flex items-center justify-between px-2 text-xs font-bold uppercase tracking-wide text-faint">
          <span>Direct Messages</span>
          <button title="Create DM" onClick={() => state.openModal({ type: 'newDM' })} className="hover:text-text">
            <Plus size={16} />
          </button>
        </div>

        {dms.map((dm) => {
          const other = dm.recipients.find((r) => r.id !== me.id);
          const live = other ? state.users[other.id] ?? other : null;
          const unread = isChannelUnread(state, dm) && channelId !== dm.id;
          const name = dmName(dm, me.id);
          return (
            <div key={dm.id} className="group relative">
              <button
                onClick={() => go(`/channels/@me/${dm.id}`)}
                className={cx(
                  'flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition-colors',
                  channelId === dm.id ? 'bg-brand-soft text-text' : unread ? 'text-text hover:bg-hover' : 'text-muted hover:bg-hover hover:text-text',
                )}
              >
                {dm.type === 'dm' && live ? (
                  <Avatar user={live} size={32} showStatus ring="var(--bg-frame)" />
                ) : (
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#7c5cff] text-xs font-bold text-white">{initials(name)}</div>
                )}
                <div className="min-w-0 flex-1">
                  <div className={cx('truncate text-[15px]', unread && 'font-semibold')}>{name}</div>
                  <div className="truncate text-xs text-faint">{dm.type === 'group_dm' ? `${dm.recipients.length} Members` : live?.customStatus}</div>
                </div>
                {(state.readStates[dm.id]?.mentionCount ?? 0) > 0 && channelId !== dm.id && (
                  <span className="rounded-full bg-accent px-1.5 text-[11px] font-bold text-white">{state.readStates[dm.id].mentionCount}</span>
                )}
              </button>
              <button
                title={dm.type === 'dm' ? 'Close DM' : 'Leave Group'}
                onClick={async () => {
                  await api(`/dms/${dm.id}`, { method: 'DELETE' }).catch(state.handleError);
                }}
                className="absolute top-1/2 right-2 hidden -translate-y-1/2 text-faint hover:text-text group-hover:block"
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
        {dms.length === 0 && <p className="px-2 py-4 text-center text-sm text-faint">No conversations yet. Say hi to a friend!</p>}
      </div>
    </div>
  );
}
