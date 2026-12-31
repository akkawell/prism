import type { Env } from '../env';
import { nextUserServerTimestamp } from '../utils/clock';
import { upsertBookmarkFts } from '../utils/fts';
import { gzipText } from '../utils/gzip';
import { sha256Hex } from '../utils/id';
import { safeJsonParse } from '../utils/tags';
import { GenericHtmlAdapter } from './genericHtml';
import { GitHubAdapter } from './github';
import type { EnrichResult, LinkAdapter } from './types';

const adapters: LinkAdapter[] = [new GitHubAdapter(), new GenericHtmlAdapter()];

export function selectAdapter(url: URL): LinkAdapter {
  for (const adapter of adapters) {
    if (adapter.match(url)) return adapter;
  }
  return adapters[adapters.length - 1];
}

async function cacheFaviconToR2(env: Env, domain: string, faviconUrl: string): Promise<string | null> {
  try {
    const domainHash = await sha256Hex(domain);
    const key = `favicons/${domainHash}`;
    const head = await env.BUCKET.head(key);
    if (head) return key;

    const resp = await fetch(faviconUrl, {
      signal: AbortSignal.timeout(4000),
      headers: { 'User-Agent': 'Prism-Bookmark-Worker/1.0' },
    });
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      return null;
    }

    const contentType = resp.headers.get('content-type') ?? 'image/x-icon';
    if (!contentType.startsWith('image/')) {
      await resp.body?.cancel().catch(() => {});
      return null;
    }

    const buf = await resp.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > 200 * 1024) {
      return null;
    }

    await env.BUCKET.put(key, buf, {
      httpMetadata: {
        contentType,
        cacheControl: 'private, max-age=31536000, immutable',
      },
    });
    return key;
  } catch {
    return null;
  }
}

export async function enrichBookmarkById(env: Env, bookmarkId: string): Promise<EnrichResult | null> {
  const row = await env.DB.prepare(
    `SELECT id, user_id, url, domain, type, title, description, note, tags_json, meta_json, deleted_at
     FROM bookmarks WHERE id = ?`
  )
    .bind(bookmarkId)
    .first<{
      id: string;
      user_id: string;
      url: string;
      domain: string;
      type: string;
      title: string;
      description: string;
      note: string;
      tags_json: string;
      meta_json: string;
      deleted_at: number | null;
    }>();

  if (!row || row.deleted_at !== null) return null;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(row.url);
  } catch {
    return null;
  }

  const adapter = selectAdapter(parsedUrl);
  const result = await adapter.enrich(parsedUrl, env);

  let snapshotKey: string | null = null;
  let snapshotFormat: 'html' | 'markdown' | null = null;
  let hasSnapshot = 0;

  if (result.snapshotContent && result.snapshotFormat) {
    const ext = result.snapshotFormat === 'markdown' ? 'md.gz' : 'html.gz';
    snapshotKey = `snapshots/${row.id}.${ext}`;
    const compressed = await gzipText(result.snapshotContent);
    await env.BUCKET.put(snapshotKey, compressed, {
      httpMetadata: {
        contentType: 'application/gzip',
        cacheControl: 'private, max-age=3600',
      },
      customMetadata: {
        ownerUserId: row.user_id,
        format: result.snapshotFormat,
      },
    });
    snapshotFormat = result.snapshotFormat;
    hasSnapshot = 1;
  }

  let faviconKey: string | null = null;
  if (result.faviconUrl) {
    faviconKey = await cacheFaviconToR2(env, row.domain, result.faviconUrl);
  }

  const existingMeta = safeJsonParse<Record<string, unknown>>(row.meta_json, {});
  const mergedMeta: Record<string, unknown> = {
    ...existingMeta,
    ...(result.meta ?? {}),
    lastCheckedAt: Date.now(),
  };

  const nextTitle = result.title?.trim() || row.title;
  const nextDescription = result.description?.trim() || row.description;
  const nextType = result.type ?? row.type;
  const serverUpdatedAt = await nextUserServerTimestamp(env.DB, row.user_id);

  await env.DB.prepare(
    `UPDATE bookmarks
     SET type = ?,
         title = ?,
         description = ?,
         meta_json = ?,
         favicon_key = COALESCE(?, favicon_key),
         cover_key = COALESCE(?, cover_key),
         snapshot_key = COALESCE(?, snapshot_key),
         snapshot_format = COALESCE(?, snapshot_format),
         has_snapshot = CASE WHEN ? = 1 THEN 1 ELSE has_snapshot END,
         meta_status = ?,
         server_updated_at = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      nextType,
      nextTitle,
      nextDescription,
      JSON.stringify(mergedMeta),
      faviconKey,
      result.coverUrl ?? null,
      snapshotKey,
      snapshotFormat,
      hasSnapshot,
      result.status,
      serverUpdatedAt,
      row.id,
      row.user_id
    )
    .run();

  const tags = safeJsonParse<string[]>(row.tags_json, []);
  await upsertBookmarkFts(env.DB, {
    userId: row.user_id,
    bookmarkId: row.id,
    title: nextTitle,
    description: nextDescription,
    note: row.note,
    domain: row.domain,
    tags,
    topics: result.suggestedTopics ?? (Array.isArray(mergedMeta.topics) ? (mergedMeta.topics as string[]) : []),
    snapshotExcerpt: result.snapshotExcerpt ?? '',
  });

  return result;
}
