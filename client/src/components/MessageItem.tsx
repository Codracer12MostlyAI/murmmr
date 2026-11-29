import { Permissions } from '@shared/constants';
import { AlertCircle, ArrowRight, CornerUpLeft, Download, FileText, Gift, Pencil, Pin, PinOff, RotateCcw, SmilePlus, Trash2, Users } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';
import { toEditable, toWire, type ComposeContext } from '../lib/compose';
import { QUICK_REACTIONS, customEmojiUrl, isCustomReaction } from '../lib/emoji';
import { isJumbo, renderMarkdown, type MarkdownContext } from '../lib/markdown';
import type { Attachment, Embed, Member, Message, Server } from '../lib/types';
import { can, cx, displayNameIn, fileSize, formatTime, formatTimestamp, memberColor } from '../lib/utils';
import { useStore } from '../store/store';
import { EmojiPicker } from './EmojiPicker';
import { Avatar, BoostBadge, Button, PremiumBadge, Tooltip } from './ui';

interface Props {
  message: Message;
  grouped: boolean;
  server?: Server;
  members?: Record<string, Member>;
  md: MarkdownContext;
  compose: ComposeContext;
  editing: boolean;
  setEditing: (id: string | null) => void;
  onReply: (m: Message) => void;
  highlighted: boolean;
}

// ------------------------------------------------------------------ attachments & embeds
function AttachmentView({ a }: { a: Attachment }) {
  const openModal = useStore((s) => s.openModal);
  if (a.contentType.startsWith('image/') && a.url) {
    const ratio = a.width && a.height ? a.width / a.height : undefined;
    const w = a.width ? Math.min(a.width, 400) : undefined;
    return (
      <button onClick={() => openModal({ type: 'lightbox', url: a.url, name: a.filename })} className="block max-w-full overflow-hidden rounded-lg">
        <img src={a.url} alt={a.filename} loading="lazy" className="max-h-[350px] max-w-full rounded-lg object-contain" style={{ width: w, aspectRatio: ratio }} />
      </button>
    );
  }
  if (a.contentType.startsWith('video/') && a.url) return <video src={a.url} controls className="max-h-[350px] max-w-full rounded-lg" preload="metadata" />;
  if (a.contentType.startsWith('audio/') && a.url) return <audio src={a.url} controls className="w-full max-w-sm" />;
  return (
    <div className="flex w-full max-w-sm items-center gap-3 rounded-lg border border-line bg-elev p-3">
      <FileText size={30} className="shrink-0 text-brand" />
      <div className="min-w-0 flex-1">
        <a href={a.url || undefined} target="_blank" rel="noreferrer" className="block truncate text-sm font-medium text-[#3b9eff] hover:underline">
          {a.filename}
        </a>
        <div className="text-xs text-faint">{fileSize(a.size)}</div>
      </div>
      {a.url && (
        <a href={a.url} download={a.filename} className="text-muted hover:text-text" title="Download">
          <Download size={18} />
        </a>
      )}
    </div>
  );
}

