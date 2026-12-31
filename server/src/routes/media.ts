import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';

const mediaRoutes = new Hono<AppEnv>();
mediaRoutes.use('*', requireAuth);

mediaRoutes.get('/*', async (c) => {
  const user = c.get('user');
  const key = c.req.path.replace(/^\/api\/media\//, '');
  if (!key || key.includes('..')) {
    return c.json({ error: 'Invalid media key' }, 400);
  }

  // Only allow reading shared favicons or user-owned snapshots
  if (key.startsWith('snapshots/')) {
    const row = await c.env.DB.prepare(
      'SELECT id FROM bookmarks WHERE snapshot_key = ? AND user_id = ? LIMIT 1'
    )
      .bind(key, user.id)
      .first<{ id: string }>();
    if (!row) return c.json({ error: 'Forbidden' }, 403);
  } else if (!key.startsWith('favicons/')) {
    return c.json({ error: 'Forbidden' }, 403);
  }

  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = new Request(c.req.url, { method: 'GET' });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  const obj = await c.env.BUCKET.get(key);
  if (!obj) {
    return c.json({ error: 'Not found' }, 404);
  }

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'private, max-age=31536000, immutable');
  const response = new Response(obj.body, { headers });

  if (cache) {
    c.executionCtx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
});

export default mediaRoutes;
