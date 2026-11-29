import { Permissions } from '@shared/constants';
import { Ban, MessageCircle, Plus, Rocket, UserPlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import type { DMChannel, PublicUser } from '../../lib/types';
import { can, cx, formatDate } from '../../lib/utils';
import { useStore } from '../../store/store';
import { Avatar, Button, PremiumBadge, STATUS_LABELS } from '../ui';
import { Modal } from '../ui';

interface ProfileData {
  user: PublicUser;
  mutualServerIds: string[];
  mutualFriendIds: string[];
  boostingServerIds: string[];
  boostingSince: string | null;
}

/** Card used in the modal and the settings preview. */
export function ProfileCard({ user, children, compact }: { user: PublicUser; children?: React.ReactNode; compact?: boolean }) {
  const themed = !!(user.themePrimary || user.themeAccent);
  const primary = user.themePrimary ?? '#1b242d';
  const accent = user.themeAccent ?? primary;
  return (
    <div className={cx('overflow-hidden rounded-xl', themed ? 'p-[3px]' : 'bg-side')} style={themed ? { background: `linear-gradient(160deg, ${primary}, ${accent})` } : undefined}>
      <div className={cx('overflow-hidden', themed ? 'rounded-[10px] bg-black/35 backdrop-blur-sm' : '')}>
        <div className="h-[106px] w-full" style={{ background: user.bannerUrl ? `center/cover url(${user.bannerUrl})` : themed ? 'transparent' : 'var(--brand)' }} />
        <div className="relative px-4 pb-4">
          <div className="absolute -top-12 left-4 rounded-full p-1.5" style={{ background: themed ? primary : 'var(--bg-side)' }}>
            <Avatar user={user} size={84} showStatus ring={themed ? primary : 'var(--bg-side)'} />
          </div>
          <div className="flex justify-end gap-1 pt-3">
            {user.premiumTier !== 'none' && <PremiumBadge since={user.premiumSince} size={18} />}
          </div>
          <div className={cx('mt-6 rounded-lg p-3', themed ? 'bg-black/30' : 'bg-rail/70')}>
            <div className="text-xl font-bold">{user.displayName}</div>
            <div className="text-sm text-muted">{user.username}</div>
            {user.customStatus && <div className="mt-2 text-sm">{user.customStatus}</div>}
            {!compact && children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProfileModal({ userId, serverId }: { userId: string; serverId?: string }) {
  const [data, setData] = useState<ProfileData | null>(null);
  const live = useStore((s) => s.users[userId]);
  const me = useStore((s) => s.me!);
  const rel = useStore((s) => s.relationships[userId]);
  const server = useStore((s) => (serverId ? s.servers[serverId] : undefined));
  const member = useStore((s) => (serverId ? s.members[serverId]?.[userId] : undefined));
  const servers = useStore((s) => s.servers);
  const { closeModal, handleError, toast } = useStore.getState();
  const navigate = useNavigate();
  const [addingRole, setAddingRole] = useState(false);

  useEffect(() => {
    api<ProfileData>(`/users/${userId}/profile`).then(setData, handleError);
  }, [userId]);

  const user = live ? { ...(data?.user ?? live), ...live } : data?.user;
  if (!user) return null;
  const isMe = userId === me.id;
  const canRoles = server && can(server, Permissions.MANAGE_ROLES);
  const memberRoles = server && member ? server.roles.filter((r) => member.roleIds.includes(r.id)).sort((a, b) => b.position - a.position) : [];

  const setRoles = async (roleIds: string[]) => {
    try {
      await api(`/servers/${serverId}/members/${userId}`, { method: 'PATCH', body: { roleIds } });
    } catch (err) {
      handleError(err);
    }
  };

  const message = async () => {
    try {
      const dm = await api<DMChannel>('/dms', { body: { recipientIds: [userId] } });
      useStore.setState({ dms: { ...useStore.getState().dms, [dm.id]: dm } });
      closeModal();
      navigate(`/channels/@me/${dm.id}`);
    } catch (err) {
      handleError(err);
    }
  };

  return (
    <Modal onClose={closeModal} className="!max-w-[400px] !bg-transparent shadow-none">
      <ProfileCard user={user}>
        <div className="my-3 h-px bg-line" />
        {user.bio && (
          <section className="mb-3">
            <h4 className="mb-1 text-xs font-bold uppercase">About me</h4>
            <p className="whitespace-pre-wrap text-sm text-muted">{user.bio}</p>
          </section>
        )}
        <section className="mb-3">
          <h4 className="mb-1 text-xs font-bold uppercase">Member since</h4>
          <div className="flex items-center gap-4 text-sm text-muted">
            <span title="Joined Murmur">{formatDate(user.createdAt)}</span>
            {member && <span title={`Joined ${server?.name}`}>· {formatDate(member.joinedAt)} in {server?.name}</span>}
          </div>
        </section>
        {user.premiumTier !== 'none' && (
          <section className="mb-3">
            <h4 className="mb-1 text-xs font-bold uppercase">Chorus</h4>
            <div className="chorus-text text-sm font-semibold">
              {user.premiumTier === 'premium' ? 'Chorus' : 'Chorus Basic'} member since {formatDate(user.premiumSince)}
            </div>
          </section>
        )}
        {data && data.boostingServerIds.length > 0 && (
          <section className="mb-3">
            <h4 className="mb-1 text-xs font-bold uppercase">Amplifying</h4>
            <div className="flex flex-wrap gap-1 text-sm text-muted">
              <Rocket size={14} className="mt-0.5 text-[#ff6fb1]" />
              {data.boostingServerIds.map((id) => servers[id]?.name ?? 'a server').join(', ')}
              {data.boostingSince && <span className="text-faint">· since {formatDate(data.boostingSince)}</span>}
            </div>
          </section>
        )}
        {server && member && (
          <section className="mb-3">
            <h4 className="mb-1.5 text-xs font-bold uppercase">Roles</h4>
            <div className="flex flex-wrap gap-1">
              {memberRoles.map((r) => (
                <span key={r.id} className="group flex items-center gap-1 rounded bg-elev px-1.5 py-0.5 text-xs font-medium">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} />
                  {r.name}
                  {canRoles && (
                    <button onClick={() => setRoles(member.roleIds.filter((id) => id !== r.id))} className="hidden text-faint hover:text-danger group-hover:inline" aria-label={`Remove ${r.name}`}>
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
              {canRoles && (
                <div className="relative">
                  <button onClick={() => setAddingRole(!addingRole)} className="flex h-5 w-5 items-center justify-center rounded bg-elev text-muted hover:text-text" aria-label="Add role">
                    <Plus size={14} />
                  </button>
                  {addingRole && (
                    <div className="absolute top-6 left-0 z-10 w-48 rounded-md border border-line bg-float p-1 shadow-float">
                      {server.roles
                        .filter((r) => !r.isDefault && !member.roleIds.includes(r.id))
                        .map((r) => (
                          <button key={r.id} onClick={() => (setAddingRole(false), setRoles([...member.roleIds, r.id]))} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-hover">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color }} /> {r.name}
                          </button>
                        ))}
                      {server.roles.filter((r) => !r.isDefault && !member.roleIds.includes(r.id)).length === 0 && <div className="px-2 py-1 text-xs text-faint">No more roles</div>}
                    </div>
                  )}
                </div>
              )}
              {memberRoles.length === 0 && !canRoles && <span className="text-xs text-faint">No roles</span>}
            </div>
          </section>
        )}
        {data && !isMe && (data.mutualServerIds.length > 0 || data.mutualFriendIds.length > 0) && (
          <p className="mb-3 text-xs text-faint">
            {data.mutualServerIds.length} mutual server{data.mutualServerIds.length === 1 ? '' : 's'} · {data.mutualFriendIds.length} mutual friend{data.mutualFriendIds.length === 1 ? '' : 's'}
          </p>
        )}
        <div className="text-xs text-faint">{STATUS_LABELS[user.presence]}</div>
        {!isMe && (
          <div className="mt-3 flex gap-2">
            {rel?.type !== 'blocked' && (
              <Button className="flex-1" onClick={message}>
                <MessageCircle size={16} /> Message
              </Button>
            )}
            {!rel && (
              <Button variant="secondary" onClick={() => api('/relationships', { body: { userId } }).then(() => toast('Friend request sent', 'success'), handleError)} title="Add Friend">
                <UserPlus size={16} />
              </Button>
            )}
            {rel?.type === 'incoming' && (
              <Button variant="secondary" onClick={() => api(`/relationships/${userId}`, { method: 'PUT', body: { type: 'friend' } }).catch(handleError)}>
                Accept
              </Button>
            )}
            {rel?.type === 'blocked' ? (
              <Button variant="secondary" className="flex-1" onClick={() => api(`/relationships/${userId}`, { method: 'DELETE' }).catch(handleError)}>
                Unblock
              </Button>
            ) : (
              <Button variant="secondary" title="Block" onClick={() => api(`/relationships/${userId}`, { method: 'PUT', body: { type: 'blocked' } }).then(() => toast(`${user.displayName} blocked`), handleError)}>
                <Ban size={16} />
              </Button>
            )}
          </div>
        )}
      </ProfileCard>
    </Modal>
  );
}
