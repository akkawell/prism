import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import type { CollectionRule } from '../utils/bookmarkRow';
import { nextUserServerTimestamp } from '../utils/clock';
import { uuidv7 } from '../utils/id';
import { safeJsonParse } from '../utils/tags';

const collectionRoutes = new Hono<AppEnv>();
collectionRoutes.use('*', requireAuth);

function matchesRule(
  bm: {
    type: string;
    tags_json: string;
    ai_tags_json: string;
    meta_json: string;
  },
  rule: CollectionRule
): boolean {
  if (rule.types?.length && !rule.types.includes(bm.type as never)) return false;

  const meta = safeJsonParse<Record<string, unknown>>(bm.meta_json, {});
  if (rule.excludeArchived && meta.archived === true) return false;

  if (rule.languages?.length) {
    const lang = typeof meta.language === 'string' ? meta.language : '';
    if (!rule.languages.some((l) => l.toLowerCase() === lang.toLowerCase())) return false;
  }

  if (rule.tags?.length) {
    const manual = safeJsonParse<string[]>(bm.tags_json, []);
    const ai = safeJsonParse<string[]>(bm.ai_tags_json, []);
    const topics = Array.isArray(meta.topics) ? (meta.topics as string[]) : [];
    const allTags = new Set([...manual, ...ai, ...topics].map((t) => String(t).toLowerCase()));
    if (!rule.tags.some((req) => allTags.has(req.toLowerCase()))) return false;
  }

  return true;
}

collectionRoutes.get('/', async (c) => {
  const user = c.get('user');
  const [colRows, bmRows] = await Promise.all([
    c.env.DB.prepare(
      `SELECT id, name, icon, color, rule_json, sort_order, created_at, server_updated_at
       FROM collections
       WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY sort_order ASC, created_at ASC`
    )
      .bind(user.id)
      .all<{
        id: string;
        name: string;
        icon: string | null;
        color: string | null;
        rule_json: string | null;
        sort_order: number;
        created_at: number;
        server_updated_at: number;
      }>(),
    c.env.DB.prepare(
      `SELECT id, collection_id, type, tags_json, ai_tags_json, meta_json
       FROM bookmarks
       WHERE user_id = ? AND deleted_at IS NULL`
    )
      .bind(user.id)
      .all<{
        id: string;
        collection_id: string | null;
        type: string;
        tags_json: string;
        ai_tags_json: string;
        meta_json: string;
      }>(),
  ]);

  const collections = colRows.results.map((r) => {
    const rule = r.rule_json ? safeJsonParse<CollectionRule | null>(r.rule_json, null) : null;
    const isSmart = Boolean(
      rule && (rule.types?.length || rule.tags?.length || rule.languages?.length || rule.excludeArchived)
    );
    const count = isSmart
      ? bmRows.results.filter((bm) => matchesRule(bm, rule!)).length
      : bmRows.results.filter((bm) => bm.collection_id === r.id).length;

    return {
      id: r.id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      rule: isSmart ? rule : null,
      sortOrder: r.sort_order,
      count,
      createdAt: r.created_at,
      serverUpdatedAt: r.server_updated_at,
    };
  });

  return c.json({ collections });
});

collectionRoutes.post('/', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    icon?: string;
    color?: string;
    rule?: CollectionRule | null;
    sortOrder?: number;
  };
  const name = body.name?.trim();
  if (!name) return c.json({ error: 'Collection name is required' }, 400);

  const id = body.id?.trim() || uuidv7();
  const now = Date.now();
  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);
  const ruleJson = body.rule ? JSON.stringify(body.rule) : null;

  await c.env.DB.prepare(
    `INSERT INTO collections (id, user_id, name, icon, color, rule_json, sort_order, created_at, server_updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
  )
    .bind(
      id,
      user.id,
      name.slice(0, 60),
      body.icon ?? null,
      body.color ?? null,
      ruleJson,
      body.sortOrder ?? 0,
      now,
      serverUpdatedAt
    )
    .run();

  return c.json(
    {
      collection: {
        id,
        name: name.slice(0, 60),
        icon: body.icon ?? null,
        color: body.color ?? null,
        rule: body.rule ?? null,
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
    color?: string | null;
    rule?: CollectionRule | null;
    sortOrder?: number;
  };

  const existing = await c.env.DB.prepare(
    'SELECT id, name, icon, color, rule_json, sort_order FROM collections WHERE id = ? AND user_id = ? AND deleted_at IS NULL'
  )
    .bind(id, user.id)
    .first<{
      id: string;
      name: string;
      icon: string | null;
      color: string | null;
      rule_json: string | null;
      sort_order: number;
    }>();

  if (!existing) return c.json({ error: 'Collection not found' }, 404);

  const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);
  const name = body.name?.trim() || existing.name;
  const icon = body.icon !== undefined ? body.icon : existing.icon;
  const color = body.color !== undefined ? body.color : existing.color;
  const ruleJson =
    body.rule !== undefined ? (body.rule ? JSON.stringify(body.rule) : null) : existing.rule_json;
  const sortOrder = body.sortOrder !== undefined ? body.sortOrder : existing.sort_order;

  await c.env.DB.prepare(
    'UPDATE collections SET name = ?, icon = ?, color = ?, rule_json = ?, sort_order = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
  )
    .bind(name.slice(0, 60), icon, color, ruleJson, sortOrder, serverUpdatedAt, id, user.id)
    .run();

  return c.json({
    collection: {
      id,
      name,
      icon,
      color,
      rule: ruleJson ? safeJsonParse(ruleJson, null) : null,
      sortOrder,
      serverUpdatedAt,
    },
  });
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
