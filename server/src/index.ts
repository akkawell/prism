import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { handleScheduled } from './cron/scheduled';
import type { AppEnv, Env } from './env';
import aiRoutes from './routes/ai';
import authRoutes from './routes/auth';
import bookmarkRoutes from './routes/bookmarks';
import collectionRoutes from './routes/collections';
import githubRoutes from './routes/github';
import importExportRoutes from './routes/importExport';
import mediaRoutes from './routes/media';
import syncRoutes from './routes/sync';
import tagRoutes from './routes/tags';

export const app = new Hono<AppEnv>();

app.use(
  '/api/*',
  cors({
    origin: (origin) => origin || '*',
    credentials: true,
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  })
);

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'prism-server', time: Date.now() });
});

app.route('/api/ai', aiRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/bookmarks', bookmarkRoutes);
app.route('/api/collections', collectionRoutes);
app.route('/api/tags', tagRoutes);
app.route('/api/sync', syncRoutes);
app.route('/api/github', githubRoutes);
app.route('/api/media', mediaRoutes);
app.route('/api', importExportRoutes);

app.notFound((c) => {
  if (c.req.path.startsWith('/api/')) {
    return c.json({ error: 'Not found' }, 404);
  }
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

app.onError((err, c) => {
  console.error('Unhandled worker error:', err);
  return c.json({ error: err.message || 'Internal server error' }, 500);
});

export default {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(handleScheduled(controller, env));
  },
};
