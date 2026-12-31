import { Hono } from 'hono';
import { getUserAiUsage } from '../ai/classifier';
import { runAiClassifyForBookmark } from '../adapters/enricher';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';

const aiRoutes = new Hono<AppEnv>();
aiRoutes.use('*', requireAuth);

aiRoutes.get('/usage', async (c) => {
  const user = c.get('user');
  const usage = await getUserAiUsage(c.env, user.id);
  return c.json({
    ...usage,
    enabled: Boolean(c.env.AI || (c.env.AI_BASE_URL && c.env.AI_API_KEY)),
    model: c.env.AI_MODEL || '@cf/qwen/qwen3-30b-a3b-fp8',
  });
});

aiRoutes.post('/classify/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const own = await c.env.DB.prepare(
    'SELECT id FROM bookmarks WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<{ id: string }>();

  if (!own) return c.json({ error: 'Bookmark not found' }, 404);
  const result = await runAiClassifyForBookmark(c.env, id, { force: true });
  return c.json({ result });
});

aiRoutes.post('/backfill', async (c) => {
  const user = c.get('user');
  const res = await c.env.DB.prepare(
    `UPDATE bookmarks
     SET ai_status = 'pending'
     WHERE user_id = ? AND deleted_at IS NULL AND (ai_status = 'none' OR ai_status = 'failed' OR ai_status = 'skipped')`
  )
    .bind(user.id)
    .run();

  const queued = res.meta?.changes ?? 0;

  // Kick off up to 5 inline via waitUntil so users see immediate progress
  const batch = await c.env.DB.prepare(
    `SELECT id FROM bookmarks WHERE user_id = ? AND deleted_at IS NULL AND ai_status = 'pending' ORDER BY created_at DESC LIMIT 5`
  )
    .bind(user.id)
    .all<{ id: string }>();

  if (batch.results.length > 0) {
    c.executionCtx.waitUntil(
      (async () => {
        for (const r of batch.results) {
          await runAiClassifyForBookmark(c.env, r.id);
        }
      })()
    );
  }

  return c.json({ queued, immediate: batch.results.length });
});

export default aiRoutes;
