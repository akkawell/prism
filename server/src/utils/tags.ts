import { uuidv7 } from './id';

export function normalizeTagList(tags?: string[]): string[] {
  if (!tags || !Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const cleaned = String(raw).trim().replace(/^#+/, '').toLowerCase().slice(0, 40);
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result.slice(0, 30);
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Synchronizes `tags` dictionary and `bookmark_tags` join table for a bookmark.
 */
export async function syncBookmarkTags(
  db: D1Database,
  userId: string,
  bookmarkId: string,
  tags: string[],
  serverUpdatedAt: number
): Promise<void> {
  const normalized = normalizeTagList(tags);

  await db.prepare('DELETE FROM bookmark_tags WHERE bookmark_id = ?').bind(bookmarkId).run();

  if (normalized.length === 0) return;

  for (const name of normalized) {
    const existing = await db
      .prepare('SELECT id, deleted_at FROM tags WHERE user_id = ? AND name = ?')
      .bind(userId, name)
      .first<{ id: string; deleted_at: number | null }>();

    let tagId: string;
    if (existing) {
      tagId = existing.id;
      if (existing.deleted_at !== null) {
        await db
          .prepare('UPDATE tags SET deleted_at = NULL, server_updated_at = ? WHERE id = ?')
          .bind(serverUpdatedAt, tagId)
          .run();
      }
    } else {
      tagId = uuidv7();
      await db
        .prepare(
          'INSERT INTO tags (id, user_id, name, server_updated_at, deleted_at) VALUES (?, ?, ?, ?, NULL)'
        )
        .bind(tagId, userId, name, serverUpdatedAt)
        .run();
    }

    await db
      .prepare('INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)')
      .bind(bookmarkId, tagId)
      .run();
  }
}
