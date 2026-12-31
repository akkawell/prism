import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import { nextUserServerTimestamp } from '../utils/clock';
import { uuidv7 } from '../utils/id';

const collectionRoutes = new Hono<AppEnv>();
collectionRoutes.use('*', requireAuth);

collectionRoutes.get('/', async (c) => {
  const user = c.get('user');
  const rows = await c.env.DB.prepare(
    `SELECT c.id, c.name, c.icon, c.sort_order, c.created_at, c.server_updated_at,
            COUNT(b.id) AS count
     FROM collections c
     LEFT JOIN bookmarks b ON b.collection_id = c.id AND b.deleted_at IS NULL
     WHERE c.user_id = ? AND c.deleted_at IS NULL
     GROUP BY c.id
     ORDER BY c.sort_order ASC, c.created_at ASC`
  )
    .bind(user.id)
    .all<{
      id: string;
      name: string;
      icon: string | null;
      sort_order: number;
      created_at: number;
      server_updated_at: number;
      count: number;
    }>();

  return c.json({
    collections: rows.results.map((r) => ({
      id: r.id,
      name: r.name,
      icon: r.icon,
      sortOrder: r.sort_order,
      count: r.count,
      createdAt: r.created_at,
      serverUpdatedAt: r.server_updated_at,
    })),
  });
});

collectionRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    icon?: string;
    sortOrder?: number;
  };
  const name = body.name?.trim();
  if (!name) return c.json({ error: 'Collection name is required' }, 400);

  const id = body.id?.trim() || uuidv7();
  const now = Date.now();
  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

  await c.env.DB.prepare(
    `INSERT INTO collections (id, user_id, name, icon, sort_order, created_at, server_updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`
  )
    .bind(id, user.id, name.slice(0, 60), body.icon ?? null, body.sortOrder ?? 0, now, serverUpdatedAt)
    .run();

  return c.json(
    {
      collection: {
        id,
        name: name.slice(0, 60),
        icon: body.icon ?? null,
        sortOrder: body.sortOrder ?? 0,
        count: 0,
        createdAt: now,
        serverUpdatedAt,
      },
    },
    201
  );
});

collectionRoutes.patch('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = (await c.req.json().catch(() => ({}))) as {
    name?: string;
    icon?: string | null;
    sortOrder?: number;
  };

  const existing = await c.env.DB.prepare(
    'SELECT id, name, icon, sort_order FROM collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<{ id: string; name: string; icon: string | null; sort_order: number }>();

  if (!existing) return c.json({ error: 'Collection not found' }, 404);

  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);
  const name = body.name?.trim() || existing.name;
  const icon = body.icon !== undefined ? body.icon : existing.icon;
  const sortOrder = body.sortOrder !== undefined ? body.sortOrder : existing.sort_order;

  await c.env.DB.prepare(
    'UPDATE collections SET name = ?, icon = ?, sort_order = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
  )
    .bind(name.slice(0, 60), icon, sortOrder, serverUpdatedAt, id, user.id)
    .run();

  return c.json({ collection: { id, name, icon, sortOrder, serverUpdatedAt } });
});

collectionRoutes.delete('/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);

  await c.env.DB.prepare(
    'UPDATE collections SET deleted_at = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
  )
    .bind(serverUpdatedAt, serverUpdatedAt, id, user.id)
    .run();
  await c.env.DB.prepare(
    'UPDATE bookmarks SET collection_id = NULL, server_updated_at = ? WHERE collection_id = ? AND user_id = ?'
  )
    .bind(serverUpdatedAt, id, user.id)
    .run();

  return c.json({ ok: true });
});

export default collectionRoutes;
