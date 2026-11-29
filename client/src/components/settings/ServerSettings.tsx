import { PERMISSION_INFO, Permissions, hasPermission } from '@shared/constants';
import { ChevronDown, ChevronUp, Gem, Lock, Plus, Rocket, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api, upload } from '../../lib/api';
import type { Role, Server } from '../../lib/types';
import { can, cx, formatDate, initials } from '../../lib/utils';
import { useStore } from '../../store/store';
import { Avatar, Button, Field, Input, Toggle, useEscape } from '../ui';

type Tab = 'overview' | 'roles' | 'emoji' | 'stickers' | 'members' | 'bans' | 'invites';

function Overview({ server }: { server: Server }) {
  const [name, setName] = useState(server.name);
  const [vanity, setVanity] = useState(server.vanityCode ?? '');
  const { upsertServer, handleError, toast, openModal } = useStore.getState();
  const perks = server.perks;

  const save = async () => {
    try {
      upsertServer(await api<Server>(`/servers/${server.id}`, { method: 'PATCH', body: { name, ...(perks.vanityUrl ? { vanityCode: vanity || null } : {}) } }));
      toast('Server updated', 'success');
    } catch (err) {
      handleError(err);
    }
  };
  const uploadImg = async (kind: 'icon' | 'banner', file: File) => {
    const form = new FormData();
    form.append('file', file);
    try {
      upsertServer(await upload<Server>(`/servers/${server.id}/${kind}`, form, { method: 'PUT' }));
    } catch (err) {
      handleError(err);
    }
  };
  const removeImg = async (kind: 'icon' | 'banner') => upsertServer(await api<Server>(`/servers/${server.id}/images/${kind}`, { method: 'DELETE' }));
  const levelLock = (level: number) => (
    <button onClick={() => openModal({ type: 'boost', serverId: server.id })} className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#ff6fb1]/15 px-2 py-0.5 text-[11px] font-bold text-[#ff6fb1]">
      <Lock size={10} /> LEVEL {level}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-6">
        <div className="flex flex-col items-center gap-2">
          <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full bg-brand text-2xl font-bold text-brand-contrast">
            {server.iconUrl ? <img src={server.iconUrl} alt="" className="h-full w-full object-cover" /> : initials(server.name)}
          </div>
          <label className="cursor-pointer text-xs font-semibold text-brand hover:underline">
            Change icon
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && uploadImg('icon', e.target.files[0])} />
          </label>
          {server.iconUrl && (
            <button onClick={() => removeImg('icon')} className="text-xs text-muted hover:underline">
              Remove
            </button>
          )}
        </div>
        <div className="min-w-[220px] flex-1 space-y-4">
          <Field label="Server name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </Field>
          <p className="text-xs text-faint">Animated GIF icons unlock at Amplify level 1. {perks.animatedIcon ? '✓ Unlocked' : ''}</p>
        </div>
      </div>

      <Field label="Server banner">
        <div>
          {!perks.banner && levelLock(2)}
          {perks.banner && (
            <div className="flex items-center gap-3">
              {server.bannerUrl && <img src={server.bannerUrl} alt="" className="h-20 w-40 rounded-lg object-cover" />}
              <label className="inline-flex h-9 cursor-pointer items-center rounded-md bg-active px-4 text-sm font-semibold hover:bg-hover">
                Upload banner
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => e.target.files?.[0] && uploadImg('banner', e.target.files[0])} />
              </label>
              {server.bannerUrl && (
                <Button variant="ghost" onClick={() => removeImg('banner')}>
                  Remove
                </Button>
              )}
            </div>
          )}
        </div>
      </Field>

      <Field label="Custom invite link">
        <div>
          {!perks.vanityUrl ? (
            levelLock(3)
          ) : (
            <div className="flex items-center rounded-md bg-input pl-3 text-sm">
              <span className="text-faint">{location.origin}/invite/</span>
              <input value={vanity} onChange={(e) => setVanity(e.target.value.toLowerCase())} className="h-10 flex-1 bg-transparent outline-none" placeholder="cool-people" />
            </div>
          )}
        </div>
      </Field>

      <Button onClick={save}>Save changes</Button>
    </div>
  );
}

