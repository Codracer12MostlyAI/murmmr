import { TIER_LIMITS, formatBytes } from '@shared/constants';
import { FileText, Gift, Hash, PlusCircle, Smile, X } from 'lucide-react';
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { toWire, type ComposeContext } from '../lib/compose';
import { searchEmoji } from '../lib/emoji';
import { getSocket } from '../lib/socket';
import type { Message, Server } from '../lib/types';
import { cx, fileSize } from '../lib/utils';
import { useStore } from '../store/store';
import { EmojiPicker } from './EmojiPicker';
import { Avatar } from './ui';

export interface MessageInputHandle {
  addFiles(files: File[]): void;
  focus(): void;
}

interface Props {
  channelId: string;
  placeholder: string;
  server?: Server;
  compose: ComposeContext;
  replyTo: Message | null;
  clearReply: () => void;
  disabledReason?: string;
  canAttach: boolean;
  onEditLast: () => void;
  ref?: Ref<MessageInputHandle>;
}

type Suggestion = { key: string; label: string; sub?: string; insert: string; icon?: React.ReactNode };

export function MessageInput({ channelId, placeholder, server, compose, replyTo, clearReply, disabledReason, canAttach, onEditLast, ref }: Props) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [picker, setPicker] = useState<'emoji' | null>(null);
  const [suggestIndex, setSuggestIndex] = useState(0);
  const [caret, setCaret] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  // Caret position to restore after a programmatic text change (autocomplete, emoji picker).
  const pendingCaret = useRef<number | null>(null);
  const me = useStore((s) => s.me!);
  const { sendMessage, openUpsell, openModal } = useStore.getState();
  const limits = TIER_LIMITS[me.premiumTier];
  const uploadLimit = Math.max(limits.uploadBytes, server?.perks.uploadBytes ?? 0);

  // Keep a draft per channel.
  const drafts = useRef<Record<string, string>>({});
  useEffect(() => {
    setText(drafts.current[channelId] ?? '');
    setFiles([]);
    area.current?.focus();
  }, [channelId]);
  useEffect(() => {
    drafts.current[channelId] = text;
  }, [text, channelId]);

  useEffect(() => {
    if (replyTo) area.current?.focus();
  }, [replyTo]);

  const addFiles = (incoming: File[]) => {
    if (!canAttach) return;
    const tooBig = incoming.find((f) => f.size > uploadLimit);
    if (tooBig) {
      openUpsell({ code: 'UPLOAD_TOO_LARGE', limit: uploadLimit, message: `${tooBig.name} is ${fileSize(tooBig.size)}. Your limit here is ${formatBytes(uploadLimit)}.` });
      return;
    }
    setFiles((f) => [...f, ...incoming].slice(0, 10));
  };

  useImperativeHandle(ref, () => ({ addFiles, focus: () => area.current?.focus() }));

  // Autosize, and restore the caret after programmatic edits.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.min(el.scrollHeight, 300)}px`;
    if (pendingCaret.current !== null) {
      const pos = pendingCaret.current;
      pendingCaret.current = null;
      el.focus();
      el.setSelectionRange(pos, pos);
      setCaret(pos);
    }
  }, [text]);

  // ------------------------------------------------------------ autocomplete
  const trigger = useMemo(() => {
    const before = text.slice(0, caret);
    const m = before.match(/(^|\s)([@#:])([\w.\-]*)$/);
    if (!m) return null;
    if (m[2] === ':' && m[3].length < 2) return null;
    return { char: m[2], query: m[3].toLowerCase(), start: before.length - m[3].length - 1 };
  }, [text, caret]);

  const suggestions: Suggestion[] = useMemo(() => {
    if (!trigger) return [];
    const q = trigger.query;
    if (trigger.char === '@') {
      const users = compose.users
        .filter((u) => u.username.includes(q) || u.displayName.toLowerCase().includes(q) || (compose.members?.[u.id]?.nickname ?? '').toLowerCase().includes(q))
        .slice(0, 8)
        .map((u) => ({ key: u.id, label: compose.members?.[u.id]?.nickname || u.displayName, sub: u.username, insert: `@${u.username} `, icon: <Avatar user={u} size={22} /> }));
      const roles = compose.roles
        .filter((r) => !r.isDefault && r.name.toLowerCase().includes(q))
        .slice(0, 4)
        .map((r) => ({ key: r.id, label: `@${r.name}`, sub: 'Notify everyone with this role', insert: `@${r.name} `, icon: <span className="h-3 w-3 rounded-full" style={{ background: r.color }} /> }));
      const special = server
        ? ['everyone', 'here'].filter((s) => s.startsWith(q)).map((s) => ({ key: s, label: `@${s}`, sub: s === 'everyone' ? 'Notify everyone in this server' : 'Notify everyone online', insert: `@${s} ` }))
        : [];
      return [...users, ...roles, ...special];
    }
    if (trigger.char === '#') {
      return compose.channels
        .filter((c) => c.type === 'text' && c.name.includes(q))
        .slice(0, 8)
        .map((c) => ({ key: c.id, label: c.name, insert: `#${c.name} `, icon: <Hash size={16} className="text-faint" /> }));
    }
    const custom = compose.emojis
      .filter((e) => e.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map((e) => ({ key: e.id, label: `:${e.name}:`, insert: `:${e.name}: `, icon: <img src={e.url} alt="" className="h-5 w-5 object-contain" /> }));
    const unicode = searchEmoji(q, 8).map((e) => ({ key: e.char, label: `:${e.name}:`, insert: `${e.char} `, icon: <span className="text-lg leading-none">{e.char}</span> }));
    return [...custom, ...unicode];
  }, [trigger, compose, server]);

  useEffect(() => setSuggestIndex(0), [trigger?.query, trigger?.char]);

  const applySuggestion = (s: Suggestion) => {
    if (!trigger) return;
    const next = text.slice(0, trigger.start) + s.insert + text.slice(caret);
    pendingCaret.current = trigger.start + s.insert.length;
    setText(next);
  };

  // ------------------------------------------------------------ send
  const send = async () => {
    const raw = text.trim();
    if (!raw && files.length === 0) return;
    const content = toWire(raw, compose);
    if (content.length > limits.messageLength) {
      openUpsell({ code: 'MESSAGE_TOO_LONG', limit: limits.messageLength, message: `Your message is ${content.length} characters. The limit is ${limits.messageLength}.` });
      return;
    }
    const toSend = files;
    setText('');
    setFiles([]);
    drafts.current[channelId] = '';
    const reply = replyTo?.id ?? null;
    clearReply();
    if (toSend.length) setProgress(0);
    await sendMessage(channelId, content, { replyToId: reply, files: toSend, onProgress: setProgress });
    setProgress(null);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setSuggestIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') {
        e.preventDefault();
        applySuggestion(suggestions[suggestIndex]);
        return;
      }
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    } else if (e.key === 'ArrowUp' && !text) {
      e.preventDefault();
      onEditLast();
    } else if (e.key === 'Escape' && replyTo) {
      clearReply();
    }
  };

  const onChange = (value: string) => {
    setText(value);
    setCaret(area.current?.selectionStart ?? value.length);
    if (value && Date.now() - lastTyping.current > 3000) {
      lastTyping.current = Date.now();
      getSocket()?.emit('typing:start', { channelId });
    }
  };

  const insertAtCaret = (s: string) => {
    const el = area.current;
    const pos = el?.selectionStart ?? text.length;
    pendingCaret.current = pos + s.length;
    setText(text.slice(0, pos) + s + text.slice(pos));
  };

  if (disabledReason) {
    return (
      <div className="px-4 pb-6">
        <div className="rounded-xl border border-line bg-input px-4 py-3 text-sm text-faint">{disabledReason}</div>
      </div>
    );
  }

  const nearLimit = text.length > limits.messageLength - 200;

  return (
    <div className="relative px-4 pb-6">
      {suggestions.length > 0 && (
        <div className="absolute right-4 bottom-full left-4 mb-1 animate-slide-up overflow-hidden rounded-lg border border-line bg-float py-1.5 shadow-float">
          <div className="px-3 pb-1 text-[11px] font-bold uppercase text-faint">{trigger?.char === '@' ? 'Members' : trigger?.char === '#' ? 'Text Channels' : 'Emoji matching'}</div>
          {suggestions.map((s, i) => (
            <button
              key={s.key}
              onMouseDown={(e) => {
                e.preventDefault();
                applySuggestion(s);
              }}
              onMouseEnter={() => setSuggestIndex(i)}
              className={cx('flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm', i === suggestIndex ? 'bg-active' : '')}
            >
              {s.icon}
              <span className="font-medium">{s.label}</span>
              {s.sub && <span className="truncate text-xs text-faint">{s.sub}</span>}
            </button>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-line bg-input transition focus-within:border-brand/50 focus-within:shadow-[0_0_0_3px_var(--brand-soft)]">
        {replyTo && (
          <div className="flex items-center justify-between bg-elev px-4 py-2 text-sm text-muted">
            <span>
              Replying to <span className="font-semibold text-text">{replyTo.author.displayName}</span>
            </span>
            <button onClick={clearReply} className="hover:text-text" aria-label="Cancel reply">
              <X size={16} />
            </button>
          </div>
        )}
        {files.length > 0 && (
          <div className="flex gap-3 overflow-x-auto border-b border-line p-3">
            {files.map((f, i) => (
              <div key={i} className="relative flex w-40 shrink-0 flex-col rounded-md bg-elev p-2">
                {f.type.startsWith('image/') ? <img src={URL.createObjectURL(f)} alt="" className="h-28 w-full rounded object-cover" /> : <FileText size={56} className="mx-auto my-4 text-brand" />}
                <div className="mt-1 truncate text-xs">{f.name}</div>
                <div className="text-[11px] text-faint">{fileSize(f.size)}</div>
                <button onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute -top-2 -right-2 rounded-full bg-danger p-1 text-white shadow" aria-label="Remove file">
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        {progress !== null && (
          <div className="h-1 bg-elev">
            <div className="h-full bg-brand transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
        <div className="flex items-start gap-1 px-2">
          {canAttach && (
            <button onClick={() => fileInput.current?.click()} className="mt-2 rounded-full p-1.5 text-muted transition hover:text-text" title={`Upload a file (up to ${formatBytes(uploadLimit)})`} aria-label="Upload a file">
              <PlusCircle size={22} />
            </button>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <textarea
            ref={area}
            value={text}
            rows={1}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onClick={(e) => setCaret(e.currentTarget.selectionStart)}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
            onPaste={(e) => {
              const pasted = [...e.clipboardData.files];
              if (pasted.length) {
                e.preventDefault();
                addFiles(pasted);
              }
            }}
            placeholder={placeholder}
            className="max-h-[300px] min-h-[44px] flex-1 resize-none bg-transparent py-[11px] text-[15px] leading-[1.375rem] outline-none placeholder:text-faint"
          />
          <div className="mt-2 flex items-center gap-0.5">
            <button onClick={() => openModal({ type: 'gift', channelId })} className="rounded p-1.5 text-muted transition hover:text-[#ff6fb1]" title="Send a gift" aria-label="Send a gift">
              <Gift size={21} />
            </button>
            <button onClick={() => setPicker(picker ? null : 'emoji')} className="rounded p-1.5 text-muted transition hover:scale-110 hover:text-warning" title="Emoji & stickers" aria-label="Emoji">
              <Smile size={21} />
            </button>
          </div>
        </div>
      </div>
      {nearLimit && (
        <div className={cx('absolute right-6 bottom-1 text-xs font-semibold', text.length > limits.messageLength ? 'text-danger' : 'text-faint')}>
          {limits.messageLength - text.length}
        </div>
      )}

      {picker && (
        <>
          <div className="fixed inset-0 z-30" onMouseDown={() => setPicker(null)} />
          <div className="absolute right-4 bottom-full z-40 mb-2">
            <EmojiPicker
              serverId={server?.id ?? null}
              onPick={(e) => {
                insertAtCaret(e.kind === 'unicode' ? e.char : `:${e.emoji.name}: `);
                if (e.kind === 'custom') compose.emojis.some((x) => x.id === e.emoji.id) || compose.emojis.push(e.emoji);
              }}
              onSticker={async (s) => {
                setPicker(null);
                await sendMessage(channelId, '', { stickerId: s.id, replyToId: replyTo?.id });
                clearReply();
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
