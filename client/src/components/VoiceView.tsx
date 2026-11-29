import { Headphones, HeadphoneOff, Maximize2, Menu, Mic, MicOff, MonitorUp, MonitorX, PhoneOff, Volume2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Server } from '../lib/types';
import { cx } from '../lib/utils';
import { toggleDeafen, toggleMute, voice } from '../lib/voice';
import { useStore } from '../store/store';
import { Avatar, Button } from './ui';

function Video({ stream, muted, label, onFocus }: { stream: MediaStream; muted?: boolean; label: string; onFocus?: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="group relative overflow-hidden rounded-xl bg-black">
      <video ref={ref} autoPlay playsInline muted={muted} className="h-full w-full object-contain" />
      <div className="absolute bottom-2 left-2 flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-0.5 text-xs font-semibold text-white">
        <span className="rounded bg-danger px-1 text-[10px]">LIVE</span> {label}
      </div>
      {onFocus && (
        <button onClick={onFocus} className="absolute top-2 right-2 hidden rounded-md bg-black/60 p-1.5 text-white group-hover:block" aria-label="Fullscreen">
          <Maximize2 size={16} />
        </button>
      )}
    </div>
  );
}

export function VoiceView({ server, channelId }: { server: Server; channelId: string }) {
  const channel = server.channels.find((c) => c.id === channelId);
  const states = server.voiceStates[channelId] ?? [];
  const users = useStore((s) => s.users);
  const members = useStore((s) => s.members[server.id]);
  const session = useStore((s) => s.voice);
  const meId = useStore((s) => s.me!.id);
  const muted = useStore((s) => s.selfMuted);
  const deafened = useStore((s) => s.selfDeafened);
  const localSpeaking = useStore((s) => s.localSpeaking);
  const remoteStreams = useStore((s) => s.remoteStreams);
  const localScreen = useStore((s) => s.localScreen);
  const { handleError, setMobileNav } = useStore.getState();
  const [joining, setJoining] = useState(false);
  const connected = session?.channelId === channelId;

  const join = async () => {
    setJoining(true);
    try {
      await voice.join(server.id, channelId);
    } catch (err) {
      handleError(err);
    } finally {
      setJoining(false);
    }
  };

  const streams: { id: string; stream: MediaStream; label: string; local?: boolean }[] = [];
  if (connected && localScreen) streams.push({ id: 'local', stream: localScreen, label: 'Your screen', local: true });
  if (connected) for (const [uid, stream] of Object.entries(remoteStreams)) streams.push({ id: uid, stream, label: members?.[uid]?.nickname || users[uid]?.displayName || 'Someone' });

  const fullscreen = (el: HTMLElement | null) => el?.requestFullscreen?.();

  return (
    <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-[#070a0e] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(700px_380px_at_20%_-10%,rgba(29,201,171,0.16),transparent_70%),radial-gradient(600px_360px_at_110%_110%,rgba(124,92,255,0.16),transparent_70%)]" />
      <header className="relative flex h-12 shrink-0 items-center gap-2 border-b border-white/5 px-3">
        <button onClick={() => setMobileNav('left')} className="rounded p-1 text-white/70 hover:text-white md:hidden" aria-label="Open navigation">
          <Menu size={22} />
        </button>
        <Volume2 size={20} className="text-white/60" />
        <h1 className="font-semibold">{channel?.name}</h1>
        <span className="ml-2 text-xs text-white/50">
          {server.perks.voiceBitrateKbps} kbps{server.perks.level > 0 ? ` · Amplify level ${server.perks.level}` : ''}
        </span>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {streams.length > 0 && (
          <div className={cx('grid gap-3', streams.length > 1 ? 'md:grid-cols-2' : '')}>
            {streams.map((s) => (
              <div key={s.id} id={`stream-${s.id}`} className="aspect-video">
                <Video stream={s.stream} muted={s.local} label={s.label} onFocus={() => fullscreen(document.getElementById(`stream-${s.id}`))} />
              </div>
            ))}
          </div>
        )}

        {states.length === 0 && !connected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <div className="flex h-24 w-24 items-center justify-center rounded-3xl border border-white/10 bg-white/[0.06] shadow-2xl">
              <Volume2 size={44} className="text-[#2ee6c4]" />
            </div>
            <div>
              <h2 className="text-2xl font-bold">{channel?.name}</h2>
              <p className="mt-1 text-white/60">No one is here yet. Jump in and others will see you.</p>
            </div>
            <Button onClick={join} loading={joining} className="bg-success text-[#04211c] hover:brightness-110">
              Join Voice
            </Button>
          </div>
        ) : (
          <div className="grid flex-1 content-center justify-center gap-3 [grid-template-columns:repeat(auto-fit,minmax(200px,340px))]">
            {states.map((st) => {
              const u = users[st.userId];
              if (!u) return null;
              const speaking = (st.userId === meId ? localSpeaking : st.speaking) && !st.muted;
              return (
                <div key={st.userId} className={cx('relative flex aspect-video flex-col items-center justify-center gap-3 rounded-2xl border bg-white/[0.04] backdrop-blur transition-all duration-200', speaking ? 'border-success/70 shadow-[0_0_30px_-6px_rgba(62,207,142,0.6)]' : 'border-white/10')}>
                  <div className={cx('rounded-full', speaking && 'speak-pulse')}>
                    <Avatar user={u} size={76} speaking={speaking} />
                  </div>
                  <div className="flex items-center gap-1.5 rounded-md bg-black/40 px-2 py-0.5 text-sm font-semibold">
                    {members?.[st.userId]?.nickname || u.displayName}
                    {st.deafened ? <HeadphoneOff size={14} className="text-danger" /> : st.muted ? <MicOff size={14} className="text-danger" /> : null}
                  </div>
                  {st.streaming && <span className="absolute top-2 right-2 rounded bg-danger px-1.5 text-[10px] font-bold">LIVE</span>}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="relative flex shrink-0 justify-center pb-6">
        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.06] px-3 py-2 shadow-2xl backdrop-blur empty:hidden">
        {connected ? (
          <>
            <button onClick={toggleMute} className={cx('flex h-12 w-12 items-center justify-center rounded-full transition', muted ? 'bg-white text-danger' : 'bg-white/10 hover:bg-white/20')} aria-label="Toggle mute">
              {muted ? <MicOff size={22} /> : <Mic size={22} />}
            </button>
            <button onClick={toggleDeafen} className={cx('flex h-12 w-12 items-center justify-center rounded-full transition', deafened ? 'bg-white text-danger' : 'bg-white/10 hover:bg-white/20')} aria-label="Toggle deafen">
              {deafened ? <HeadphoneOff size={22} /> : <Headphones size={22} />}
            </button>
            <button
              onClick={() => (session?.streaming ? voice.stopScreenShare() : voice.startScreenShare().catch(handleError))}
              className={cx('flex h-12 w-12 items-center justify-center rounded-full transition', session?.streaming ? 'bg-success text-[#04211c]' : 'bg-white/10 hover:bg-white/20')}
              aria-label="Share screen"
              title={session?.streaming ? 'Stop sharing' : 'Share your screen'}
            >
              {session?.streaming ? <MonitorX size={22} /> : <MonitorUp size={22} />}
            </button>
            <button onClick={() => voice.leave()} className="flex h-12 w-16 items-center justify-center rounded-full bg-danger transition hover:brightness-110" aria-label="Disconnect">
              <PhoneOff size={22} />
            </button>
          </>
        ) : (
          states.length > 0 && (
            <Button onClick={join} loading={joining} className="bg-success text-[#04211c] hover:brightness-110">
              Join Voice
            </Button>
          )
        )}
        </div>
      </div>
    </div>
  );
}