function RoleEditor({ server, role, onDone }: { server: Server; role: Role; onDone: () => void }) {
  const [draft, setDraft] = useState(role);
  const { handleError, toast } = useStore.getState();
  useEffect(() => setDraft(role), [role.id]);
  const save = async () => {
    try {
      await api(`/roles/${role.id}`, { method: 'PATCH', body: { name: draft.name, color: draft.color, permissions: draft.permissions, hoist: draft.hoist } });
      toast('Role saved', 'success');
    } catch (err) {
      handleError(err);
    }
  };
  const flip = (flag: number) => setDraft({ ...draft, permissions: draft.permissions ^ flag });
  return (
    <div className="space-y-5">
      {!role.isDefault && (
        <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
          <Field label="Role name">
            <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={100} />
          </Field>
          <Field label="Colour">
            <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} className="h-10 w-20 cursor-pointer rounded-md border border-line bg-transparent" />
          </Field>
        </div>
      )}
      {!role.isDefault && (
        <div className="flex items-center justify-between rounded-lg bg-side p-3">
          <div>
            <div className="font-semibold">Display role members separately</div>
            <div className="text-xs text-muted">Show members with this role in their own group in the member list.</div>
          </div>
          <Toggle checked={draft.hoist} onChange={(v) => setDraft({ ...draft, hoist: v })} />
        </div>
      )}
      <div>
        <h4 className="mb-2 text-xs font-bold uppercase text-muted">Permissions</h4>
        <div className="divide-y divide-line rounded-lg bg-side">
          {PERMISSION_INFO.map((p) => (
            <div key={p.key} className="flex items-center justify-between gap-4 p-3">
              <div>
                <div className="font-medium">{p.label}</div>
                <div className="text-xs text-muted">{p.description}</div>
              </div>
              <Toggle checked={(draft.permissions & Permissions[p.key]) !== 0} onChange={() => flip(Permissions[p.key])} disabled={!server.myPermissions || !hasPermission(server.myPermissions, Permissions[p.key])} />
            </div>
          ))}
        </div>
      </div>
      <div className="flex gap-2">
        <Button onClick={save}>Save role</Button>
        {!role.isDefault && (
          <Button
            variant="danger"
            onClick={async () => {
              await api(`/roles/${role.id}`, { method: 'DELETE' }).catch(handleError);
              onDone();
            }}
          >
            <Trash2 size={16} /> Delete role
          </Button>
        )}
      </div>
    </div>
  );
}

