import { Hono } from 'hono';
import { enrichBookmarkById } from '../adapters/enricher';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import { serializeBookmark, type BookmarkRow } from '../utils/bookmarkRow';
import { nextUserServerTimestamp } from '../utils/clock';
import { deleteBookmarkFts, toSafeFtsQuery, upsertBookmarkFts } from '../utils/fts';
import { gunzipToText } from '../utils/gzip';
import { sha256Hex, uuidv7 } from '../utils/id';
import { parseSearchIntent } from '../utils/intent';
import { normalizeTagList, safeJsonParse, syncBookmarkTags } from '../utils/tags';
import { deriveTitleFromUrl, extractUrlFromInput, normalizeBookmarkUrl } from '../utils/url';

const bookmarkRoutes = new Hono<AppEnv>();
bookmarkRoutes.use('*', requireAuth);

bookmarkRoutes.post('/quick', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    id?: string;
    input?: string;
    url?: string;
    title?: string;
    note?: string;
    tags?: string[];
    collectionId?: string | null;
    isUnread?: boolean;
    isStarred?: boolean;
  };

  const rawInput = (body.input ?? body.url ?? '').trim();
  const extracted = extractUrlFromInput(rawInput);
  if (!extracted) {
    return c.json({ error: 'No valid HTTP(S) URL found in input' }, 400);
  }

  let normalized;
  try {
    normalized = normalizeBookmarkUrl(rawInput);
  } catch {
    return c.json({ error: 'Invalid URL format' }, 400);
  }

  const urlHash = await sha256Hex(normalized.canonicalUrl);
  const incomingTags = normalizeTagList(body.tags);
  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

  const existing = await c.env.DB.prepare(
    'SELECT * FROM bookmarks WHERE user_id = ? AND url_hash = ?'
  )
    .bind(user.id, urlHash)
    .first<BookmarkRow>();

  if (existing) {
    const mergedTags = normalizeTagList([
      ...safeJsonParse<string[]>(existing.tags_json, []),
      ...incomingTags,
    ]);
    const nextNote =
      body.note !== undefined && body.note.trim() ? body.note.trim() : existing.note;
    const nextTitle =
      body.title?.trim() || existing.title || deriveTitleFromUrl(normalized.canonicalUrl);
    const nextCollection =
      body.collectionId !== undefined ? body.collectionId : existing.collection_id;
    const nextUnread = body.isUnread !== undefined ? (body.isUnread ? 1 : 0) : existing.deleted_at ? 1 : existing.is_unread;
    const nextStarred = body.isStarred !== undefined ? (body.isStarred ? 1 : 0) : existing.is_starred;

    await c.env.DB.prepare(
      `UPDATE bookmarks
       SET title = ?,
           note = ?,
           collection_id = ?,
           tags_json = ?,
           is_unread = ?,
           is_starred = ?,
           is_archived = CASE WHEN deleted_at IS NOT NULL THEN 0 ELSE is_archived END,
           deleted_at = NULL,
           server_updated_at = ?
       WHERE id = ? AND user_id = ?`
    )
      .bind(
        nextTitle,
        nextNote,
        nextCollection,
        JSON.stringify(mergedTags),
        nextUnread,
        nextStarred,
        serverUpdatedAt,
        existing.id,
        user.id
      )
      .run();

    await syncBookmarkTags(c.env.DB, user.id, existing.id, mergedTags, serverUpdatedAt);
    const meta = safeJsonParse<Record<string, unknown>>(existing.meta_json, {});
    await upsertBookmarkFts(c.env.DB, {
      userId: user.id,
      bookmarkId: existing.id,
      title: nextTitle,
      description: existing.description,
      note: nextNote,
      domain: existing.domain,
      tags: mergedTags,
      topics: Array.isArray(meta.topics) ? (meta.topics as string[]) : [],
    });

    const updated = await c.env.DB.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?')
      .bind(existing.id, user.id)
      .first<BookmarkRow>();

    if (existing.meta_status === 'pending' || existing.meta_status === 'failed') {
      c.executionCtx.waitUntil(enrichBookmarkById(c.env, existing.id));
    }

    return c.json({
      bookmark: serializeBookmark(updated!),
      existed: existing.deleted_at === null,
    });
  }

  const id = body.id?.trim() || uuidv7();
  const title = body.title?.trim() || deriveTitleFromUrl(normalized.canonicalUrl);
  const note = body.note?.trim() ?? '';
  const createdAt = Date.now();

  await c.env.DB.prepare(
    `INSERT INTO bookmarks (
       id, user_id, url, raw_url, url_hash, domain, type, title, description, note,
       collection_id, tags_json, meta_json, is_unread, is_starred, is_archived,
       meta_status, created_at, server_updated_at, deleted_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, '{}', ?, ?, 0, 'pending', ?, ?, NULL)`
  )
    .bind(
      id,
      user.id,
      normalized.canonicalUrl,
      normalized.rawUrl,
      urlHash,
      normalized.domain,
      normalized.type,
      title,
      note,
      body.collectionId ?? null,
      JSON.stringify(incomingTags),
      body.isUnread === false ? 0 : 1,
      body.isStarred ? 1 : 0,
      createdAt,
      serverUpdatedAt
    )
    .run();

  await syncBookmarkTags(c.env.DB, user.id, id, incomingTags, serverUpdatedAt);
  await upsertBookmarkFts(c.env.DB, {
    userId: user.id,
    bookmarkId: id,
    title,
    description: '',
    note,
    domain: normalized.domain,
    tags: incomingTags,
  });

  // Enrich metadata & offline snapshot asynchronously so quick-save returns immediately
  c.executionCtx.waitUntil(enrichBookmarkById(c.env, id));

  const created = await c.env.DB.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<BookmarkRow>();

  return c.json({ bookmark: serializeBookmark(created!), existed: false }, 201);
});

