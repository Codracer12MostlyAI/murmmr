import { Check, Copy, Hash, ImagePlus, Search, Volume2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, upload } from '../../lib/api';
import type { Channel, DMChannel, Server } from '../../lib/types';
import { copyText, cx, initials, modKey } from '../../lib/utils';
import { dmName, useStore } from '../../store/store';
import { Avatar, Button, Field, Input, Modal, ModalFooter, ModalHeader, useEscape } from '../ui';

const close = () => useStore.getState().closeModal();

// ------------------------------------------------------------------ create / join server
export function CreateServerModal() {
  const me = useStore((s) => s.me!);
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [name, setName] = useState(`${me.displayName}'s server`);
  const [icon, setIcon] = useState<File | null>(null);
  const [invite, setInvite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const { upsertServer, handleError } = useStore.getState();

  const create = async () => {
    setBusy(true);
    try {
      let server = await api<Server>('/servers', { body: { name } });
      if (icon) {
        const form = new FormData();
        form.append('file', icon);
        server = await upload<Server>(`/servers/${server.id}/icon`, form, { method: 'PUT' }).catch(() => server);
      }
      upsertServer(server);
      close();
      navigate(`/channels/${server.id}`);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    const code = invite.trim().split('/').filter(Boolean).pop() ?? '';
    if (!code) return setError('Please enter a valid invite link or code.');
    setBusy(true);
    try {
      const server = await api<Server>(`/invites/${code}`, { method: 'POST' });
      upsertServer(server);
      close();
      navigate(`/channels/${server.id}`);
    } catch (err) {
      const e = err as Error & { isUpsell?: boolean };
      if (e.isUpsell) handleError(err);
      else setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={close}>
      {mode === 'create' ? (
        <>
          <ModalHeader title="Customize your server" subtitle="Give your new server a personality with a name and an icon. You can always change it later." onClose={close} />
          <div className="space-y-5 px-6 pb-6">
            <label className="mx-auto flex h-20 w-20 cursor-pointer flex-col items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-faint text-faint transition hover:border-brand hover:text-brand">
              {icon ? <img src={URL.createObjectURL(icon)} alt="" className="h-full w-full object-cover" /> : <><ImagePlus size={24} /><span className="mt-0.5 text-[10px] font-bold uppercase">Upload</span></>}
              <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => setIcon(e.target.files?.[0] ?? null)} />
            </label>
            <Field label="Server name">
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus />
            </Field>
          </div>
          <ModalFooter>
            <button onClick={() => setMode('join')} className="mr-auto text-sm font-medium text-muted hover:text-text">
              Have an invite already? Join a server
            </button>
            <Button onClick={create} loading={busy} disabled={!name.trim()}>
              Create
            </Button>
          </ModalFooter>
        </>
      ) : (
        <>
          <ModalHeader title="Join a Server" subtitle="Enter an invite below to join an existing server." onClose={close} />
          <div className="space-y-4 px-6 pb-6">
            <Field label="Invite link" error={error}>
              <Input value={invite} onChange={(e) => (setInvite(e.target.value), setError(''))} placeholder={`${location.origin}/invite/hTKzmak`} autoFocus onKeyDown={(e) => e.key === 'Enter' && join()} />
            </Field>
            <div className="text-xs text-muted">
              Invites look like <span className="font-mono text-text">hTKzmak</span> or <span className="font-mono text-text">{location.origin}/invite/cool-people</span>
            </div>
          </div>
          <ModalFooter>
            <button onClick={() => setMode('create')} className="mr-auto text-sm font-medium text-muted hover:text-text">
              Back
            </button>
            <Button onClick={join} loading={busy}>
              Join Server
            </Button>
          </ModalFooter>
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ invite
export function InviteModal({ serverId }: { serverId: string }) {
  const server = useStore((s) => s.servers[serverId]);
  const [maxAge, setMaxAge] = useState(7 * 24 * 3600);
  const [maxUses, setMaxUses] = useState(0);
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [friendsSent, setFriendsSent] = useState<Record<string, boolean>>({});
  const relationships = useStore((s) => s.relationships);
  const { handleError } = useStore.getState();

  const generate = async () => {
    try {
      const inv = await api<{ code: string }>(`/servers/${serverId}/invites`, { body: { maxAgeSeconds: maxAge, maxUses } });
      setCode(inv.code);
    } catch (err) {
      handleError(err);
    }
  };
  useEffect(() => {
    void generate();
  }, [maxAge, maxUses]);

  const link = code ? `${location.origin}/invite/${server?.vanityCode ?? code}` : '';
  const friends = Object.values(relationships).filter((r) => r.type === 'friend');

  const sendTo = async (userId: string) => {
    try {
      const dm = await api<DMChannel>('/dms', { body: { recipientIds: [userId] } });
      await api(`/channels/${dm.id}/messages`, { body: { content: link } });
      setFriendsSent((s) => ({ ...s, [userId]: true }));
    } catch (err) {
      handleError(err);
    }
  };

  return (
    <Modal onClose={close}>
      <ModalHeader title={`Invite friends to ${server?.name}`} onClose={close} />
      <div className="px-6 pb-6">
        {friends.length > 0 && (
          <div className="mb-4 max-h-48 space-y-1 overflow-y-auto border-b border-line pb-3">
            {friends.map((f) => (
              <div key={f.userId} className="flex items-center gap-3 rounded px-1 py-1 hover:bg-hover">
                <Avatar user={f.user} size={32} />
                <span className="flex-1 truncate text-sm font-medium">{f.user.displayName}</span>
                <Button variant={friendsSent[f.userId] ? 'ghost' : 'secondary'} disabled={friendsSent[f.userId] || !code} onClick={() => sendTo(f.userId)} className="h-8 text-xs">
                  {friendsSent[f.userId] ? 'Sent' : 'Invite'}
                </Button>
              </div>
            ))}
          </div>
        )}
        <Field label="Or send a server invite link to a friend">
          <div className="flex items-center gap-2 rounded-md bg-rail p-1 pl-3">
            <span className="flex-1 truncate font-mono text-sm">{link || 'Generating…'}</span>
            <Button
              className="h-8"
              variant={copied ? 'secondary' : 'primary'}
              onClick={() => {
                void copyText(link);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </Field>
        {!server?.vanityCode && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="Expire after">
              <select value={maxAge} onChange={(e) => setMaxAge(Number(e.target.value))} className="h-10 w-full rounded-md bg-input px-2 text-sm outline-none">
                <option value={1800}>30 minutes</option>
                <option value={3600}>1 hour</option>
                <option value={6 * 3600}>6 hours</option>
                <option value={24 * 3600}>1 day</option>
                <option value={7 * 24 * 3600}>7 days</option>
                <option value={0}>Never</option>
              </select>
            </Field>
            <Field label="Max number of uses">
              <select value={maxUses} onChange={(e) => setMaxUses(Number(e.target.value))} className="h-10 w-full rounded-md bg-input px-2 text-sm outline-none">
                <option value={0}>No limit</option>
                {[1, 5, 10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} use{n > 1 ? 's' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}
        {server?.vanityCode && <p className="mt-3 text-xs text-[#ff6fb1]">This server has a custom invite link thanks to Amplify level 3.</p>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ channels & categories
export function CreateChannelModal({ serverId, categoryId, channelType }: { serverId: string; categoryId?: string | null; channelType?: 'text' | 'voice' }) {
  const server = useStore((s) => s.servers[serverId]);
  const [type, setType] = useState<'text' | 'voice'>(channelType ?? 'text');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const category = server?.categories.find((c) => c.id === categoryId);
  const submit = async () => {
    setBusy(true);
    try {
      const ch = await api<Channel>(`/servers/${serverId}/channels`, { body: { name, type, categoryId: categoryId ?? null } });
      close();
      navigate(`/channels/${serverId}/${ch.id}`);
    } catch (err) {
      useStore.getState().handleError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={close}>
      <ModalHeader title="Create Channel" subtitle={category ? `in ${category.name}` : undefined} onClose={close} />
      <div className="space-y-4 px-6 pb-6">
        <div className="space-y-2">
          <div className="text-xs font-bold uppercase text-muted">Channel type</div>
          {(['text', 'voice'] as const).map((t) => (
            <button key={t} onClick={() => setType(t)} className={cx('flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left transition', type === t ? 'bg-active' : 'bg-elev hover:bg-hover')}>
              {t === 'text' ? <Hash size={22} className="text-muted" /> : <Volume2 size={22} className="text-muted" />}
              <div className="flex-1">
                <div className="font-semibold capitalize">{t}</div>
                <div className="text-xs text-muted">{t === 'text' ? 'Send messages, images, GIFs, emoji, opinions, and puns' : 'Hang out together with voice and screen share'}</div>
              </div>
              <span className={cx('h-5 w-5 rounded-full border-2', type === t ? 'border-brand bg-brand' : 'border-faint')} />
            </button>
          ))}
        </div>
        <Field label="Channel name">
          <div className="relative">
            <span className="absolute top-1/2 left-3 -translate-y-1/2 text-muted">{type === 'text' ? <Hash size={16} /> : <Volume2 size={16} />}</span>
            <Input autoFocus value={name} onChange={(e) => setName(type === 'text' ? e.target.value.toLowerCase().replace(/\s/g, '-') : e.target.value)} placeholder="new-channel" className="pl-9" onKeyDown={(e) => e.key === 'Enter' && name && submit()} />
          </div>
        </Field>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button onClick={submit} loading={busy} disabled={!name.trim()}>
          Create Channel
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function EditChannelModal({ serverId, channelId }: { serverId: string; channelId: string }) {
  const channel = useStore((s) => s.servers[serverId]?.channels.find((c) => c.id === channelId));
  const [name, setName] = useState(channel?.name ?? '');
  const [topic, setTopic] = useState(channel?.topic ?? '');
  const [busy, setBusy] = useState(false);
  const { openModal, handleError } = useStore.getState();
  if (!channel) return null;
  const save = async () => {
    setBusy(true);
    try {
      await api(`/channels/${channelId}`, { method: 'PATCH', body: { name, topic } });
      close();
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={close}>
      <ModalHeader title="Edit Channel" subtitle={`#${channel.name}`} onClose={close} />
      <div className="space-y-4 px-6 pb-6">
        <Field label="Channel name">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </Field>
        {channel.type === 'text' && (
          <Field label="Channel topic" hint={`${topic.length}/1024`}>
            <textarea value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={1024} rows={3} className="w-full resize-none rounded-md bg-input p-3 text-sm outline-none focus:ring-1 focus:ring-brand" placeholder="Let everyone know how to use this channel!" />
          </Field>
        )}
      </div>
      <ModalFooter>
        <Button
          variant="danger"
          className="mr-auto"
          onClick={() =>
            openModal({
              type: 'confirm',
              title: 'Delete Channel',
              body: `Are you sure you want to delete #${channel.name}? This cannot be undone.`,
              confirmLabel: 'Delete Channel',
              danger: true,
              onConfirm: () => api(`/channels/${channelId}`, { method: 'DELETE' }),
            })
          }
        >
          Delete
        </Button>
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button onClick={save} loading={busy}>
          Save Changes
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function CreateCategoryModal({ serverId }: { serverId: string }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await api(`/servers/${serverId}/categories`, { body: { name } });
      close();
    } catch (err) {
      useStore.getState().handleError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={close}>
      <ModalHeader title="Create Category" onClose={close} />
      <div className="px-6 pb-6">
        <Field label="Category name">
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="New Category" onKeyDown={(e) => e.key === 'Enter' && name && submit()} />
        </Field>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button onClick={submit} loading={busy} disabled={!name.trim()}>
          Create Category
        </Button>
      </ModalFooter>
    </Modal>
  );
}

export function NicknameModal({ serverId }: { serverId: string }) {
  const me = useStore((s) => s.me!);
  const member = useStore((s) => s.members[serverId]?.[me.id]);
  const [nick, setNick] = useState(member?.nickname ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/servers/${serverId}/members/@me`, { method: 'PATCH', body: { nickname: nick || null } });
      close();
    } catch (err) {
      useStore.getState().handleError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={close}>
      <ModalHeader title="Edit Server Profile" subtitle="Nicknames are only visible in this server." onClose={close} />
      <div className="px-6 pb-6">
        <Field label="Nickname">
          <Input autoFocus value={nick} onChange={(e) => setNick(e.target.value)} placeholder={me.displayName} maxLength={32} onKeyDown={(e) => e.key === 'Enter' && save()} />
        </Field>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={() => setNick('')}>
          Reset
        </Button>
        <Button onClick={save} loading={busy}>
          Save
        </Button>
      </ModalFooter>
    </Modal>
  );
}

// ------------------------------------------------------------------ confirm
export function ConfirmModal({ title, body, confirmLabel = 'Confirm', danger, onConfirm }: { title: string; body: string; confirmLabel?: string; danger?: boolean; onConfirm: () => Promise<unknown> | void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal onClose={close}>
      <div className="px-6 pt-6 pb-5">
        <h2 className="text-xl font-bold">{title}</h2>
        <p className="mt-3 text-[15px] text-muted">{body}</p>
      </div>
      <ModalFooter>
        <Button variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          loading={busy}
          autoFocus
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
              close();
            } catch (err) {
              useStore.getState().handleError(err);
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

// ------------------------------------------------------------------ new DM / group
export function NewDMModal() {
  const relationships = useStore((s) => s.relationships);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const friends = Object.values(relationships).filter((r) => r.type === 'friend' && (r.user.displayName.toLowerCase().includes(q.toLowerCase()) || r.user.username.includes(q.toLowerCase())));
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= 9 ? s : [...s, id]));
  const create = async () => {
    setBusy(true);
    try {
      const dm = await api<DMChannel>('/dms', { body: { recipientIds: selected } });
      useStore.setState({ dms: { ...useStore.getState().dms, [dm.id]: dm } });
      close();
      navigate(`/channels/@me/${dm.id}`);
    } catch (err) {
      useStore.getState().handleError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal onClose={close}>
      <div className="px-5 pt-5">
        <h2 className="text-lg font-bold">Select Friends</h2>
        <p className="text-xs text-muted">You can add {9 - selected.length} more friends.</p>
        <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type the username of a friend" className="mt-3" />
      </div>
      <div className="max-h-72 overflow-y-auto px-3 py-2">
        {friends.map((f) => (
          <button key={f.userId} onClick={() => toggle(f.userId)} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 hover:bg-hover">
            <Avatar user={f.user} size={32} />
            <span className="flex-1 text-left text-sm font-medium">{f.user.displayName}</span>
            <span className="text-xs text-faint">{f.user.username}</span>
            <span className={cx('flex h-5 w-5 items-center justify-center rounded border', selected.includes(f.userId) ? 'border-brand bg-brand text-brand-contrast' : 'border-faint')}>{selected.includes(f.userId) && <Check size={14} />}</span>
          </button>
        ))}
        {friends.length === 0 && <p className="p-4 text-center text-sm text-faint">No friends found. Add friends from the Friends page first.</p>}
      </div>
      <ModalFooter>
        <Button onClick={create} loading={busy} disabled={!selected.length} className="w-full">
          {selected.length > 1 ? 'Create Group DM' : 'Create DM'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

// ------------------------------------------------------------------ quick switcher (Ctrl/Cmd+K)
export function QuickSwitcher() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const navigate = useNavigate();
  const items = useMemo(() => {
    const out: { key: string; label: string; sub: string; icon: React.ReactNode; go: () => void }[] = [];
    for (const dm of Object.values(s.dms)) {
      const other = dm.recipients.find((r) => r.id !== s.me!.id);
      out.push({ key: dm.id, label: dmName(dm, s.me!.id), sub: 'Direct Message', icon: other ? <Avatar user={other} size={20} /> : <span className="text-xs">👥</span>, go: () => navigate(`/channels/@me/${dm.id}`) });
    }
    for (const r of Object.values(s.relationships)) {
      if (r.type !== 'friend' || Object.values(s.dms).some((d) => d.type === 'dm' && d.recipients.some((x) => x.id === r.userId))) continue;
      out.push({
        key: r.userId,
        label: r.user.displayName,
        sub: 'Friend',
        icon: <Avatar user={r.user} size={20} />,
        go: async () => {
          const dm = await api<DMChannel>('/dms', { body: { recipientIds: [r.userId] } });
          useStore.setState({ dms: { ...useStore.getState().dms, [dm.id]: dm } });
          navigate(`/channels/@me/${dm.id}`);
        },
      });
    }
    for (const id of s.serverOrder) {
      const server = s.servers[id];
      if (!server) continue;
      out.push({ key: server.id, label: server.name, sub: 'Server', icon: <span className="flex h-5 w-5 items-center justify-center rounded bg-elev text-[9px] font-bold">{initials(server.name)}</span>, go: () => navigate(`/channels/${server.id}`) });
      for (const c of server.channels) {
        out.push({ key: c.id, label: c.name, sub: server.name, icon: c.type === 'voice' ? <Volume2 size={16} className="text-faint" /> : <Hash size={16} className="text-faint" />, go: () => navigate(`/channels/${server.id}/${c.id}`) });
      }
    }
    const query = q.toLowerCase().replace(/^[#@*]/, '');
    return (query ? out.filter((i) => i.label.toLowerCase().includes(query)) : out).slice(0, 12);
  }, [q, s.dms, s.servers, s.serverOrder, s.relationships]);

  const pick = (i: number) => {
    const item = items[i];
    if (!item) return;
    close();
    void item.go();
  };

  return (
    <Modal onClose={close}>
      <div className="p-4">
        <div className="relative">
          <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-faint" />
          <input
            autoFocus
            value={q}
            onChange={(e) => (setQ(e.target.value), setIdx(0))}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') (e.preventDefault(), setIdx((i) => Math.min(items.length - 1, i + 1)));
              if (e.key === 'ArrowUp') (e.preventDefault(), setIdx((i) => Math.max(0, i - 1)));
              if (e.key === 'Enter') pick(idx);
            }}
            placeholder="Where would you like to go?"
            className="h-12 w-full rounded-lg bg-rail pr-3 pl-10 text-lg outline-none placeholder:text-faint"
          />
        </div>
        <div className="mt-3 max-h-80 overflow-y-auto">
          {items.map((item, i) => (
            <button key={item.key} onMouseEnter={() => setIdx(i)} onClick={() => pick(i)} className={cx('flex w-full items-center gap-3 rounded-md px-3 py-2 text-left', i === idx ? 'bg-active' : '')}>
              {item.icon}
              <span className="flex-1 truncate font-medium">{item.label}</span>
              <span className="truncate text-xs text-faint">{item.sub}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-faint">
          Tip: press <kbd className="rounded bg-elev px-1">{modKey}+K</kbd> anywhere to open this.
        </p>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ misc
export function Lightbox({ url, name }: { url: string; name?: string }) {
  const layer = useRef<HTMLDivElement>(null);
  useEscape(layer, close);
  return (
    <div ref={layer} data-layer className="fixed inset-0 z-50 flex animate-fade flex-col items-center justify-center bg-black/85 p-6" onClick={close}>
      <img src={url} alt={name} className="max-h-[85vh] max-w-full animate-pop rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
      <a href={url} target="_blank" rel="noreferrer" className="mt-3 text-sm text-white/70 hover:text-white hover:underline" onClick={(e) => e.stopPropagation()}>
        Open original
      </a>
      <button className="absolute top-4 right-4 text-white/70 hover:text-white" aria-label="Close">
        <X size={28} />
      </button>
    </div>
  );
}

export const KEYBINDS: [string, string][] = [
  [`${modKey} + K`, 'Open the quick switcher'],
  ['Alt + ↑ / ↓', 'Previous / next channel'],
  [`${modKey} + Shift + M`, 'Toggle mute'],
  [`${modKey} + Shift + D`, 'Toggle deafen'],
  [`${modKey} + /`, 'Show keyboard shortcuts'],
  ['Esc', 'Mark channel as read / close popups'],
  ['↑ (in empty input)', 'Edit your last message'],
  ['Shift + Enter', 'New line in a message'],
  ['Shift + click Delete', 'Delete without confirmation'],
];

export function KeybindsModal() {
  return (
    <Modal onClose={close}>
      <ModalHeader title="Keyboard Shortcuts" onClose={close} />
      <div className="space-y-1 px-6 pb-6">
        {KEYBINDS.map(([k, d]) => (
          <div key={k} className="flex items-center justify-between border-b border-line py-2 text-sm last:border-0">
            <span className="text-muted">{d}</span>
            <kbd className="rounded-md border border-line bg-elev px-2 py-0.5 font-mono text-xs">{k}</kbd>
          </div>
        ))}
      </div>
    </Modal>
  );
}