function Roles({ server }: { server: Server }) {
  const roles = [...server.roles].sort((a, b) => b.position - a.position);
  const [selected, setSelected] = useState<string | null>(roles[0]?.id ?? null);
  const { handleError } = useStore.getState();
  const role = roles.find((r) => r.id === selected);
  const custom = roles.filter((r) => !r.isDefault);

  const move = async (id: string, dir: -1 | 1) => {
    const ids = custom.map((r) => r.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await api(`/servers/${server.id}/roles/order`, { method: 'PUT', body: { ids } }).catch(handleError);
  };

  return (
    <div className="grid gap-6 md:grid-cols-[200px_1fr]">
      <div>
        <Button
          variant="secondary"
          className="mb-3 w-full"
          onClick={async () => {
            try {
              const r = await api<Role>(`/servers/${server.id}/roles`, { body: { name: 'new role' } });
              setSelected(r.id);
            } catch (err) {
              handleError(err);
            }
          }}
        >
          <Plus size={16} /> Create role
        </Button>
        <div className="space-y-0.5">
          {roles.map((r) => (
            <div key={r.id} className={cx('group flex items-center gap-2 rounded-md px-2 py-1.5 text-sm', selected === r.id ? 'bg-active' : 'hover:bg-hover')}>
              <button onClick={() => setSelected(r.id)} className="flex flex-1 items-center gap-2 truncate text-left">
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="truncate">{r.name}</span>
              </button>
              {!r.isDefault && (
                <span className="hidden gap-0.5 group-hover:flex">
                  <button onClick={() => move(r.id, -1)} className="text-faint hover:text-text" aria-label="Move up">
                    <ChevronUp size={14} />
                  </button>
                  <button onClick={() => move(r.id, 1)} className="text-faint hover:text-text" aria-label="Move down">
                    <ChevronDown size={14} />
                  </button>
                </span>
              )}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-faint">Members use the colour of their highest role. Roles higher in the list can manage the ones below.</p>
      </div>
      <div>{role ? <RoleEditor server={server} role={role} onDone={() => setSelected(roles[0]?.id ?? null)} /> : <p className="text-muted">Select a role</p>}</div>
    </div>
  );
}

function Assets({ server, kind }: { server: Server; kind: 'emoji' | 'sticker' }) {
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const { upsertServer, handleError, openModal } = useStore.getState();
  const items = kind === 'emoji' ? server.emojis : server.stickers;
  const slots = kind === 'emoji' ? server.perks.emojiSlots : server.perks.stickerSlots;
  const add = async () => {
    if (!file) return;
    setBusy(true);
    const form = new FormData();
    form.append('name', name);
    form.append('file', file);
    try {
      upsertServer(await upload<Server>(`/servers/${server.id}/${kind === 'emoji' ? 'emojis' : 'stickers'}`, form));
      setName('');
      setFile(null);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-5">
      <p className="text-sm text-muted">
        {kind === 'emoji' ? 'Add up to' : 'Upload up to'} {slots} custom {kind === 'emoji' ? 'emoji' : 'stickers'} that anyone here can use. Chorus members can use them in every server.{' '}
        <button onClick={() => openModal({ type: 'boost', serverId: server.id })} className="font-semibold text-[#ff6fb1] hover:underline">
          Amplify for more slots
        </button>
      </p>
      <div className="flex flex-wrap items-end gap-3 rounded-lg bg-side p-4">
        <label className="flex h-16 w-16 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-faint text-faint hover:border-brand">
          {file ? <img src={URL.createObjectURL(file)} alt="" className="h-full w-full object-contain" /> : <Plus />}
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              if (f && !name) setName(f.name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 32));
            }}
          />
        </label>
        <Field label="Name">
          <Input value={name} onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_]/g, ''))} placeholder={kind === 'emoji' ? 'party_blob' : 'hello_wave'} className="w-48" />
        </Field>
        <Button onClick={add} loading={busy} disabled={!file || name.length < 2}>
          Upload
        </Button>
        <span className="text-xs text-faint">{kind === 'emoji' ? 'Max 256 KB' : 'Max 512 KB'}</span>
      </div>
      <div className="text-xs font-bold uppercase text-muted">
        {items.length} / {slots} slots used
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-2">
        {items.map((e) => (
          <div key={e.id} className="group flex items-center gap-2 rounded-md bg-side p-2">
            <img src={e.url} alt={e.name} className={kind === 'emoji' ? 'h-8 w-8 object-contain' : 'h-14 w-14 object-contain'} />
            <span className="flex-1 truncate text-sm">{kind === 'emoji' ? `:${e.name}:` : e.name}</span>
            <button
              onClick={async () => {
                await api(`/${kind === 'emoji' ? 'emojis' : 'stickers'}/${e.id}`, { method: 'DELETE' }).catch(handleError);
              }}
              className="hidden text-faint hover:text-danger group-hover:block"
              aria-label="Delete"
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function Members({ server }: { server: Server }) {
  const members = useStore((s) => s.members[server.id]);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.me!);
  const { loadMembers, openModal, handleError } = useStore.getState();
  const [q, setQ] = useState('');
  useEffect(() => {
    void loadMembers(server.id);
  }, []);
  const list = Object.values(members ?? {}).filter((m) => (users[m.userId] ?? m.user).displayName.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search members" className="mb-3" />
      <div className="divide-y divide-line">
        {list.map((m) => {
          const u = users[m.userId] ?? m.user;
          const roles = server.roles.filter((r) => m.roleIds.includes(r.id));
          const isSelf = m.userId === me.id;
          const isOwner = m.userId === server.ownerId;
          return (
            <div key={m.userId} className="flex items-center gap-3 py-2.5">
              <Avatar user={u} size={36} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-medium">
                  {m.nickname || u.displayName} <span className="text-xs text-faint">{u.username}</span>
                  {isOwner && <span className="rounded bg-warning/20 px-1 text-[10px] font-bold text-warning">OWNER</span>}
                </div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {roles.map((r) => (
                    <span key={r.id} className="flex items-center gap-1 rounded bg-elev px-1.5 text-[11px]">
                      <span className="h-2 w-2 rounded-full" style={{ background: r.color }} />
                      {r.name}
                    </span>
                  ))}
                  <span className="text-[11px] text-faint">joined {formatDate(m.joinedAt)}</span>
                </div>
              </div>
              <Button variant="ghost" className="h-8 text-xs" onClick={() => openModal({ type: 'profile', userId: m.userId, serverId: server.id })}>
                Roles
              </Button>
              {!isSelf && !isOwner && can(server, Permissions.KICK_MEMBERS) && (
                <Button
                  variant="ghost"
                  className="h-8 text-xs text-danger"
                  onClick={() =>
                    openModal({ type: 'confirm', title: `Kick ${u.displayName}`, body: `They can rejoin with a new invite.`, confirmLabel: 'Kick', danger: true, onConfirm: () => api(`/servers/${server.id}/members/${m.userId}`, { method: 'DELETE' }) })
                  }
                >
                  Kick
                </Button>
              )}
              {!isSelf && !isOwner && can(server, Permissions.BAN_MEMBERS) && (
                <Button
                  variant="danger"
                  className="h-8 text-xs"
                  onClick={() =>
                    openModal({ type: 'confirm', title: `Ban ${u.displayName}`, body: `They will be removed and can't rejoin until unbanned.`, confirmLabel: 'Ban', danger: true, onConfirm: () => api(`/servers/${server.id}/bans`, { body: { userId: m.userId } }).catch(handleError) })
                  }
                >
                  Ban
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Bans({ server }: { server: Server }) {
  const [bans, setBans] = useState<{ userId: string; reason: string; user: { id: string; displayName: string; username: string; avatarUrl: string | null } }[] | null>(null);
  const { handleError } = useStore.getState();
  const load = () => api<NonNullable<typeof bans>>(`/servers/${server.id}/bans`).then(setBans, handleError);
  useEffect(() => {
    void load();
  }, []);
  if (!bans) return null;
  if (!bans.length) return <p className="text-muted">No bans. Hopefully it stays that way.</p>;
  return (
    <div className="divide-y divide-line">
      {bans.map((b) => (
        <div key={b.userId} className="flex items-center gap-3 py-2.5">
          <Avatar user={{ ...b.user }} size={32} />
          <div className="flex-1">
            <div className="font-medium">{b.user.displayName}</div>
            {b.reason && <div className="text-xs text-faint">{b.reason}</div>}
          </div>
          <Button variant="secondary" className="h-8 text-xs" onClick={() => api(`/servers/${server.id}/bans/${b.userId}`, { method: 'DELETE' }).then(load, handleError)}>
            Revoke ban
          </Button>
        </div>
      ))}
    </div>
  );
}

function Invites({ server }: { server: Server }) {
  const [invites, setInvites] = useState<{ code: string; uses: number; maxUses: number | null; expiresAt: string | null; creator: { displayName: string } }[] | null>(null);
  const { handleError } = useStore.getState();
  const load = () => api<NonNullable<typeof invites>>(`/servers/${server.id}/invites`).then(setInvites, handleError);
  useEffect(() => {
    void load();
  }, []);
  if (!invites) return null;
  return (
    <div>
      {invites.length === 0 && <p className="text-muted">No active invites.</p>}
      <div className="divide-y divide-line">
        {invites.map((i) => {
          const expired = (i.expiresAt && new Date(i.expiresAt) < new Date()) || (i.maxUses && i.uses >= i.maxUses);
          return (
            <div key={i.code} className={cx('flex items-center gap-3 py-2.5 text-sm', expired && 'opacity-50')}>
              <span className="w-28 font-mono">{i.code}</span>
              <span className="flex-1 text-muted">by {i.creator.displayName}</span>
              <span className="w-20 text-muted">
                {i.uses}
                {i.maxUses ? `/${i.maxUses}` : ''} uses
              </span>
              <span className="w-32 text-muted">{expired ? 'Expired' : i.expiresAt ? `until ${formatDate(i.expiresAt)}` : 'Never expires'}</span>
              <button onClick={() => api(`/invites/${i.code}`, { method: 'DELETE' }).then(load, handleError)} className="text-faint hover:text-danger" aria-label="Revoke">
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ServerSettingsModal({ serverId, initialTab }: { serverId: string; initialTab?: string }) {
  const server = useStore((s) => s.servers[serverId]);
  const me = useStore((s) => s.me!);
  const { closeModal, openModal } = useStore.getState();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>((initialTab as Tab) ?? 'overview');
  const layer = useRef<HTMLDivElement>(null);
  useEscape(layer, closeModal);
  if (!server) return null;

  const items: { id: Tab; label: string; show: boolean }[] = [
    { id: 'overview', label: 'Overview', show: can(server, Permissions.MANAGE_SERVER) },
    { id: 'roles', label: 'Roles', show: can(server, Permissions.MANAGE_ROLES) },
    { id: 'emoji', label: 'Emoji', show: can(server, Permissions.MANAGE_EMOJIS) },
    { id: 'stickers', label: 'Stickers', show: can(server, Permissions.MANAGE_EMOJIS) },
    { id: 'members', label: 'Members', show: true },
    { id: 'bans', label: 'Bans', show: can(server, Permissions.BAN_MEMBERS) },
    { id: 'invites', label: 'Invites', show: can(server, Permissions.MANAGE_SERVER) },
  ];
  const visible = items.filter((i) => i.show);
  const current = visible.some((i) => i.id === tab) ? tab : visible[0]?.id;

  return createPortal(
    <div ref={layer} data-layer className="fixed inset-0 z-50 flex animate-fade flex-col bg-chat md:flex-row">
      <nav className="no-scrollbar flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-side p-2 md:w-[min(35%,320px)] md:flex-col md:items-end md:border-0 md:py-14 md:pr-3">
        <div className="flex gap-1 md:w-48 md:flex-col">
          <div className="hidden truncate px-2.5 pb-1 text-xs font-bold uppercase text-faint md:block">{server.name}</div>
          {visible.map((i) => (
            <button key={i.id} onClick={() => setTab(i.id)} className={cx('shrink-0 rounded-md px-2.5 py-1.5 text-left text-[15px] font-medium', current === i.id ? 'bg-active text-text' : 'text-muted hover:bg-hover hover:text-text')}>
              {i.label}
            </button>
          ))}
          <button onClick={() => openModal({ type: 'boost', serverId })} className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-[15px] font-medium text-[#ff6fb1] hover:bg-hover">
            <Rocket size={15} /> Amplify
          </button>
          {server.ownerId === me.id && (
            <>
              <div className="my-2 hidden h-px bg-line md:block" />
              <button
                onClick={() =>
                  openModal({
                    type: 'confirm',
                    title: `Delete '${server.name}'`,
                    body: 'This permanently deletes the server, its channels and all messages. This cannot be undone.',
                    confirmLabel: 'Delete Server',
                    danger: true,
                    onConfirm: async () => {
                      await api(`/servers/${serverId}`, { method: 'DELETE' });
                      navigate('/channels/@me');
                    },
                  })
                }
                className="flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-[15px] font-medium text-danger hover:bg-hover"
              >
                <Trash2 size={15} /> Delete Server
              </button>
            </>
          )}
        </div>
      </nav>
      <main className="relative flex-1 overflow-y-auto px-4 py-8 md:py-14 md:pr-28 md:pl-10">
        <div className="max-w-3xl">
          <h2 className="mb-6 flex items-center gap-2 text-xl font-bold">
            {visible.find((i) => i.id === current)?.label}
            {server.perks.level > 0 && (
              <span className="flex items-center gap-1 rounded-full bg-[#ff6fb1]/15 px-2 py-0.5 text-xs text-[#ff6fb1]">
                <Gem size={12} /> Level {server.perks.level}
              </span>
            )}
          </h2>
          {current === 'overview' && <Overview server={server} />}
          {current === 'roles' && <Roles server={server} />}
          {current === 'emoji' && <Assets server={server} kind="emoji" />}
          {current === 'stickers' && <Assets server={server} kind="sticker" />}
          {current === 'members' && <Members server={server} />}
          {current === 'bans' && <Bans server={server} />}
          {current === 'invites' && <Invites server={server} />}
        </div>
        <button onClick={closeModal} className="fixed top-4 right-4 flex flex-col items-center text-muted hover:text-text md:top-14 md:right-10" aria-label="Close settings">
          <span className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-current">
            <X size={18} />
          </span>
          <span className="mt-1 hidden text-xs font-semibold md:block">ESC</span>
        </button>
      </main>
    </div>,
    document.body,
  );
}