function EmbedView({ e }: { e: Embed }) {
  return (
    <div className="mt-1 grid max-w-md grid-cols-[1fr_auto] gap-3 rounded-md border-l-4 bg-elev p-3" style={{ borderColor: e.color ?? 'var(--brand)' }}>
      <div className="min-w-0">
        {e.siteName && <div className="mb-1 text-xs text-faint">{e.siteName}</div>}
        <a href={e.url} target="_blank" rel="noreferrer noopener" className="font-semibold text-[#3b9eff] hover:underline">
          {e.title}
        </a>
        {e.description && <p className="mt-1 line-clamp-3 text-sm text-muted">{e.description}</p>}
      </div>
      {e.image && <img src={e.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-20 w-20 rounded object-cover" />}
    </div>
  );
}

function InviteEmbed({ code }: { code: string }) {
  const [data, setData] = useState<{ server: { id: string; name: string; iconUrl: string | null }; memberCount: number; alreadyMember: boolean } | null | false>(null);
  const navigate = useNavigate();
  const handleError = useStore((s) => s.handleError);
  useEffect(() => {
    api<NonNullable<typeof data>>(`/invites/${code}`).then(setData, () => setData(false));
  }, [code]);
  if (data === null) return null;
  return (
    <div className="mt-1 w-full max-w-sm rounded-lg bg-elev p-4">
      <div className="mb-2 text-xs font-bold uppercase text-muted">{data ? "You've been invited to join a server" : 'Invite invalid'}</div>
      {data ? (
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-2xl bg-side font-bold">{data.server.iconUrl ? <img src={data.server.iconUrl} alt="" className="h-full w-full object-cover" /> : data.server.name[0]}</div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">{data.server.name}</div>
            <div className="flex items-center gap-1 text-xs text-muted">
              <Users size={12} /> {data.memberCount} members
            </div>
          </div>
          <Button
            variant={data.alreadyMember ? 'secondary' : 'primary'}
            onClick={async () => {
              if (!data.alreadyMember) await api(`/invites/${code}`, { method: 'POST' }).catch(handleError);
              navigate(`/channels/${data.server.id}`);
            }}
          >
            {data.alreadyMember ? 'Joined' : 'Join'}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-faint">This invite may be expired, or you might not have permission to join.</p>
      )}
    </div>
  );
}

export function GiftEmbed({ code }: { code: string }) {
  const [gift, setGift] = useState<{ tier: string; months: number; status: string; isMine: boolean; purchaser: { displayName: string }; redeemedBy: { displayName: string } | null } | null | false>(null);
  const [busy, setBusy] = useState(false);
  const { handleError, toast } = useStore.getState();
  const load = () => api<NonNullable<typeof gift>>(`/billing/gifts/${code}`).then(setGift, () => setGift(false));
  useEffect(() => {
    void load();
  }, [code]);
  if (gift === null) return null;
  const tierName = gift && gift.tier === 'premium' ? 'Chorus' : 'Chorus Basic';
  return (
    <div className="mt-1 w-full max-w-sm overflow-hidden rounded-xl bg-elev">
      <div className="chorus-gradient chorus-shine flex items-center gap-3 p-4 text-white">
        <Gift size={34} />
        <div>
          <div className="text-xs font-bold uppercase opacity-90">{gift ? (gift.isMine ? 'You sent a gift' : "You've been gifted") : 'Gift'}</div>
          <div className="text-lg font-extrabold">{gift ? `${tierName} · ${gift.months} month` : 'Unknown gift'}</div>
        </div>
      </div>
      <div className="flex items-center justify-between gap-3 p-3 text-sm">
        {gift ? (
          <>
            <span className="text-muted">{gift.status === 'redeemed' ? `Claimed by ${gift.redeemedBy?.displayName ?? 'someone'}` : gift.isMine ? 'Waiting to be claimed' : `From ${gift.purchaser.displayName}`}</span>
            {gift.status !== 'redeemed' && !gift.isMine && (
              <Button
                variant="chorus"
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api(`/billing/gifts/${code}/redeem`, { method: 'POST' });
                    toast(`${tierName} activated — enjoy! ✨`, 'success');
                    await load();
                  } catch (err) {
                    handleError(err);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Claim
              </Button>
            )}
          </>
        ) : (
          <span className="text-faint">This gift link is invalid.</span>
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ reactions
function ReactionPill({ message, emoji, userIds, superUserIds }: { message: Message; emoji: string; userIds: string[]; superUserIds: string[] }) {
  const meId = useStore((s) => s.me!.id);
  const users = useStore((s) => s.users);
  const toggleReaction = useStore((s) => s.toggleReaction);
  const mine = userIds.includes(meId);
  const isSuper = superUserIds.length > 0;
  const [burst, setBurst] = useState(false);
  const prevSuper = useRef(superUserIds.length);
  useEffect(() => {
    if (superUserIds.length > prevSuper.current) {
      setBurst(true);
      const t = setTimeout(() => setBurst(false), 900);
      return () => clearTimeout(t);
    }
    prevSuper.current = superUserIds.length;
  }, [superUserIds.length]);
  const names = userIds.slice(0, 5).map((id) => users[id]?.displayName ?? 'someone');
  const label = `${names.join(', ')}${userIds.length > 5 ? ` and ${userIds.length - 5} more` : ''} reacted with ${isCustomReaction(emoji) ? `:${emoji.split(':')[0]}:` : emoji}`;
  return (
    <Tooltip label={<span className="block max-w-xs whitespace-normal text-xs">{label}</span>}>
      <button
        onClick={() => toggleReaction(message, emoji)}
        className={cx(
          'relative flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-sm transition active:scale-95',
          mine ? 'border-brand bg-brand-soft text-brand' : 'border-transparent bg-elev text-muted hover:border-line',
          isSuper && 'super-reaction chorus-ring',
        )}
      >
        {burst && <span className="super-burst" />}
        <span className="super-emoji">{isCustomReaction(emoji) ? <img src={customEmojiUrl(emoji.split(':')[1])} alt="" className="h-[18px] w-[18px] object-contain" /> : emoji}</span>
        <span className="font-semibold tabular-nums">{userIds.length}</span>
      </button>
    </Tooltip>
  );
}

// ------------------------------------------------------------------ main
function MessageItemInner({ message, grouped, server, members, md, compose, editing, setEditing, onReply, highlighted }: Props) {
  const meId = useStore((s) => s.me!.id);
  const author = useStore((s) => s.users[message.author.id]) ?? message.author;
  const { openModal, handleError, retryMessage, discardMessage, toggleReaction, jumpToMessage } = useStore.getState();
  const [picker, setPicker] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState('');
  const rowRef = useRef<HTMLDivElement>(null);
  const member = members?.[author.id];
  const nameColor = server ? memberColor(member, server.roles) : undefined;
  const isMine = author.id === meId;
  const canManage = server ? can(server, Permissions.MANAGE_MESSAGES) : true;
  const mentioned = message.mentions.includes(meId) || message.mentionEveryone || (!!member && message.mentionRoles.some((r) => members?.[meId]?.roleIds.includes(r)));
  const boosting = server?.boosterIds.includes(author.id);

  useEffect(() => {
    if (editing) setDraft(toEditable(message.content, compose));
  }, [editing]);

  useEffect(() => {
    if (highlighted) rowRef.current?.scrollIntoView({ block: 'center' });
  }, [highlighted]);

  const saveEdit = async () => {
    const content = toWire(draft.trim(), compose);
    setEditing(null);
    if (content === message.content) return;
    if (!content && !message.attachments.length) return confirmDelete();
    try {
      await api(`/messages/${message.id}`, { method: 'PATCH', body: { content } });
    } catch (err) {
      handleError(err);
    }
  };

  const confirmDelete = (immediate = false) => {
    const run = () => api(`/messages/${message.id}`, { method: 'DELETE' }).catch(handleError);
    if (immediate) return void run();
    openModal({ type: 'confirm', title: 'Delete Message', body: 'Are you sure you want to delete this message? (Tip: hold Shift while clicking delete to skip this.)', confirmLabel: 'Delete', danger: true, onConfirm: run });
  };

  const togglePin = () => api(`/messages/${message.id}/pin`, { method: message.pinned ? 'DELETE' : 'PUT' }).catch(handleError);

  if (message.type === 'system') {
    return (
      <div className="group flex items-center gap-4 px-4 py-1.5 hover:bg-hover/50">
        <div className="flex w-10 shrink-0 justify-center text-success">{message.content.includes('pinned') ? <Pin size={16} className="text-muted" /> : <ArrowRight size={16} />}</div>
        <div className="min-w-0 flex-1 text-sm text-muted">
          {message.content} <span className="text-xs text-faint">{formatTimestamp(message.createdAt)}</span>
        </div>
      </div>
    );
  }

  const contentLinks = message.content;
  const inviteCodes = [...contentLinks.matchAll(/\/invite\/([A-Za-z0-9-]{3,32})/g)].map((m) => m[1]).slice(0, 2);
  const giftCodes = [...contentLinks.matchAll(/\/gift\/([A-Za-z0-9]{16})/g)].map((m) => m[1]).slice(0, 2);
  const jumbo = isJumbo(message.content);
  const showProfile = () => openModal({ type: 'profile', userId: author.id, serverId: server?.id });
  const openPicker = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setPicker({ x: Math.max(8, rect.right - 352), y: rect.bottom + 420 > window.innerHeight ? Math.max(8, rect.top - 424) : rect.bottom + 4 });
  };

  return (
    <div
      ref={rowRef}
      id={`msg-${message.id}`}
      className={cx(
        'group relative pr-12 pl-[72px] transition-colors',
        grouped ? 'py-0.5' : 'mt-[17px] py-0.5',
        mentioned ? 'border-l-2 border-warning bg-mention hover:bg-warning/10' : 'hover:bg-hover/60',
        highlighted && 'flash',
      )}
    >
      {message.replyTo && (
        <button onClick={() => jumpToMessage(message.channelId, message.replyTo!.id)} className="relative mb-1 flex max-w-full items-center gap-1.5 text-left text-sm text-muted before:absolute before:top-1/2 before:-left-9 before:h-3 before:w-8 before:rounded-tl-md before:border-t-2 before:border-l-2 before:border-faint/50">
          <Avatar user={message.replyTo.author} size={16} />
          <span className="shrink-0 font-semibold hover:underline">{message.replyTo.author.displayName}</span>
          <span className="truncate opacity-80 hover:text-text">{message.replyTo.content.replace(/<[@#:&a-z0-9!]+>/gi, '…') || 'Click to see attachment'}</span>
        </button>
      )}

      {grouped ? (
        <span className="absolute top-1.5 left-0 hidden w-[72px] text-center text-[11px] text-faint group-hover:block">{formatTime(message.createdAt)}</span>
      ) : (
        <>
          <button onClick={showProfile} className="absolute left-4 mt-0.5 transition-transform active:translate-y-px">
            <Avatar user={author} size={40} />
          </button>
          <div className="flex items-baseline gap-2">
            <button onClick={showProfile} className="font-semibold hover:underline" style={{ color: nameColor }}>
              {displayNameIn(author, member)}
            </button>
            {author.premiumTier !== 'none' && <PremiumBadge size={12} since={author.premiumSince} />}
            {boosting && <BoostBadge size={13} />}
            <span className="text-xs text-faint">{formatTimestamp(message.createdAt)}</span>
          </div>
        </>
      )}

      {editing ? (
        <div className="my-1">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void saveEdit();
              }
              if (e.key === 'Escape') setEditing(null);
            }}
            rows={Math.min(10, draft.split('\n').length)}
            className="w-full resize-none rounded-lg bg-input p-3 text-[15px] outline-none"
          />
          <div className="text-xs text-muted">
            escape to <button onClick={() => setEditing(null)} className="text-[#3b9eff] hover:underline">cancel</button> • enter to{' '}
            <button onClick={saveEdit} className="text-[#3b9eff] hover:underline">
              save
            </button>
          </div>
        </div>
      ) : (
        message.content && (
          <div className={cx('markdown whitespace-pre-wrap break-words text-[15px] leading-[1.375rem]', message.pending && 'opacity-50', message.failed && 'text-danger', jumbo && '[&_.custom-emoji]:h-12 [&_.custom-emoji]:w-12 text-[44px] leading-[3.2rem]')}>
            {renderMarkdown(message.content, md)}
            {message.editedAt && <span className="ml-1 text-[10px] text-faint" title={formatTimestamp(message.editedAt)}>(edited)</span>}
          </div>
        )
      )}

      {message.sticker && <img src={message.sticker.url} alt={message.sticker.name} title={message.sticker.name} className="my-1 h-40 w-40 object-contain" />}

      {message.attachments.length > 0 && (
        <div className={cx('mt-1 flex flex-col gap-1.5', message.pending && 'opacity-60')}>
          {message.attachments.map((a) => (
            <AttachmentView key={a.id} a={a} />
          ))}
        </div>
      )}

      {message.embeds.map((e, i) => (
        <EmbedView key={i} e={e} />
      ))}
      {inviteCodes.map((c) => (
        <InviteEmbed key={c} code={c} />
      ))}
      {giftCodes.map((c) => (
        <GiftEmbed key={c} code={c} />
      ))}

      {message.failed && (
        <div className="mt-1 flex items-center gap-2 text-xs text-danger">
          <AlertCircle size={14} /> Message failed to send.
          <button onClick={() => retryMessage(message.channelId, message.nonce!)} className="flex items-center gap-1 font-semibold hover:underline">
            <RotateCcw size={12} /> Retry
          </button>
          <button onClick={() => discardMessage(message.channelId, message.nonce!)} className="font-semibold hover:underline">
            Discard
          </button>
        </div>
      )}

      {message.reactions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {message.reactions.map((r) => (
            <ReactionPill key={r.emoji} message={message} {...r} />
          ))}
          <button onClick={openPicker} className="flex h-7 items-center rounded-full bg-elev px-2.5 text-muted opacity-0 transition hover:text-text group-hover:opacity-100" title="Add Reaction">
            <SmilePlus size={16} />
          </button>
        </div>
      )}

      {!message.pending && !message.failed && !editing && (
        <div className="absolute -top-4 right-4 z-10 hidden animate-fade items-center rounded-xl border border-line bg-float p-0.5 shadow-lg group-hover:flex">
          {QUICK_REACTIONS.slice(0, 3).map((e) => (
            <button key={e} onClick={() => toggleReaction(message, e)} className="rounded-md p-1.5 text-lg leading-none transition hover:scale-110 hover:bg-hover">
              {e}
            </button>
          ))}
          <ToolbarButton label="Add Reaction" onClick={openPicker}>
            <SmilePlus size={18} />
          </ToolbarButton>
          <ToolbarButton label="Reply" onClick={() => onReply(message)}>
            <CornerUpLeft size={18} />
          </ToolbarButton>
          {isMine && (
            <ToolbarButton label="Edit" onClick={() => setEditing(message.id)}>
              <Pencil size={17} />
            </ToolbarButton>
          )}
          {canManage && (
            <ToolbarButton label={message.pinned ? 'Unpin' : 'Pin'} onClick={togglePin}>
              {message.pinned ? <PinOff size={17} /> : <Pin size={17} />}
            </ToolbarButton>
          )}
          {(isMine || canManage) && (
            <ToolbarButton label="Delete" danger onClick={(e) => confirmDelete(e.shiftKey)}>
              <Trash2 size={17} />
            </ToolbarButton>
          )}
        </div>
      )}

      {picker &&
        createPortal(
          <div className="fixed inset-0 z-50" onMouseDown={() => setPicker(null)}>
            <div className="absolute" style={{ left: picker.x, top: picker.y }}>
              <EmojiPicker
                serverId={server?.id ?? null}
                allowSuper
                onPick={(e, { super: isSuper }) => {
                  setPicker(null);
                  const key = e.kind === 'unicode' ? e.char : `${e.emoji.name}:${e.emoji.id}`;
                  const existing = message.reactions.find((r) => r.emoji === key);
                  if (existing?.userIds.includes(meId)) return;
                  void toggleReaction(message, key, isSuper);
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function ToolbarButton({ label, onClick, children, danger }: { label: string; onClick: (e: React.MouseEvent) => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <Tooltip label={label}>
      <button onClick={onClick} className={cx('rounded-md p-1.5 text-muted transition hover:bg-hover', danger ? 'hover:text-danger' : 'hover:text-text')} aria-label={label}>
        {children}
      </button>
    </Tooltip>
  );
}

export const MessageItem = memo(MessageItemInner);
