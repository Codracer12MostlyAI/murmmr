import { Headphones, HeadphoneOff, Mic, MicOff, MonitorUp, MonitorX, PhoneOff, Settings, Signal } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { PresenceStatus } from '@shared/constants';
import { cx } from '../lib/utils';
import { toggleDeafen, toggleMute, voice } from '../lib/voice';
import { useStore } from '../store/store';
import { Avatar, MenuPanel, PremiumBadge, STATUS_COLORS, STATUS_LABELS, Tooltip, usePopover } from './ui';

const STATUSES: { value: 'online' | 'idle' | 'dnd' | 'invisible'; hint?: string }[] = [
  { value: 'online' },
  { value: 'idle' },
  { value: 'dnd', hint: 'You will not receive desktop notifications' },
  { value: 'invisible', hint: 'You will appear offline, but have full access' },
];

function VoiceBar() {
  const v = useStore((s) => s.voice);
  const server = useStore((s) => (v ? s.servers[v.serverId] : undefined));
  const navigate = useNavigate();
  const handleError = useStore((s) => s.handleError);
  if (!v || !server) return null;
  const channel = server.channels.find((c) => c.id === v.channelId);
  return (
    <div className="border-b border-line px-2 py-2">
      <div className="flex items-center gap-2">
        <button onClick={() => navigate(`/channels/${server.id}/${v.channelId}`)} className="min-w-0 flex-1 text-left">
          <div className={cx('flex items-center gap-1 truncate text-[13px] font-semibold whitespace-nowrap', v.connecting ? 'text-warning' : 'text-success')}>
            <Signal size={14} className="shrink-0" /> {v.connecting ? 'Connecting…' : 'Voice connected'}
          </div>
          <div className="truncate text-xs text-muted hover:underline">
            {channel?.name} / {server.name}
          </div>
        </button>
        <Tooltip label={v.streaming ? 'Stop Streaming' : 'Share Your Screen'}>
          <button
            onClick={() => (v.streaming ? voice.stopScreenShare() : voice.startScreenShare().catch(handleError))}
            className={cx('rounded-md p-1.5 transition-colors hover:bg-hover', v.streaming ? 'text-success' : 'text-muted hover:text-text')}
          >
            {v.streaming ? <MonitorX size={18} /> : <MonitorUp size={18} />}
          </button>
        </Tooltip>
        <Tooltip label="Disconnect">
          <button onClick={() => voice.leave()} className="rounded-md p-1.5 text-muted transition-colors hover:bg-hover hover:text-danger">
            <PhoneOff size={18} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}

export function UserPanel() {
  const me = useStore((s) => s.me!);
  const live = useStore((s) => s.users[s.me!.id]);
  const muted = useStore((s) => s.selfMuted);
  const deafened = useStore((s) => s.selfDeafened);
  const { openModal, updateProfile, handleError } = useStore.getState();
  const { open, setOpen, ref } = usePopover();
  const presence: PresenceStatus = me.status === 'invisible' ? 'offline' : (live?.presence ?? 'online') === 'offline' ? 'online' : (live?.presence ?? 'online');

  return (
    <div className="m-2 mt-1 shrink-0 overflow-hidden rounded-xl border border-line bg-elev/70 shadow-sm">
      <VoiceBar />
      <div className="flex items-center gap-1 px-2 py-1.5">
        <div ref={ref} className="relative min-w-0 flex-1">
          <button onClick={() => setOpen(!open)} className="flex w-full min-w-0 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-hover">
            <Avatar user={{ ...me, presence }} size={32} showStatus ring="var(--bg-elev)" />
            <div className="min-w-0">
              <div className="flex items-center gap-1 truncate text-sm font-semibold leading-tight">
                {me.displayName}
                {me.premiumTier !== 'none' && <PremiumBadge size={12} since={me.premiumSince} />}
              </div>
              <div className="truncate text-xs leading-tight text-muted">{me.customStatus || STATUS_LABELS[me.status]}</div>
            </div>
          </button>
          {open && (
            <MenuPanel className="absolute bottom-12 left-0 w-64">
              <div className="px-2 py-1.5 text-xs font-bold uppercase text-faint">Set status</div>
              {STATUSES.map((s) => (
                <button
                  key={s.value}
                  onClick={async () => {
                    setOpen(false);
                    await updateProfile({ status: s.value }).catch(handleError);
                  }}
                  className="flex w-full items-start gap-2.5 rounded px-2 py-1.5 text-left hover:bg-hover"
                >
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.value === 'invisible' ? STATUS_COLORS.offline : STATUS_COLORS[s.value] }} />
                  <span>
                    <span className="block text-sm font-medium">{STATUS_LABELS[s.value]}</span>
                    {s.hint && <span className="block text-xs text-faint">{s.hint}</span>}
                  </span>
                </button>
              ))}
              <div className="my-1 h-px bg-line" />
              <button
                onClick={() => {
                  setOpen(false);
                  openModal({ type: 'userSettings', tab: 'profile' });
                }}
                className="w-full rounded px-2 py-1.5 text-left text-sm hover:bg-hover"
              >
                {me.customStatus ? 'Edit custom status' : 'Set a custom status'}
              </button>
            </MenuPanel>
          )}
        </div>
        <Tooltip label={muted ? 'Unmute' : 'Mute'}>
          <button onClick={toggleMute} className={cx('rounded-md p-1.5 hover:bg-hover', muted ? 'text-danger' : 'text-muted hover:text-text')} aria-label="Toggle mute">
            {muted ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
        </Tooltip>
        <Tooltip label={deafened ? 'Undeafen' : 'Deafen'}>
          <button onClick={toggleDeafen} className={cx('rounded-md p-1.5 hover:bg-hover', deafened ? 'text-danger' : 'text-muted hover:text-text')} aria-label="Toggle deafen">
            {deafened ? <HeadphoneOff size={18} /> : <Headphones size={18} />}
          </button>
        </Tooltip>
        <Tooltip label="User Settings">
          <button onClick={() => openModal({ type: 'userSettings' })} className="rounded-md p-1.5 text-muted hover:bg-hover hover:text-text" aria-label="User settings">
            <Settings size={18} />
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
