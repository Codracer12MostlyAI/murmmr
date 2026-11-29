import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ChannelSidebar } from '../components/ChannelSidebar';
import { ChatView } from '../components/ChatView';
import { DMSidebar } from '../components/DMSidebar';
import { FriendsView } from '../components/FriendsView';
import { MemberList } from '../components/MemberList';
import { ServerRail } from '../components/ServerRail';
import { UserPanel } from '../components/UserPanel';
import { VoiceView } from '../components/VoiceView';
import { EmptyState } from '../components/ui';
import { api } from '../lib/api';
import type { SelfUser } from '../lib/types';
import { cx, readLocal, writeLocal } from '../lib/utils';
import { toggleDeafen, toggleMute } from '../lib/voice';
import { totalMentions, useStore } from '../store/store';

function useGlobalKeybinds(serverId?: string, channelId?: string) {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const s = useStore.getState();
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.openModal({ type: 'quickSwitcher' });
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMute();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        toggleDeafen();
      } else if (mod && e.key === '/') {
        e.preventDefault();
        s.openModal({ type: 'keybinds' });
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && serverId && serverId !== '@me') {
        e.preventDefault();
        const server = s.servers[serverId];
        if (!server) return;
        const cats = [...server.categories].sort((a, b) => a.position - b.position).map((c) => c.id);
        const ordered = [null, ...cats].flatMap((cat) => server.channels.filter((c) => c.categoryId === cat).sort((a, b) => a.position - b.position));
        const i = ordered.findIndex((c) => c.id === channelId);
        const next = ordered[(i + (e.key === 'ArrowDown' ? 1 : -1) + ordered.length) % ordered.length];
        if (next && next.type === 'text') navigate(`/channels/${serverId}/${next.id}`);
      } else if (e.key === 'Escape' && channelId && s.modals.length === 0 && !s.upsell) {
        s.ackChannel(channelId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [serverId, channelId]);
}

export function AppLayout() {
  const { serverId = '@me', channelId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const server = useStore((s) => (serverId !== '@me' ? s.servers[serverId] : undefined));
  const dm = useStore((s) => (serverId === '@me' && channelId ? s.dms[channelId] : undefined));
  const mobileNav = useStore((s) => s.mobileNav);
  const mentions = useStore(totalMentions);
  const { setMobileNav, loadMembers, toast, patchMe } = useStore.getState();
  useGlobalKeybinds(serverId, channelId);

  // Document title with unread mention count.
  useEffect(() => {
    document.title = `${mentions ? `(${mentions}) ` : ''}Murmur`;
  }, [mentions]);

  useEffect(() => {
    if (server) void loadMembers(server.id);
  }, [server?.id]);

  // Remember the last channel per server.
  useEffect(() => {
    if (server && channelId) writeLocal(`murmur.lastChannel.${server.id}`, channelId);
  }, [server?.id, channelId]);

  // Return from Stripe Checkout / Customer Portal.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const billing = params.get('billing');
    if (!billing) return;
    if (billing === 'success') toast('Payment received — your perks will activate in a moment ✨', 'success');
    if (billing === 'gift') toast('Gift purchased! Send it from Settings → Gifts & Boosts', 'success');
    if (billing === 'cancel') toast('Checkout cancelled');
    const refresh = () => api<SelfUser>('/users/me').then(patchMe, () => {});
    void refresh();
    setTimeout(refresh, 3000);
    navigate(location.pathname, { replace: true });
  }, [location.search]);

  useEffect(() => setMobileNav(null), [serverId, channelId]);

  if (serverId !== '@me' && !server) {
    return <Navigate to="/channels/@me" replace />;
  }

  if (server && !channelId) {
    const last = readLocal<string | null>(`murmur.lastChannel.${server.id}`, null);
    const target = server.channels.find((c) => c.id === last) ?? [...server.channels].filter((c) => c.type === 'text').sort((a, b) => a.position - b.position)[0];
    if (target) return <Navigate to={`/channels/${server.id}/${target.id}`} replace />;
  }

  const channel = server?.channels.find((c) => c.id === channelId);

  let main: React.ReactNode;
  if (serverId === '@me') {
    if (!channelId) main = <FriendsView />;
    else if (dm) main = <ChatView key={dm.id} channelId={dm.id} dm={dm} />;
    else main = <Navigate to="/channels/@me" replace />;
  } else if (server && channel) {
    main = channel.type === 'voice' ? <VoiceView server={server} channelId={channel.id} /> : <ChatView key={channel.id} channelId={channel.id} server={server} />;
  } else {
    main = (
      <div className="flex flex-1 items-center justify-center bg-chat">
        <EmptyState icon={<span className="text-5xl">🌊</span>} title="No text channels" body="This server doesn't have any channels you can see yet." />
      </div>
    );
  }

  const sidebar = (
    <div className="flex h-full bg-frame">
      <ServerRail />
      <div className="flex w-60 flex-col">
        {server ? <ChannelSidebar key={server.id} server={server} /> : <DMSidebar />}
        <UserPanel />
      </div>
    </div>
  );

  return (
    <div className="flex h-full overflow-hidden">
      {/* desktop sidebars */}
      <div className="hidden h-full shrink-0 md:flex">{sidebar}</div>

      {/* mobile left drawer */}
      <div className={cx('fixed inset-0 z-40 md:hidden', mobileNav === 'left' ? 'pointer-events-auto' : 'pointer-events-none')}>
        <div className={cx('absolute inset-0 bg-black/60 transition-opacity duration-200', mobileNav === 'left' ? 'opacity-100' : 'opacity-0')} onClick={() => setMobileNav(null)} />
        <div className={cx('absolute inset-y-0 left-0 shadow-float transition-transform duration-250 ease-out', mobileNav === 'left' ? 'translate-x-0' : '-translate-x-full')}>{sidebar}</div>
      </div>

      {/* On desktop the main view floats as a rounded panel inside the frame. */}
      <main className="flex min-w-0 flex-1 md:py-2 md:pr-2">
        <div className="flex min-w-0 flex-1 overflow-hidden bg-chat md:rounded-2xl md:border md:border-line md:shadow-[0_10px_40px_-12px_rgba(0,0,0,0.45)]">{main}</div>
      </main>

      {/* mobile/tablet right drawer (members) */}
      {(server || dm?.type === 'group_dm') && (
        <div className={cx('fixed inset-0 z-40 lg:hidden', mobileNav === 'right' ? 'pointer-events-auto' : 'pointer-events-none')}>
          <div className={cx('absolute inset-0 bg-black/60 transition-opacity duration-200', mobileNav === 'right' ? 'opacity-100' : 'opacity-0')} onClick={() => setMobileNav(null)} />
          <div className={cx('absolute inset-y-0 right-0 shadow-float transition-transform duration-250 ease-out', mobileNav === 'right' ? 'translate-x-0' : 'translate-x-full')}>
            <MemberList server={server} dm={dm} />
          </div>
        </div>
      )}
    </div>
  );
}