bookmarkRoutes.get('/', async (c) => {
  const user = c.get('user');
  const rawQ = (c.req.query('q') ?? '').trim();
  const intent = parseSearchIntent(rawQ);
  const q = intent.query;
  const view = c.req.query('view') ?? 'all';
  const type = c.req.query('type') ?? '';
  const language = c.req.query('language') ?? '';
  const tag = (c.req.query('tag') ?? '').trim().toLowerCase();
  const collectionId = c.req.query('collectionId') ?? '';
  const sort = c.req.query('sort') ?? 'created';
  const includeStats = c.req.query('includeStats') === '1';
  const limit = Math.min(Math.max(parseInt(c.req.query('limit') ?? '50', 10) || 50, 1), 200);
  const offset = Math.max(parseInt(c.req.query('offset') ?? '0', 10) || 0, 0);

  const conditions: string[] = ['b.user_id = ?', 'b.deleted_at IS NULL'];
  const params: unknown[] = [user.id];

  if (!type && intent.types?.length) {
    conditions.push(`b.type IN (${intent.types.map(() => '?').join(',')})`);
    params.push(...intent.types);
  }

  let joinFts = false;
  if (q) {
    const ftsQuery = toSafeFtsQuery(q);
    if (ftsQuery) {
      joinFts = true;
      conditions.push('bookmarks_fts MATCH ?');
      params.push(ftsQuery);
      conditions.push('bookmarks_fts.user_id = ?');
      params.push(user.id);
    } else {
      conditions.push('(b.title LIKE ? OR b.url LIKE ? OR b.note LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
  }

  if (view === 'unread') {
    conditions.push('b.is_unread = 1 AND b.is_archived = 0');
  } else if (view === 'starred') {
    conditions.push('b.is_starred = 1');
  } else if (view === 'github') {
    conditions.push("b.type LIKE 'github_%'");
  } else if (view === 'untagged') {
    conditions.push("(b.tags_json = '[]' OR b.tags_json = '')");
  } else if (view === 'archived') {
    conditions.push('b.is_archived = 1');
  }

  if (type) {
    conditions.push('b.type = ?');
    params.push(type);
  }

  if (language) {
    conditions.push("json_extract(b.meta_json, '$.language') = ?");
    params.push(language);
  }

  if (collectionId) {
    conditions.push('b.collection_id = ?');
    params.push(collectionId);
  }

  if (tag) {
    conditions.push(
      `(EXISTS (
         SELECT 1 FROM bookmark_tags bt
         JOIN tags t ON t.id = bt.tag_id
         WHERE bt.bookmark_id = b.id AND t.user_id = ? AND t.name = ? AND t.deleted_at IS NULL
       ) OR b.ai_tags_json LIKE ?)`
    );
    params.push(user.id, tag, `%"${tag}"%`);
  }

  let orderBy = 'b.created_at DESC';
  if (sort === 'stars') {
    orderBy = "COALESCE(json_extract(b.meta_json, '$.stars'), 0) DESC, b.created_at DESC";
  } else if (sort === 'pushed') {
    orderBy = "COALESCE(json_extract(b.meta_json, '$.pushedAt'), 0) DESC, b.created_at DESC";
  } else if (joinFts) {
    orderBy = 'bm25(bookmarks_fts), b.created_at DESC';
  }

  const fromClause = joinFts
    ? 'FROM bookmarks_fts JOIN bookmarks b ON b.id = bookmarks_fts.bookmark_id'
    : 'FROM bookmarks b';

  const sql = `SELECT b.* ${fromClause} WHERE ${conditions.join(' AND ')} ORDER BY ${orderBy} LIMIT ? OFFSET ?`;
  const rows = await c.env.DB.prepare(sql)
    .bind(...params, limit, offset)
    .all<BookmarkRow>();

  const payload: Record<string, unknown> = {
    bookmarks: rows.results.map(serializeBookmark),
    limit,
    offset,
  };

  if (includeStats) {
    const [counts, languages, tags] = await Promise.all([
      c.env.DB.prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN is_unread = 1 AND is_archived = 0 THEN 1 ELSE 0 END) AS unread,
           SUM(CASE WHEN is_starred = 1 THEN 1 ELSE 0 END) AS starred,
           SUM(CASE WHEN type LIKE 'github_%' THEN 1 ELSE 0 END) AS github,
           SUM(CASE WHEN (tags_json = '[]' OR tags_json = '') THEN 1 ELSE 0 END) AS untagged,
           SUM(CASE WHEN is_archived = 1 THEN 1 ELSE 0 END) AS archived
         FROM bookmarks
         WHERE user_id = ? AND deleted_at IS NULL`
      )
        .bind(user.id)
        .first<Record<string, number>>(),
      c.env.DB.prepare(
        `SELECT json_extract(meta_json, '$.language') AS language, COUNT(*) AS cnt
         FROM bookmarks
         WHERE user_id = ? AND deleted_at IS NULL AND type LIKE 'github_%'
           AND json_extract(meta_json, '$.language') IS NOT NULL
           AND json_extract(meta_json, '$.language') != ''
         GROUP BY language
         ORDER BY cnt DESC, language ASC
         LIMIT 20`
      )
        .bind(user.id)
        .all<{ language: string; cnt: number }>(),
      c.env.DB.prepare(
        `SELECT t.id, t.name, COUNT(bt.bookmark_id) AS cnt
         FROM tags t
         JOIN bookmark_tags bt ON bt.tag_id = t.id
         JOIN bookmarks b ON b.id = bt.bookmark_id AND b.deleted_at IS NULL
         WHERE t.user_id = ? AND t.deleted_at IS NULL
         GROUP BY t.id, t.name
         ORDER BY cnt DESC, t.name ASC`
      )
        .bind(user.id)
        .all<{ id: string; name: string; cnt: number }>(),
    ]);

    payload.counts = {
      all: counts?.total ?? 0,
      unread: counts?.unread ?? 0,
      starred: counts?.starred ?? 0,
      github: counts?.github ?? 0,
      untagged: counts?.untagged ?? 0,
      archived: counts?.archived ?? 0,
    };
    payload.githubLanguages = languages.results;
    payload.tags = tags.results;
  }

  return c.json(payload);
});

bookmarkRoutes.get('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    'SELECT * FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<BookmarkRow>();

  if (!row) return c.json({ error: 'Bookmark not found' }, 404);
  return c.json({ bookmark: serializeBookmark(row) });
});

bookmarkRoutes.patch('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT * FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<BookmarkRow>();

  if (!existing) return c.json({ error: 'Bookmark not found' }, 404);

  const body = (await c.req.json().catch(() => ({}))) as {
    title?: string;
    description?: string;
    note?: string;
    collectionId?: string | null;
    tags?: string[];
    isUnread?: boolean;
    isStarred?: boolean;
    isArchived?: boolean;
  };

  const nextTitle = body.title !== undefined ? body.title.trim() : existing.title;
  const nextDesc = body.description !== undefined ? body.description : existing.description;
  const nextNote = body.note !== undefined ? body.note : existing.note;
  const nextCollection =
    body.collectionId !== undefined ? body.collectionId : existing.collection_id;
  const nextTags =
    body.tags !== undefined
      ? normalizeTagList(body.tags)
      : safeJsonParse<string[]>(existing.tags_json, []);
  const nextUnread = body.isUnread !== undefined ? (body.isUnread ? 1 : 0) : existing.is_unread;
  const nextStarred = body.isStarred !== undefined ? (body.isStarred ? 1 : 0) : existing.is_starred;
  const nextArchived =
    body.isArchived !== undefined ? (body.isArchived ? 1 : 0) : existing.is_archived;

  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

  await c.env.DB.prepare(
    `UPDATE bookmarks
     SET title = ?,
         description = ?,
         note = ?,
         collection_id = ?,
         tags_json = ?,
         is_unread = ?,
         is_starred = ?,
         is_archived = ?,
         server_updated_at = ?
     WHERE id = ? AND user_id = ?`
  )
    .bind(
      nextTitle,
      nextDesc,
      nextNote,
      nextCollection,
      JSON.stringify(nextTags),
      nextUnread,
      nextStarred,
      nextArchived,
      serverUpdatedAt,
      id,
      user.id
    )
    .run();

  if (body.tags !== undefined) {
    await syncBookmarkTags(c.env.DB, user.id, id, nextTags, serverUpdatedAt);
  }

  const meta = safeJsonParse<Record<string, unknown>>(existing.meta_json, {});
  await upsertBookmarkFts(c.env.DB, {
    userId: user.id,
    bookmarkId: id,
    title: nextTitle,
    description: nextDesc,
    note: nextNote,
    domain: existing.domain,
    tags: nextTags,
    aiTags: safeJsonParse<string[]>(existing.ai_tags_json, []),
    aiSummary: existing.ai_summary ?? '',
    topics: Array.isArray(meta.topics) ? (meta.topics as string[]) : [],
  });

  const updated = await c.env.DB.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<BookmarkRow>();

  return c.json({ bookmark: serializeBookmark(updated!) });
});

bookmarkRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

  const res = await c.env.DB.prepare(
    'UPDATE bookmarks SET deleted_at = ?, server_updated_at = ? WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(serverUpdatedAt, serverUpdatedAt, id, user.id)
    .run();

  if ((res.meta?.changes ?? 0) === 0) {
    return c.json({ error: 'Bookmark not found' }, 404);
  }

  await deleteBookmarkFts(c.env.DB, id);
  return c.json({ ok: true, deletedAt: serverUpdatedAt });
});

bookmarkRoutes.post('/:id/refresh', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await c.env.DB.prepare(
    'SELECT id FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<{ id: string }>();

  if (!existing) return c.json({ error: 'Bookmark not found' }, 404);

  await enrichBookmarkById(c.env, id);
  const updated = await c.env.DB.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<BookmarkRow>();

  return c.json({ bookmark: serializeBookmark(updated!) });
});

bookmarkRoutes.get('/:id/snapshot', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const row = await c.env.DB.prepare(
    'SELECT id, title, url, snapshot_key, snapshot_format, meta_json FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<{
      id: string;
      title: string;
      url: string;
      snapshot_key: string | null;
      snapshot_format: 'html' | 'markdown' | null;
      meta_json: string;
    }>();

  if (!row) return c.json({ error: 'Bookmark not found' }, 404);
  if (!row.snapshot_key || !row.snapshot_format) {
    return c.json({ error: 'Snapshot not available' }, 404);
  }

  const obj = await c.env.BUCKET.get(row.snapshot_key);
  if (!obj) {
    return c.json({ error: 'Snapshot object missing in storage' }, 404);
  }

  const content = await gunzipToText(obj.body);
  return c.json({
    id: row.id,
    title: row.title,
    url: row.url,
    format: row.snapshot_format,
    content,
    meta: safeJsonParse<Record<string, unknown>>(row.meta_json, {}),
  });
});

export default bookmarkRoutes;
