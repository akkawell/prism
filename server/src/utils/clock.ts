let lastIssuedTimestamp = 0;

/**
 * Generates a strictly monotonically increasing server timestamp (in ms)
 * so delta sync cursors (`server_updated_at > cursor`) never miss concurrent writes.
 */
export function nextServerTimestamp(lastKnown = 0): number {
  const now = Date.now();
  const next = Math.max(now, lastIssuedTimestamp + 1, lastKnown + 1);
  lastIssuedTimestamp = next;
  return next;
}

export async function nextUserServerTimestamp(db: D1Database, userId: string): Promise<number> {
  const row = await db
    .prepare(
      `SELECT MAX(ts) AS max_ts FROM (
         SELECT COALESCE(MAX(server_updated_at), 0) AS ts FROM bookmarks WHERE user_id = ?
         UNION ALL
         SELECT COALESCE(MAX(server_updated_at), 0) AS ts FROM collections WHERE user_id = ?
         UNION ALL
         SELECT COALESCE(MAX(server_updated_at), 0) AS ts FROM tags WHERE user_id = ?
       )`
    )
    .bind(userId, userId, userId)
    .first<{ max_ts: number | null }>();

  return nextServerTimestamp(row?.max_ts ?? 0);
}
