import { Hash, Pin, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { renderMarkdown, type MarkdownContext } from '../lib/markdown';
import type { Message, Server } from '../lib/types';
import { cx, formatTimestamp } from '../lib/utils';
import { useStore } from '../store/store';
import { Avatar, EmptyState, Spinner } from './ui';

function PanelShell({ title, icon, onClose, children }: { title: string; icon: React.ReactNode; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside className="fixed inset-0 z-40 flex flex-col bg-side md:static md:z-auto md:w-[400px] md:shrink-0 md:border-l md:border-line">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-4">
        {icon}
        <h2 className="flex-1 font-semibold">{title}</h2>
        <button onClick={onClose} className="text-muted hover:text-text" aria-label="Close">
          <X size={20} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-3">{children}</div>
    </aside>
  );
}

function CompactMessage({ m, md, channelName, onJump, extra }: { m: Message; md: MarkdownContext; channelName?: string; onJump: () => void; extra?: React.ReactNode }) {
  return (
    <div className="group relative mb-2 rounded-lg border border-line bg-chat p-3">
      {channelName && (
        <div className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-faint">
          <Hash size={12} /> {channelName}
        </div>
      )}
      <div className="flex gap-3">
        <Avatar user={m.author} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold">{m.author.displayName}</span>
            <span className="text-[11px] text-faint">{formatTimestamp(m.createdAt)}</span>
          </div>
          <div className="markdown line-clamp-6 whitespace-pre-wrap break-words text-sm">{renderMarkdown(m.content, md)}</div>
          {m.attachments.length > 0 && <div className="mt-1 text-xs text-faint">📎 {m.attachments.map((a) => a.filename).join(', ')}</div>}
        </div>
      </div>
      <div className="absolute top-2 right-2 hidden gap-1 group-hover:flex">
        {extra}
        <button onClick={onJump} className="rounded bg-elev px-2 py-0.5 text-xs font-semibold text-muted hover:text-text">
          Jump
        </button>
      </div>
    </div>
  );
}

export function PinsPanel({ channelId, server, md }: { channelId: string; server?: Server; md: MarkdownContext }) {
  const [pins, setPins] = useState<Message[] | null>(null);
  const { setRightPanel, jumpToMessage, handleError } = useStore.getState();
  // Re-fetch when pin state changes in the loaded list.
  const pinnedKey = useStore((s) => (s.messages[channelId]?.list ?? []).filter((m) => m.pinned).map((m) => m.id).join(','));
  useEffect(() => {
    api<Message[]>(`/channels/${channelId}/pins`).then(setPins, handleError);
  }, [channelId, pinnedKey]);
  void server;
  return (
    <PanelShell title="Pinned Messages" icon={<Pin size={18} className="text-muted" />} onClose={() => setRightPanel(null)}>
      {!pins ? (
        <div className="flex justify-center p-6">
          <Spinner />
        </div>
      ) : pins.length === 0 ? (
        <EmptyState icon={<Pin size={40} />} title="No pins yet" body="Pin important messages so they're easy to find later." />
      ) : (
        pins.map((m) => (
          <CompactMessage
            key={m.id}
            m={m}
            md={md}
            onJump={() => jumpToMessage(channelId, m.id).catch(handleError)}
            extra={
              <button
                onClick={() => api(`/messages/${m.id}/pin`, { method: 'DELETE' }).then(() => setPins((p) => p?.filter((x) => x.id !== m.id) ?? null), handleError)}
                className="rounded bg-elev px-2 py-0.5 text-xs font-semibold text-muted hover:text-danger"
              >
                Unpin
              </button>
            }
          />
        ))
      )}
    </PanelShell>
  );
}

export function SearchPanel({ server, md }: { server: Server; md: MarkdownContext }) {
  const query = useStore((s) => s.searchQuery);
  const [q, setQ] = useState(query);
  const [has, setHas] = useState<'' | 'file' | 'image' | 'link'>('');
  const [results, setResults] = useState<{ total: number; results: Message[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { setRightPanel, jumpToMessage, handleError } = useStore.getState();

  useEffect(() => setQ(query), [query]);

  useEffect(() => {
    if (!q.trim() && !has) {
      setResults(null);
      return;
    }
    setLoading(true);
    const t = setTimeout(() => {
      const params = new URLSearchParams({ q: q.trim() });
      if (has) params.set('has', has);
      api<{ total: number; results: Message[] }>(`/servers/${server.id}/search?${params}`)
        .then(setResults, handleError)
        .finally(() => setLoading(false));
    }, 300);
    return () => clearTimeout(t);
  }, [q, has, server.id]);

  return (
    <PanelShell title="Search" icon={<Search size={18} className="text-muted" />} onClose={() => setRightPanel(null)}>
      <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${server.name}`} className="mb-2 h-9 w-full rounded-md bg-input px-3 text-sm outline-none placeholder:text-faint" />
      <div className="mb-3 flex gap-1.5">
        {(['', 'file', 'image', 'link'] as const).map((h) => (
          <button key={h} onClick={() => setHas(h)} className={cx('rounded-full px-2.5 py-0.5 text-xs font-semibold', has === h ? 'bg-brand text-brand-contrast' : 'bg-elev text-muted hover:text-text')}>
            {h ? `has: ${h}` : 'All'}
          </button>
        ))}
      </div>
      {loading && (
        <div className="flex justify-center p-4">
          <Spinner />
        </div>
      )}
      {!loading && results && (
        <>
          <div className="mb-2 text-xs font-bold uppercase text-faint">
            {results.total} result{results.total === 1 ? '' : 's'}
          </div>
          {results.results.map((m) => (
            <CompactMessage
              key={m.id}
              m={m}
              md={md}
              channelName={server.channels.find((c) => c.id === m.channelId)?.name}
              onJump={async () => {
                navigate(`/channels/${server.id}/${m.channelId}`);
                await jumpToMessage(m.channelId, m.id).catch(handleError);
              }}
            />
          ))}
          {results.total === 0 && <EmptyState icon={<Search size={40} />} title="No results" body="Try different words or remove filters." />}
        </>
      )}
    </PanelShell>
  );
}
