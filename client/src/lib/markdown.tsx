// A small, safe Markdown renderer for chat: produces React nodes (never raw
// HTML). Supports **bold**, *italic*, __underline__, ~~strike~~, `code`,
// ```code blocks```, ||spoilers||, > quotes, # headings, links, mentions,
// channel links and custom emoji.
import { Fragment, useState, type ReactNode } from 'react';
import { cx } from './utils';

export interface MarkdownContext {
  resolveUser: (id: string) => { name: string; color?: string } | null;
  resolveRole: (id: string) => { name: string; color: string } | null;
  resolveChannel: (id: string) => { name: string } | null;
  onUserClick?: (id: string) => void;
  onChannelClick?: (id: string) => void;
  meId?: string;
}

type Rule = {
  re: RegExp;
  render: (m: RegExpExecArray, ctx: MarkdownContext, key: number) => ReactNode;
};

function Spoiler({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  return (
    <span className={cx('spoiler', shown && 'revealed')} onClick={() => setShown(true)} role="button" aria-label="Spoiler">
      {children}
    </span>
  );
}

const safeHref = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

const inlineRules: Rule[] = [
  { re: /^\\([*_~`|\\<>#])/, render: (m) => m[1] },
  { re: /^`([^`\n]+)`/, render: (m, _c, k) => <code key={k} className="rounded bg-elev px-1 py-0.5 font-mono text-[0.85em]">{m[1]}</code> },
  { re: /^\|\|([\s\S]+?)\|\|/, render: (m, c, k) => <Spoiler key={k}>{parseInline(m[1], c)}</Spoiler> },
  { re: /^\*\*([\s\S]+?)\*\*(?!\*)/, render: (m, c, k) => <strong key={k} className="font-semibold">{parseInline(m[1], c)}</strong> },
  { re: /^__([\s\S]+?)__(?!_)/, render: (m, c, k) => <u key={k}>{parseInline(m[1], c)}</u> },
  { re: /^~~([\s\S]+?)~~/, render: (m, c, k) => <s key={k}>{parseInline(m[1], c)}</s> },
  { re: /^\*(?!\s)([^*\n]+?)\*(?!\*)/, render: (m, c, k) => <em key={k}>{parseInline(m[1], c)}</em> },
  { re: /^_(?!\s)([^_\n]+?)_(?![_a-zA-Z0-9])/, render: (m, c, k) => <em key={k}>{parseInline(m[1], c)}</em> },
  {
    re: /^\[([^\]\n]{1,200})\]\((https?:\/\/[^\s)]+)\)/,
    render: (m, _c, k) => (
      <a key={k} href={safeHref(m[2])} target="_blank" rel="noreferrer noopener" className="text-[#3b9eff] hover:underline" title={m[2]}>
        {m[1]}
      </a>
    ),
  },
  {
    re: /^https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/,
    render: (m, _c, k) => (
      <a key={k} href={safeHref(m[0])} target="_blank" rel="noreferrer noopener" className="break-all text-[#3b9eff] hover:underline">
        {m[0]}
      </a>
    ),
  },
  {
    re: /^<@!?([a-z0-9]+)>/,
    render: (m, c, k) => {
      const u = c.resolveUser(m[1]);
      const me = m[1] === c.meId;
      return (
        <span
          key={k}
          onClick={() => c.onUserClick?.(m[1])}
          className={cx('cursor-pointer rounded px-0.5 font-medium transition-colors', me ? 'bg-warning/25 text-warning hover:bg-warning/35' : 'bg-brand-soft text-brand hover:bg-brand/25')}
        >
          @{u?.name ?? 'unknown-user'}
        </span>
      );
    },
  },
  {
    re: /^<@&([a-z0-9]+)>/,
    render: (m, c, k) => {
      const r = c.resolveRole(m[1]);
      return (
        <span key={k} className="rounded px-0.5 font-medium" style={{ color: r?.color ?? 'var(--brand)', background: `${r?.color ?? '#1dc9ab'}22` }}>
          @{r?.name ?? 'deleted-role'}
        </span>
      );
    },
  },
  {
    re: /^<#([a-z0-9]+)>/,
    render: (m, c, k) => (
      <span key={k} onClick={() => c.onChannelClick?.(m[1])} className="cursor-pointer rounded bg-brand-soft px-0.5 font-medium text-brand hover:bg-brand/25">
        #{c.resolveChannel(m[1])?.name ?? 'unknown'}
      </span>
    ),
  },
  {
    re: /^<(a?):([A-Za-z0-9_]{2,32}):([a-z0-9]+)>/,
    render: (m, _c, k) => <img key={k} src={`/api/emojis/${m[3]}`} data-emoji-id={m[3]} alt={`:${m[2]}:`} title={`:${m[2]}:`} className="custom-emoji inline-block h-[1.375em] w-[1.375em] object-contain align-[-0.3em]" draggable={false} />,
  },
  {
    re: /^@(everyone|here)\b/,
    render: (m, _c, k) => (
      <span key={k} className="rounded bg-warning/20 px-0.5 font-medium text-warning">
        @{m[1]}
      </span>
    ),
  },
];

const SPECIAL = /[\\`|*_~[h<@]/;

export function parseInline(text: string, ctx: MarkdownContext): ReactNode[] {
  const out: ReactNode[] = [];
  let buf = '';
  let i = 0;
  let key = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    if (SPECIAL.test(rest[0])) {
      let matched = false;
      for (const rule of inlineRules) {
        const m = rule.re.exec(rest);
        if (m) {
          if (buf) out.push(buf), (buf = '');
          out.push(rule.render(m, ctx, key++));
          i += m[0].length;
          matched = true;
          break;
        }
      }
      if (matched) continue;
    }
    buf += rest[0];
    i++;
  }
  if (buf) out.push(buf);
  return out;
}

/** Block-level parse: code fences, quotes, headings, then inline. */
export function renderMarkdown(content: string, ctx: MarkdownContext): ReactNode {
  const blocks: ReactNode[] = [];
  const lines = content.split('\n');
  let key = 0;
  let para: string[] = [];
  const flush = () => {
    if (!para.length) return;
    const text = para.join('\n');
    blocks.push(
      <Fragment key={key++}>
        {parseInline(text, ctx)}
        {'\n'}
      </Fragment>,
    );
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^```([\w+-]*)\s*(.*)$/);
    if (fence) {
      // Find the closing fence (may be on the same line).
      const sameLine = fence[2].match(/^(.*)```\s*$/);
      let code: string;
      let lang = fence[1];
      if (sameLine) {
        code = sameLine[1];
      } else {
        const body: string[] = fence[2] ? [fence[2]] : [];
        let j = i + 1;
        while (j < lines.length && !/^.*```\s*$/.test(lines[j])) body.push(lines[j++]);
        if (j >= lines.length) {
          para.push(line);
          continue;
        }
        const last = lines[j].replace(/```\s*$/, '');
        if (last) body.push(last);
        code = body.join('\n');
        i = j;
        if (!fence[2] && !lang) lang = '';
      }
      flush();
      blocks.push(
        <pre key={key++} className="my-1 max-w-full overflow-x-auto rounded-md border border-line bg-elev p-2.5 font-mono text-[0.82em] leading-relaxed">
          {lang && <div className="mb-1 text-[10px] uppercase tracking-wider text-faint">{lang}</div>}
          <code>{code}</code>
        </pre>,
      );
      continue;
    }
    const quote = line.match(/^>\s?(.*)$/);
    if (quote) {
      flush();
      const body = [quote[1]];
      while (i + 1 < lines.length && /^>\s?/.test(lines[i + 1])) body.push(lines[++i].replace(/^>\s?/, ''));
      blocks.push(
        <blockquote key={key++} className="my-0.5 border-l-4 border-faint/50 pl-3">
          {parseInline(body.join('\n'), ctx)}
        </blockquote>,
      );
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      flush();
      const size = ['text-2xl', 'text-xl', 'text-lg'][heading[1].length - 1];
      blocks.push(
        <div key={key++} className={cx('mt-1 mb-0.5 font-bold leading-tight', size)}>
          {parseInline(heading[2], ctx)}
        </div>,
      );
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.+)$/);
    if (bullet) {
      flush();
      const items = [bullet[1]];
      while (i + 1 < lines.length && /^\s*[-*]\s+/.test(lines[i + 1])) items.push(lines[++i].replace(/^\s*[-*]\s+/, ''));
      blocks.push(
        <ul key={key++} className="my-0.5 list-disc pl-6">
          {items.map((it, n) => (
            <li key={n}>{parseInline(it, ctx)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

const EMOJI_ONLY = /^(?:\s|\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|<a?:\w+:[a-z0-9]+>)+$/u;

/** Messages that are only emoji (up to ~27) render large. */
export function isJumbo(content: string) {
  if (!content || content.length > 200 || !EMOJI_ONLY.test(content)) return false;
  const count = (content.match(/\p{Extended_Pictographic}|<a?:\w+:[a-z0-9]+>/gu) ?? []).length;
  return count > 0 && count <= 27;
}
