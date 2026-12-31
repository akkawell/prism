import { Hono } from 'hono';
import { enrichBookmarkById } from '../adapters/enricher';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import { serializeBookmark, type BookmarkRow } from '../utils/bookmarkRow';
import { nextUserServerTimestamp } from '../utils/clock';
import { deleteBookmarkFts, upsertBookmarkFts } from '../utils/fts';
import { sha256Hex, uuidv7 } from '../utils/id';
import { normalizeTagList, safeJsonParse, syncBookmarkTags } from '../utils/tags';
import { deriveTitleFromUrl, extractUrlFromInput, normalizeBookmarkUrl } from '../utils/url';

const syncRoutes = new Hono<AppEnv>();
syncRoutes.use('*', requireAuth);

interface BookmarkMutation {
  id: string;
  action: 'upsert' | 'delete';
  url?: string;
  title?: string;
  description?: string;
  note?: string;
  collectionId?: string | null;
  tags?: string[];
  isUnread?: boolean;
  isStarred?: boolean;
  isArchived?: boolean;
  createdAt?: number;
}

interface CollectionMutation {
  id: string;
  action: 'upsert' | 'delete';
  name?: string;
  icon?: string | null;
  color?: string | null;
  rule?: Record<string, unknown> | null;
  sortOrder?: number;
  createdAt?: number;
}

syncRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    cursor?: number;
    limit?: number;
    mutations?: {
      bookmarks?: BookmarkMutation[];
      collections?: CollectionMutation[];
    };
  };

  const cursor = Math.max(Number(body.cursor ?? 0) || 0, 0);
  const limit = Math.min(Math.max(Number(body.limit ?? 200) || 200, 1), 500);
  const toEnrich: string[] = [];

  // 1. Push collections mutations first so foreign keys exist for bookmarks
  for (const col of body.mutations?.collections ?? []) {
    if (!col.id) continue;
    const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

    if (col.action === 'delete') {
      await c.env.DB.prepare(
        'UPDATE collections SET deleted_at = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
      )
        .bind(serverUpdatedAt, serverUpdatedAt, col.id, user.id)
        .run();
      continue;
    }

    if (!col.name?.trim()) continue;
    const existing = await c.env.DB.prepare(
      'SELECT id FROM collections WHERE id = ? AND user_id = ?'
    )
      .bind(col.id, user.id)
      .first<{ id: string }>();

    const ruleJson = col.rule ? JSON.stringify(col.rule) : null;
    if (existing) {
      await c.env.DB.prepare(
        'UPDATE collections SET name = ?, icon = ?, color = ?, rule_json = ?, sort_order = ?, deleted_at = NULL, server_updated_at = ? WHERE id = ? AND user_id = ?'
      )
        .bind(col.name.trim().slice(0, 60), col.icon ?? null, col.color ?? null, ruleJson, col.sortOrder ?? 0, serverUpdatedAt, col.id, user.id)
        .run();
    } else {
      await c.env.DB.prepare(
        `INSERT INTO collections (id, user_id, name, icon, color, rule_json, sort_order, created_at, server_updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
        .bind(
          col.id,
          user.id,
          col.name.trim().slice(0, 60),
          col.icon ?? null,
          col.color ?? null,
          ruleJson,
          col.sortOrder ?? 0,
          col.createdAt ?? Date.now(),
          serverUpdatedAt
        )
        .run();
    }
  }

  // 2. Push bookmark mutations idempotently
  for (const mut of body.mutations?.bookmarks ?? []) {
    if (!mut.id) continue;
    const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

    if (mut.action === 'delete') {
      await c.env.DB.prepare(
        'UPDATE bookmarks SET deleted_at = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
      )
        .bind(serverUpdatedAt, serverUpdatedAt, mut.id, user.id)
        .run();
      await deleteBookmarkFts(c.env.DB, mut.id);
      continue;
    }

    // Check by ID first
    const byId = await c.env.DB.prepare('SELECT * FROM bookmarks WHERE id = ? AND user_id = ?')
      .bind(mut.id, user.id)
      .first<BookmarkRow>();

    if (byId) {
      const nextTags =
        mut.tags !== undefined
          ? normalizeTagList(mut.tags)
          : safeJsonParse<string[]>(byId.tags_json, []);
      const nextTitle = mut.title !== undefined ? mut.title.trim() : byId.title;
      const nextDesc = mut.description !== undefined ? mut.description : byId.description;
      const nextNote = mut.note !== undefined ? mut.note : byId.note;
      const nextCollection =
        mut.collectionId !== undefined ? mut.collectionId : byId.collection_id;
      const nextUnread = mut.isUnread !== undefined ? (mut.isUnread ? 1 : 0) : byId.is_unread;
      const nextStarred = mut.isStarred !== undefined ? (mut.isStarred ? 1 : 0) : byId.is_starred;
      const nextArchived =
        mut.isArchived !== undefined ? (mut.isArchived ? 1 : 0) : byId.is_archived;

      await c.env.DB.prepare(
        `UPDATE bookmarks
         SET title = ?, description = ?, note = ?, collection_id = ?, tags_json = ?,
             is_unread = ?, is_starred = ?, is_archived = ?, deleted_at = NULL, server_updated_at = ?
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
          byId.id,
          user.id
        )
        .run();

      if (mut.tags !== undefined) {
        await syncBookmarkTags(c.env.DB, user.id, byId.id, nextTags, serverUpdatedAt);
      }
      await upsertBookmarkFts(c.env.DB, {
        userId: user.id,
        bookmarkId: byId.id,
        title: nextTitle,
        description: nextDesc,
        note: nextNote,
        domain: byId.domain,
        tags: nextTags,
      });
      continue;
    }

    // New bookmark from offline client queue
    if (!mut.url || !extractUrlFromInput(mut.url)) continue;
    let normalized;
    try {
      normalized = normalizeBookmarkUrl(mut.url);
    } catch {
      continue;
    }
    const urlHash = await sha256Hex(normalized.canonicalUrl);
    const byHash = await c.env.DB.prepare(
      'SELECT * FROM bookmarks WHERE user_id = ? AND url_hash = ?'
    )
      .bind(user.id, urlHash)
      .first<BookmarkRow>();

    if (byHash) {
      const mergedTags = normalizeTagList([
        ...safeJsonParse<string[]>(byHash.tags_json, []),
        ...(mut.tags ?? []),
      ]);
      await c.env.DB.prepare(
        `UPDATE bookmarks SET tags_json = ?, note = CASE WHEN ? != '' THEN ? ELSE note END, deleted_at = NULL, server_updated_at = ?
         WHERE id = ? AND user_id = ?`
      )
        .bind(JSON.stringify(mergedTags), mut.note ?? '', mut.note ?? '', serverUpdatedAt, byHash.id, user.id)
        .run();
      await syncBookmarkTags(c.env.DB, user.id, byHash.id, mergedTags, serverUpdatedAt);
      continue;
    }

    const id = mut.id || uuidv7();
    const tags = normalizeTagList(mut.tags);
    const title = mut.title?.trim() || deriveTitleFromUrl(normalized.canonicalUrl);
    await c.env.DB.prepare(
      `INSERT INTO bookmarks (
         id, user_id, url, raw_url, url_hash, domain, type, title, description, note,
         collection_id, tags_json, meta_json, is_unread, is_starred, is_archived,
         meta_status, created_at, server_updated_at, deleted_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, 'pending', ?, ?, NULL)`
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
        mut.description ?? '',
        mut.note ?? '',
        mut.collectionId ?? null,
        JSON.stringify(tags),
        mut.isUnread === false ? 0 : 1,
        mut.isStarred ? 1 : 0,
        mut.isArchived ? 1 : 0,
        mut.createdAt ?? Date.now(),
        serverUpdatedAt
      )
      .run();

    await syncBookmarkTags(c.env.DB, user.id, id, tags, serverUpdatedAt);
    await upsertBookmarkFts(c.env.DB, {
      userId: user.id,
      bookmarkId: id,
      title,
      description: mut.description ?? '',
      note: mut.note ?? '',
      domain: normalized.domain,
      tags,
    });
    toEnrich.push(id);
  }

  for (const id of toEnrich.slice(0, 10)) {
    c.executionCtx.waitUntil(enrichBookmarkById(c.env, id));
  }

  // 3. Pull delta changes strictly greater than client cursor
  const [bookmarkRows, collectionRows, tagRows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT * FROM bookmarks
       WHERE user_id = ? AND server_updated_at > ?
       ORDER BY server_updated_at ASC
       LIMIT ?`
    )
      .bind(user.id, cursor, limit)
      .all<BookmarkRow>(),
    c.env.DB.prepare(
      `SELECT id, name, icon, color, rule_json, sort_order, created_at, server_updated_at, deleted_at
       FROM collections
       WHERE user_id = ? AND server_updated_at > ?
       ORDER BY server_updated_at ASC`
    )
      .bind(user.id, cursor)
      .all<{
        id: string;
        name: string;
        icon: string | null;
        color: string | null;
        rule_json: string | null;
        sort_order: number;
        created_at: number;
        server_updated_at: number;
        deleted_at: number | null;
      }>(),
    c.env.DB.prepare(
      `SELECT id, name, server_updated_at, deleted_at
       FROM tags
       WHERE user_id = ? AND server_updated_at > ?
       ORDER BY server_updated_at ASC`
    )
      .bind(user.id, cursor)
      .all<{
        id: string;
        name: string;
        server_updated_at: number;
        deleted_at: number | null;
      }>(),
  ]);

  let nextCursor = cursor;
  for (const r of bookmarkRows.results) {
    if (r.server_updated_at > nextCursor) nextCursor = r.server_updated_at;
  }
  const hasMore = bookmarkRows.results.length === limit;

  // Only advance past collection/tag timestamps when bookmark page isn't truncated
  if (!hasMore) {
    for (const r of collectionRows.results) {
      if (r.server_updated_at > nextCursor) nextCursor = r.server_updated_at;
    }
    for (const r of tagRows.results) {
      if (r.server_updated_at > nextCursor) nextCursor = r.server_updated_at;
    }
  }

  return c.json({
    bookmarks: bookmarkRows.results.map(serializeBookmark),
    collections: collectionRows.results.map((r) => ({
      id: r.id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      rule: r.rule_json ? safeJsonParse(r.rule_json, null) : null,
      sortOrder: r.sort_order,
      createdAt: r.created_at,
      serverUpdatedAt: r.server_updated_at,
      deletedAt: r.deleted_at,
    })),
    tags: tagRows.results.map((r) => ({
      id: r.id,
      name: r.name,
      serverUpdatedAt: r.server_updated_at,
      deletedAt: r.deleted_at,
    })),
    nextCursor,
    hasMore,
    serverTime: Date.now(),
  });
});

export default syncRoutes;
