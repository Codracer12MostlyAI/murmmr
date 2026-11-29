import { TIER_LIMITS } from '@shared/constants';
import { Clock, Lock, Search, Sparkles } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { EMOJI_CATEGORIES, searchEmoji } from '../lib/emoji';
import type { CustomEmoji, Sticker } from '../lib/types';
import { cx, initials, readLocal, writeLocal } from '../lib/utils';
import { useStore } from '../store/store';

export type PickedEmoji = { kind: 'unicode'; char: string } | { kind: 'custom'; emoji: CustomEmoji };

const RECENT_KEY = 'murmur.recentEmoji';

export function rememberEmoji(value: string) {
  const recent = readLocal<string[]>(RECENT_KEY, []).filter((e) => e !== value);
  writeLocal(RECENT_KEY, [value, ...recent].slice(0, 24));
}

interface Props {
  serverId: string | null;
  onPick: (e: PickedEmoji, opts: { super: boolean }) => void;
  onSticker?: (s: Sticker) => void;
  allowSuper?: boolean;
  className?: string;
}

export function EmojiPicker({ serverId, onPick, onSticker, allowSuper, className }: Props) {
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'emoji' | 'stickers'>('emoji');
  const [superMode, setSuperMode] = useState(false);
  const servers = useStore((s) => s.serverOrder.map((id) => s.servers[id]).filter(Boolean));
  const tier = useStore((s) => s.me!.premiumTier);
  const openUpsell = useStore((s) => s.openUpsell);
  const everywhere = TIER_LIMITS[tier].emojiEverywhere;
  const canSuper = TIER_LIMITS[tier].superReactions;
  const scroller = useRef<HTMLDivElement>(null);

  // Current server's emoji first.
  const orderedServers = useMemo(() => [...servers].sort((a, b) => (a.id === serverId ? -1 : b.id === serverId ? 1 : 0)), [servers, serverId]);
  const customById = useMemo(() => new Map(servers.flatMap((s) => s.emojis.map((e) => [e.id, e] as const))), [servers]);
  const recent = readLocal<string[]>(RECENT_KEY, []);

  const locked = (e: CustomEmoji | Sticker) => e.serverId !== serverId && !everywhere;
  const pickCustom = (e: CustomEmoji) => {
    if (locked(e)) return openUpsell({ code: 'PREMIUM_EMOJI' });
    rememberEmoji(`${e.name}:${e.id}`);
    onPick({ kind: 'custom', emoji: e }, { super: superMode });
  };
  const pickUnicode = (char: string) => {
    rememberEmoji(char);
    onPick({ kind: 'unicode', char }, { super: superMode });
  };

  const q = query.trim().toLowerCase();
  const customMatches = q ? servers.flatMap((s) => s.emojis).filter((e) => e.name.toLowerCase().includes(q)) : [];
  const unicodeMatches = q ? searchEmoji(q, 80) : [];

  const jump = (id: string) => scroller.current?.querySelector(`[data-section="${id}"]`)?.scrollIntoView({ block: 'start' });

  const cell = 'flex h-10 w-10 items-center justify-center rounded-md text-[26px] leading-none transition hover:bg-hover';

  return (
    <div className={cx('flex h-[420px] w-[352px] max-w-[calc(100vw-24px)] animate-pop flex-col overflow-hidden rounded-xl border border-line bg-float shadow-float', className)} onMouseDown={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-2 border-b border-line p-2">
        {onSticker && (
          <div className="flex rounded-md bg-rail p-0.5 text-xs font-semibold">
            {(['emoji', 'stickers'] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)} className={cx('rounded px-2 py-1 capitalize', tab === t ? 'bg-active text-text' : 'text-muted')}>
                {t}
              </button>
            ))}
          </div>
        )}
        <div className="relative flex-1">
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tab === 'emoji' ? 'Find the perfect emoji' : 'Find a sticker'} className="h-8 w-full rounded-md bg-rail pr-8 pl-2 text-sm outline-none placeholder:text-faint" />
          <Search size={15} className="absolute top-1/2 right-2 -translate-y-1/2 text-faint" />
        </div>
        {allowSuper && (
          <button
            title="Super Reaction (Chorus)"
            onClick={() => (canSuper ? setSuperMode(!superMode) : openUpsell({ code: 'PREMIUM_REQUIRED', perk: 'superReactions' }))}
            className={cx('flex h-8 items-center gap-1 rounded-md px-2 text-xs font-bold transition', superMode ? 'chorus-gradient text-white' : 'bg-rail text-muted hover:text-text')}
          >
            <Sparkles size={14} /> Super
          </button>
        )}
      </div>

      {tab === 'stickers' && onSticker ? (
        <div className="flex-1 overflow-y-auto p-2">
          {orderedServers
            .filter((s) => s.stickers.length)
            .map((s) => (
              <div key={s.id} className="mb-3">
                <div className="mb-1 px-1 text-xs font-bold uppercase text-faint">{s.name}</div>
                <div className="grid grid-cols-3 gap-1">
                  {s.stickers
                    .filter((st) => !q || st.name.toLowerCase().includes(q))
                    .map((st) => (
                      <button key={st.id} onClick={() => (locked(st) ? openUpsell({ code: 'PREMIUM_EMOJI' }) : onSticker(st))} className="relative rounded-lg p-2 hover:bg-hover" title={st.name}>
                        <img src={st.url} alt={st.name} className={cx('mx-auto h-20 w-20 object-contain', locked(st) && 'opacity-40 grayscale')} />
                        {locked(st) && <Lock size={14} className="absolute top-2 right-2 text-muted" />}
                      </button>
                    ))}
                </div>
              </div>
            ))}
          {orderedServers.every((s) => !s.stickers.length) && <p className="p-6 text-center text-sm text-faint">No stickers yet. Servers can upload them in Server Settings.</p>}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1">
          {!q && (
            <div className="no-scrollbar flex w-11 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-line bg-rail/50 py-2">
              {recent.length > 0 && (
                <button onClick={() => jump('recent')} className="rounded p-1 text-muted hover:text-text" title="Recent">
                  <Clock size={18} />
                </button>
              )}
              {orderedServers
                .filter((s) => s.emojis.length)
                .map((s) => (
                  <button key={s.id} onClick={() => jump(s.id)} title={s.name} className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-side text-[10px] font-bold">
                    {s.iconUrl ? <img src={s.iconUrl} alt="" className="h-full w-full object-cover" /> : initials(s.name)}
                  </button>
                ))}
              {EMOJI_CATEGORIES.map((c) => (
                <button key={c.name} onClick={() => jump(c.name)} title={c.name} className="rounded p-1 text-lg grayscale transition hover:grayscale-0">
                  {c.icon}
                </button>
              ))}
            </div>
          )}
          <div ref={scroller} className="flex-1 overflow-y-auto p-2">
            {q ? (
              <div className="flex flex-wrap">
                {customMatches.map((e) => (
                  <button key={e.id} onClick={() => pickCustom(e)} className={cx(cell, 'relative')} title={`:${e.name}:`}>
                    <img src={e.url} alt={e.name} className={cx('h-8 w-8 object-contain', locked(e) && 'opacity-40 grayscale')} />
                    {locked(e) && <Lock size={10} className="absolute right-0.5 bottom-0.5 text-muted" />}
                  </button>
                ))}
                {unicodeMatches.map((e) => (
                  <button key={e.char} onClick={() => pickUnicode(e.char)} className={cell} title={`:${e.name}:`}>
                    {e.char}
                  </button>
                ))}
                {customMatches.length + unicodeMatches.length === 0 && <p className="w-full p-6 text-center text-sm text-faint">No emoji found</p>}
              </div>
            ) : (
              <>
                {recent.length > 0 && (
                  <section data-section="recent">
                    <h4 className="sticky top-0 z-10 bg-float py-1 text-xs font-bold uppercase text-faint">Frequently used</h4>
                    <div className="flex flex-wrap">
                      {recent.map((r) => {
                        const custom = r.includes(':') ? customById.get(r.split(':')[1]) : null;
                        if (r.includes(':') && !custom) return null;
                        return custom ? (
                          <button key={r} onClick={() => pickCustom(custom)} className={cell} title={`:${custom.name}:`}>
                            <img src={custom.url} alt="" className={cx('h-8 w-8 object-contain', locked(custom) && 'opacity-40 grayscale')} />
                          </button>
                        ) : (
                          <button key={r} onClick={() => pickUnicode(r)} className={cell}>
                            {r}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}
                {orderedServers
                  .filter((s) => s.emojis.length)
                  .map((s) => (
                    <section key={s.id} data-section={s.id}>
                      <h4 className="sticky top-0 z-10 flex items-center gap-1 bg-float py-1 text-xs font-bold uppercase text-faint">
                        {s.name}
                        {s.id !== serverId && !everywhere && <Lock size={11} />}
                      </h4>
                      <div className="flex flex-wrap">
                        {s.emojis.map((e) => (
                          <button key={e.id} onClick={() => pickCustom(e)} className={cx(cell, 'relative')} title={`:${e.name}:`}>
                            <img src={e.url} alt={e.name} className={cx('h-8 w-8 object-contain', locked(e) && 'opacity-40 grayscale')} />
                          </button>
                        ))}
                      </div>
                    </section>
                  ))}
                {EMOJI_CATEGORIES.map((c) => (
                  <section key={c.name} data-section={c.name}>
                    <h4 className="sticky top-0 z-10 bg-float py-1 text-xs font-bold uppercase text-faint">{c.name}</h4>
                    <div className="flex flex-wrap">
                      {c.emojis.map((e) => (
                        <button key={e.char} onClick={() => pickUnicode(e.char)} className={cell} title={`:${e.name}:`}>
                          {e.char}
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
