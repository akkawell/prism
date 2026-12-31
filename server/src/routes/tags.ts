import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import { nextUserServerTimestamp } from '../utils/clock';
import { normalizeTagList, safeJsonParse } from '../utils/tags';

const tagRoutes = new Hono<AppEnv>();
tagRoutes.use('*', requireAuth);

tagRoutes.get('/', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT t.id, t.name, COUNT(bt.bookmark_id) AS count
     FROM tags t
     LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
     LEFT JOIN bookmarks b ON b.id = bt.bookmark_id AND b.deleted_at IS NULL
     WHERE t.user_id = ? AND t.deleted_at IS NULL
     GROUP BY t.id, t.name
     ORDER BY count DESC, t.name ASC`
  )
    .bind(user.id)
    .all<{ id: string; name: string; count: number }>();

  return c.json({ tags: rows.results });
});

tagRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const tag = await c.env.DB.prepare('SELECT id, name FROM tags WHERE id = ? AND user_id = ?')
    .bind(id, user.id)
    .first<{ id: string; name: string }>();

  if (!tag) return c.json({ error: 'Tag not found' }, 404);

  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

  // Remove tag from all affected bookmarks' tags_json and advance sync cursor
  const affected = await c.env.DB.prepare(
    `SELECT b.id, b.tags_json FROM bookmarks b
     JOIN bookmark_tags bt ON bt.bookmark_id = b.id
     WHERE bt.tag_id = ? AND b.user_id = ?`
  )
    .bind(id, user.id)
    .all<{ id: string; tags_json: string }>();

  for (const row of affected.results) {
    const nextTags = normalizeTagList(
      safeJsonParse<string[]>(row.tags_json, []).filter((t) => t !== tag.name)
    );
    await c.env.DB.prepare(
      'UPDATE bookmarks SET tags_json = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
    )
      .bind(JSON.stringify(nextTags), serverUpdatedAt, row.id, user.id)
      .run();
  }

  await c.env.DB.prepare('DELETE FROM bookmark_tags WHERE tag_id = ?').bind(id).run();
  await c.env.DB.prepare('UPDATE tags SET deleted_at = ?, server_updated_at = ? WHERE id = ?')
    .bind(serverUpdatedAt, serverUpdatedAt, id)
    .run();

  return c.json({ ok: true });
});

export default tagRoutes;
