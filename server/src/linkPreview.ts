// Fetches Open Graph metadata for links in messages. Guards against SSRF by
// resolving every hop and refusing private, loopback and link-local addresses.
import dns from 'node:dns/promises';
import net from 'node:net';

export interface Embed {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  image?: string;
  color?: string;
}

const URL_RE = /https?:\/\/[^\s<>()]+[^\s<>().,!?;:'"]/g;

export function extractUrls(content: string) {
  // Skip links inside code blocks/inline code and spoilers.
  const stripped = content.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '').replace(/\|\|[\s\S]*?\|\|/g, '');
  return [...new Set(stripped.match(URL_RE) ?? [])].slice(0, 3);
}

function isPrivateIp(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) return isPrivateIp(lower.slice(7));
  return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
}

async function assertPublic(url: URL) {
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('bad protocol');
  if (url.port && !['80', '443', ''].includes(url.port)) throw new Error('bad port');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateIp(a.address))) throw new Error('private address');
}

function decode(s: string) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .trim();
}

function meta(html: string, keys: string[]) {
  for (const key of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, 'i');
    const m = html.match(re1) ?? html.match(re2);
    if (m?.[1]) return decode(m[1]);
  }
  return undefined;
}

export async function fetchPreview(raw: string): Promise<Embed | null> {
  try {
    let url = new URL(raw);
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      await assertPublic(url);
      res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(5000),
        headers: { 'user-agent': 'MurmurBot/1.0 (+link preview)', accept: 'text/html' },
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        url = new URL(res.headers.get('location')!, url);
        continue;
      }
      break;
    }
    if (!res || !res.ok || !(res.headers.get('content-type') ?? '').includes('text/html')) return null;

    // Read at most 512 KB.
    const reader = res.body?.getReader();
    if (!reader) return null;
    let html = '';
    const decoder = new TextDecoder();
    while (html.length < 512 * 1024) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      if (/<\/head>/i.test(html)) break;
    }
    reader.cancel().catch(() => {});

    const title = meta(html, ['og:title', 'twitter:title']) ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
    if (!title) return null;
    let image = meta(html, ['og:image', 'og:image:url', 'twitter:image']);
    if (image) {
      try {
        const imgUrl = new URL(image, url);
        image = imgUrl.protocol === 'https:' || imgUrl.protocol === 'http:' ? imgUrl.toString() : undefined;
      } catch {
        image = undefined;
      }
    }
    return {
      url: raw,
      title: decode(title).slice(0, 256),
      description: meta(html, ['og:description', 'description', 'twitter:description'])?.slice(0, 350),
      siteName: meta(html, ['og:site_name']) ?? url.hostname,
      image,
      color: meta(html, ['theme-color']),
    };
  } catch {
    return null;
  }
}
