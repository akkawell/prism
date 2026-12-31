import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import type { BookmarkRow } from '../utils/bookmarkRow';
import { nextUserServerTimestamp } from '../utils/clock';
import { upsertBookmarkFts } from '../utils/fts';
import { sha256Hex, uuidv7 } from '../utils/id';
import { normalizeTagList, safeJsonParse, syncBookmarkTags } from '../utils/tags';
import { deriveTitleFromUrl, normalizeBookmarkUrl } from '../utils/url';

const importExportRoutes = new Hono<AppEnv>();
importExportRoutes.use('*', requireAuth);

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export interface ParsedBookmark {
  url: string;
  title: string;
  tags: string[];
  addDate: number;
  folder?: string;
}

export function parseNetscapeHtml(html: string): ParsedBookmark[] {
  const results: ParsedBookmark[] = [];
  const folderStack: string[] = [];

  const tokenRe = /<H3[^>]*>([\s\S]*?)<\/H3>|<\/DL>|<A\s+([^>]*)>([\s\S]*?)<\/A>/gi;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(html)) !== null) {
    if (match[1] !== undefined) {
      const folderName = unescapeHtml(match[1].replace(/<[^>]+>/g, '').trim());
      if (folderName) folderStack.push(folderName);
    } else if (match[0].toUpperCase().startsWith('</DL')) {
      if (folderStack.length > 0) folderStack.pop();
    } else if (match[2] !== undefined) {
      const attrs = match[2];
      const titleRaw = match[3] ?? '';
      const hrefMatch = attrs.match(/\bHREF=["']([^"']+)["']/i);
      if (!hrefMatch) continue;
      const href = unescapeHtml(hrefMatch[1]);
      if (!/^https?:\/\//i.test(href)) continue;

      const addDateMatch = attrs.match(/\bADD_DATE=["']?(\d+)["']?/i);
      const addDateSec = addDateMatch ? parseInt(addDateMatch[1], 10) : 0;
      const tagsMatch = attrs.match(/\bTAGS=["']([^"']*)["']/i);
      const tagsRaw = tagsMatch ? unescapeHtml(tagsMatch[1]).split(',') : [];

      results.push({
        url: href,
        title: unescapeHtml(titleRaw.replace(/<[^>]+>/g, '').trim()),
        tags: normalizeTagList(tagsRaw),
        addDate: addDateSec > 0 ? addDateSec * 1000 : Date.now(),
        folder: folderStack[folderStack.length - 1],
      });
    }
  }

  return results;
}

importExportRoutes.post('/import', async (c) => {
  const user = c.get('user');
  const contentType = c.req.header('content-type') ?? '';
  let html = '';

  if (contentType.includes('multipart/form-data')) {
    const form = await c.req.formData();
    const file = form.get('file');
    if (file && typeof file !== 'string') {
      html = await file.text();
    }
  } else if (contentType.includes('application/json')) {
    const body = (await c.req.json().catch(() => ({}))) as { html?: string };
    html = body.html ?? '';
  } else {
    html = await c.req.text();
  }

  if (!html.trim()) {
    return c.json({ error: 'Empty bookmark HTML content' }, 400);
  }

  const parsed = parseNetscapeHtml(html);
  const collectionCache = new Map<string, string>();
  const existingCols = await c.env.DB.prepare(
    'SELECT id, name FROM collections WHERE user_id = ? AND deleted_at IS NULL'
  )
    .bind(user.id)
    .all<{ id: string; name: string }>();
  for (const col of existingCols.results) {
    collectionCache.set(col.name.toLowerCase(), col.id);
  }

  let imported = 0;
  let skipped = 0;

  for (const item of parsed.slice(0, 2000)) {
    let normalized;
    try {
      normalized = normalizeBookmarkUrl(item.url);
    } catch {
      skipped++;
      continue;
    }

    const urlHash = await sha256Hex(normalized.canonicalUrl);
    const exists = await c.env.DB.prepare(
      'SELECT id FROM bookmarks WHERE user_id = ? AND url_hash = ?'
    )
      .bind(user.id, urlHash)
      .first<{ id: string }>();

    if (exists) {
      skipped++;
      continue;
    }

    const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);
    let collectionId: string | null = null;
    if (item.folder && item.folder !== 'Bookmarks Bar' && item.folder !== '书签栏') {
      const key = item.folder.toLowerCase();
      collectionId = collectionCache.get(key) ?? null;
      if (!collectionId) {
        collectionId = uuidv7();
        await c.env.DB.prepare(
          `INSERT INTO collections (id, user_id, name, icon, sort_order, created_at, server_updated_at, deleted_at)
           VALUES (?, ?, ?, NULL, 0, ?, ?, NULL)`
        )
          .bind(collectionId, user.id, item.folder.slice(0, 60), Date.now(), serverUpdatedAt)
          .run();
        collectionCache.set(key, collectionId);
      }
    }

    const id = uuidv7();
    const title = item.title || deriveTitleFromUrl(normalized.canonicalUrl);

    await c.env.DB.prepare(
      `INSERT INTO bookmarks (
         id, user_id, url, raw_url, url_hash, domain, type, title, description, note,
         collection_id, tags_json, meta_json, is_unread, is_starred, is_archived,
         meta_status, created_at, server_updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, ?, '{}', 0, 0, 0, 'queued', ?, ?, NULL)`
    )
      .bind(
        id,
        user.id,
        normalized.canonicalUrl,
        item.url,
        urlHash,
        normalized.domain,
        normalized.type,
        title,
        collectionId,
        JSON.stringify(item.tags),
        item.addDate,
        serverUpdatedAt
      )
      .run();

    await syncBookmarkTags(c.env.DB, user.id, id, item.tags, serverUpdatedAt);
    await upsertBookmarkFts(c.env.DB, {
      userId: user.id,
      bookmarkId: id,
      title,
      description: '',
      note: '',
      domain: normalized.domain,
      tags: item.tags,
    });
    imported++;
  }

  return c.json({ imported, skipped, totalParsed: parsed.length });
});

importExportRoutes.get('/export', async (c) => {
  const user = c.get('user');
  const [collections, bookmarks] = await Promise.all([
    c.env.DB.prepare(
      'SELECT id, name FROM collections WHERE user_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC'
    )
      .bind(user.id)
      .all<{ id: string; name: string }>(),
    c.env.DB.prepare(
      'SELECT * FROM bookmarks WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC'
    )
      .bind(user.id)
      .all<BookmarkRow>(),
  ]);

  const byCollection = new Map<string, BookmarkRow[]>();
  const ungrouped: BookmarkRow[] = [];

  for (const bm of bookmarks.results) {
    if (bm.collection_id) {
      const list = byCollection.get(bm.collection_id) ?? [];
      list.push(bm);
      byCollection.set(bm.collection_id, list);
    } else {
      ungrouped.push(bm);
    }
  }

  const lines: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<!-- This is an automatically generated file. -->',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];

  const writeBookmark = (bm: BookmarkRow, indent: string) => {
    const tags = safeJsonParse<string[]>(bm.tags_json, []).join(',');
    const addDate = Math.floor(bm.created_at / 1000);
    const tagsAttr = tags ? ` TAGS="${escapeHtml(tags)}"` : '';
    lines.push(
      `${indent}<DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${addDate}"${tagsAttr}>${escapeHtml(bm.title || bm.url)}</A>`
    );
    if (bm.note) {
      lines.push(`${indent}<DD>${escapeHtml(bm.note)}`);
    }
  };

  for (const col of collections.results) {
    const items = byCollection.get(col.id) ?? [];
    if (items.length === 0) continue;
    lines.push(`    <DT><H3>${escapeHtml(col.name)}</H3>`);
    lines.push('    <DL><p>');
    for (const bm of items) writeBookmark(bm, '        ');
    lines.push('    </DL><p>');
  }

  for (const bm of ungrouped) {
    writeBookmark(bm, '    ');
  }

  lines.push('</DL><p>');

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Disposition': 'attachment; filename="bookmarks-export.html"',
    },
  });
});

export default importExportRoutes;
