import { Crown } from 'lucide-react';
import { useEffect } from 'react';
import type { DMChannel, Member, PublicUser, Role, Server } from '../lib/types';
import { cx, memberColor } from '../lib/utils';
import { useStore } from '../store/store';
import { Avatar, BoostBadge, PremiumBadge } from './ui';

function Row({ user, member, roles, server, ownerId }: { user: PublicUser; member?: Member; roles: Role[]; server?: Server; ownerId?: string | null }) {
  const openModal = useStore((s) => s.openModal);
  const setMobileNav = useStore((s) => s.setMobileNav);
  const offline = user.presence === 'offline';
  const color = server ? memberColor(member, roles) : undefined;
  return (
    <button
      onClick={() => {
        setMobileNav(null);
        openModal({ type: 'profile', userId: user.id, serverId: server?.id });
      }}
      className={cx('flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left transition hover:bg-hover', offline && 'opacity-40 hover:opacity-100')}
    >
      <Avatar user={user} size={32} showStatus={!offline} ring="var(--bg-chat)" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className="truncate text-[15px] font-medium" style={{ color }}>
            {member?.nickname || user.displayName}
          </span>
          {ownerId === user.id && <Crown size={13} className="shrink-0 text-warning" aria-label="Owner" />}
          {user.premiumTier !== 'none' && <PremiumBadge size={11} since={user.premiumSince} />}
          {server?.boosterIds.includes(user.id) && <BoostBadge size={12} />}
        </div>
        {user.customStatus && !offline && <div className="truncate text-xs text-muted">{user.customStatus}</div>}
      </div>
    </button>
  );
}

export function MemberList({ server, dm }: { server?: Server; dm?: DMChannel }) {
  const members = useStore((s) => (server ? s.members[server.id] : undefined));
  const users = useStore((s) => s.users);
  const loadMembers = useStore((s) => s.loadMembers);

  useEffect(() => {
    if (server) void loadMembers(server.id);
  }, [server?.id]);

  const groups: { key: string; label: string; entries: { user: PublicUser; member?: Member }[] }[] = [];

  if (server) {
    const list = Object.values(members ?? {}).map((m) => ({ member: m, user: users[m.userId] ?? m.user }));
    const hoisted = server.roles.filter((r) => r.hoist && !r.isDefault).sort((a, b) => b.position - a.position);
    const placed = new Set<string>();
    const byName = (a: { user: PublicUser; member?: Member }, b: { user: PublicUser; member?: Member }) => (a.member?.nickname || a.user.displayName).localeCompare(b.member?.nickname || b.user.displayName);
    for (const role of hoisted) {
      const entries = list.filter((e) => e.user.presence !== 'offline' && !placed.has(e.user.id) && e.member.roleIds.includes(role.id)).sort(byName);
      entries.forEach((e) => placed.add(e.user.id));
      if (entries.length) groups.push({ key: role.id, label: role.name, entries });
    }
    const online = list.filter((e) => e.user.presence !== 'offline' && !placed.has(e.user.id)).sort(byName);
    if (online.length) groups.push({ key: 'online', label: 'Online', entries: online });
    const offline = list.filter((e) => e.user.presence === 'offline').sort(byName);
    if (offline.length) groups.push({ key: 'offline', label: 'Offline', entries: offline });
  } else if (dm) {
    const list = dm.recipients.map((r) => ({ user: users[r.id] ?? r }));
    groups.push({ key: 'members', label: 'Members', entries: list });
  }

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col overflow-y-auto bg-side px-2 pb-4 lg:border-l lg:border-line lg:bg-frame/40" aria-label="Members">
      {groups.map((g) => (
        <div key={g.key}>
          <h3 className="px-2 pt-6 pb-1 text-xs font-bold uppercase tracking-wide text-faint">
            {g.label} — {g.entries.length}
          </h3>
          {g.entries.map((e) => (
            <Row key={e.user.id} user={e.user} member={e.member} roles={server?.roles ?? []} server={server} ownerId={server?.ownerId ?? dm?.ownerId} />
          ))}
        </div>
      ))}
      {server && !members && <div className="p-4 text-center text-sm text-faint">Loading members…</div>}
    </aside>
  );
}
