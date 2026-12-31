import { Readability } from '@mozilla/readability';
import { parseHTML } from 'linkedom';
import type { Env } from '../env';
import { deriveTitleFromUrl } from '../utils/url';
import type { EnrichResult, LinkAdapter } from './types';

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB cap
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function resolveRelative(candidate: string | null | undefined, baseUrl: string): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('data:')) return null;
  try {
    return new URL(trimmed, baseUrl).toString();
  } catch {
    return null;
  }
}

async function readLimitedText(resp: Response, maxBytes: number): Promise<string> {
  if (!resp.body) return '';
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const remaining = maxBytes - total;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }

  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
}

export class GenericHtmlAdapter implements LinkAdapter {
  name = 'generic_html';

  match(_url: URL): boolean {
    return true;
  }

  async enrich(url: URL, _env: Env): Promise<EnrichResult> {
    let resp: Response;
    try {
      resp = await fetch(url.toString(), {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      return { status: 'failed' };
    }

    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      return { status: 'failed' };
    }

    const contentType = (resp.headers.get('content-type') ?? '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      await resp.body?.cancel().catch(() => {});
      return {
        type: 'article',
        title: deriveTitleFromUrl(resp.url || url.toString()),
        description: contentType ? `File (${contentType.split(';')[0]})` : '',
        status: 'ok',
      };
    }

    const finalUrl = resp.url || url.toString();
    const html = await readLimitedText(resp, MAX_HTML_BYTES);
    if (!html.trim()) {
      return { status: 'failed' };
    }

    try {
      const { document } = parseHTML(html);

      const getMeta = (selector: string) =>
        document.querySelector(selector)?.getAttribute('content')?.trim() ?? '';

      const ogTitle = getMeta('meta[property="og:title"]') || getMeta('meta[name="twitter:title"]');
      const docTitle = document.querySelector('title')?.textContent?.trim() ?? '';
      const ogDesc =
        getMeta('meta[property="og:description"]') ||
        getMeta('meta[name="description"]') ||
        getMeta('meta[name="twitter:description"]');
      const ogImage = resolveRelative(
        getMeta('meta[property="og:image"]') || getMeta('meta[name="twitter:image"]'),
        finalUrl
      );
      const iconHref =
        document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ||
        document.querySelector('link[rel="icon"]')?.getAttribute('href') ||
        document.querySelector('link[rel="shortcut icon"]')?.getAttribute('href') ||
        '/favicon.ico';
      const faviconUrl = resolveRelative(iconHref, finalUrl);

      let snapshotContent: string | null = null;
      let snapshotExcerpt = '';
      let readerTitle = '';

      try {
        const reader = new Readability(document as unknown as ConstructorParameters<typeof Readability>[0], {
          charThreshold: 120,
        });
        const article = reader.parse();
        if (article?.content) {
          snapshotContent = article.content;
          snapshotExcerpt = (article.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 3000);
          readerTitle = article.title?.trim() ?? '';
        }
      } catch {
        // Readability may fail on complex SPAs; metadata is still preserved
      }

      const finalTitle = ogTitle || readerTitle || docTitle || deriveTitleFromUrl(finalUrl);

      return {
        type: 'article',
        title: finalTitle.slice(0, 240),
        description: ogDesc.slice(0, 600),
        faviconUrl,
        coverUrl: ogImage,
        snapshotContent,
        snapshotFormat: snapshotContent ? 'html' : null,
        snapshotExcerpt,
        meta: { finalUrl },
        status: 'ok',
      };
    } catch {
      return {
        type: 'article',
        title: deriveTitleFromUrl(finalUrl),
        status: 'failed',
      };
    }
  }
}
