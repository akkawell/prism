import { afterEach, describe, expect, it, vi } from 'vitest';
import { app } from '../src/index';
import { createMockExecutionContext, createTestEnv } from './mockEnv';

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

async function loginDev(env: ReturnType<typeof createTestEnv>) {
  const { ctx } = createMockExecutionContext();
  const res = await app.request(
    '/api/auth/dev',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceName: 'Vitest', platform: 'web' }),
    },
    env,
    ctx
  );
  expect(res.status).toBe(200);
  const data = (await res.json()) as { accessToken: string; refreshToken: string };
  return data;
}

describe('Bookmark Worker API end-to-end', () => {
  it('blocks /api/auth/dev when DEV_AUTH_BYPASS is false', async () => {
    const env = createTestEnv({ DEV_AUTH_BYPASS: 'false' });
    const { ctx } = createMockExecutionContext();
    const res = await app.request('/api/auth/dev', { method: 'POST' }, env, ctx);
    expect(res.status).toBe(403);
  });

  it('saves messy URL, enriches GitHub repo + README snapshot, and searches via FTS5', async () => {
    const env = createTestEnv();
    const { accessToken } = await loginDev(env);
    const { ctx, flush } = createMockExecutionContext();

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url === 'https://api.github.com/repos/honojs/hono') {
        return new Response(
          JSON.stringify({
            full_name: 'honojs/hono',
            description: 'Ultrafast Web framework for Cloudflare Workers',
            stargazers_count: 23450,
            forks_count: 680,
            language: 'TypeScript',
            license: { spdx_id: 'MIT' },
            topics: ['cloudflare-workers', 'router'],
            archived: false,
            pushed_at: '2026-12-20T10:00:00Z',
            default_branch: 'main',
            owner: { avatar_url: 'https://avatars.githubusercontent.com/u/1?v=4' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (url === 'https://api.github.com/repos/honojs/hono/readme') {
        return new Response(
          '# Hono\n\n![Banner](./docs/banner.png)\n\n快速构建边缘端书签应用。Run `wrangler deploy`!',
          { status: 200, headers: { 'content-type': 'text/plain' } }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;

    // 1. Quick-save messy share string
    const saveRes = await app.request(
      '/api/bookmarks/quick',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          input: '【超赞框架】https://github.com/honojs/hono?utm_source=wechat。打开看看',
          tags: ['backend'],
        }),
      },
      env,
      ctx
    );
    expect(saveRes.status).toBe(201);
    const saved = (await saveRes.json()) as {
      bookmark: { id: string; type: string; url: string };
      existed: boolean;
    };
    expect(saved.existed).toBe(false);
    expect(saved.bookmark.type).toBe('github_repo');
    expect(saved.bookmark.url).toBe('https://github.com/honojs/hono');

    await flush();

    // 2. Verify idempotent dedup merges tags
    const dupRes = await app.request(
      '/api/bookmarks/quick',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          input: 'https://github.com/honojs/hono/',
          tags: ['edge'],
        }),
      },
      env,
      ctx
    );
    const dupData = (await dupRes.json()) as { bookmark: { tags: string[] }; existed: boolean };
    expect(dupData.existed).toBe(true);
    expect(dupData.bookmark.tags).toEqual(['backend', 'edge']);

    // 3. Search Chinese text inside README snapshot via FTS5 + language filter
    const listRes = await app.request(
      '/api/bookmarks?view=github&language=TypeScript&sort=stars&q=' +
        encodeURIComponent('边缘端书签') +
        '&includeStats=1',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      env,
      ctx
    );
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as {
      bookmarks: Array<{ id: string; meta: { stars: number; language: string }; hasSnapshot: boolean }>;
      counts: { github: number };
    };
    expect(list.bookmarks).toHaveLength(1);
    expect(list.bookmarks[0].meta.stars).toBe(23450);
    expect(list.bookmarks[0].hasSnapshot).toBe(true);
    expect(list.counts.github).toBe(1);

    // 4. Verify R2 gzipped README snapshot has rewritten relative image URL
    const snapRes = await app.request(
      `/api/bookmarks/${saved.bookmark.id}/snapshot`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      env,
      ctx
    );
    expect(snapRes.status).toBe(200);
    const snap = (await snapRes.json()) as { format: string; content: string };
    expect(snap.format).toBe('markdown');
    expect(snap.content).toContain(
      'https://raw.githubusercontent.com/honojs/hono/main/docs/banner.png'
    );
  });

  it('supports delta sync push/pull cursor and Netscape HTML import/export', async () => {
    const env = createTestEnv();
    const { accessToken } = await loginDev(env);
    const { ctx } = createMockExecutionContext();

    // Import HTML
    const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
      <DL><p>
        <DT><H3>Frontend</H3>
        <DL><p>
          <DT><A HREF="https://react.dev/" ADD_DATE="1700000000" TAGS="react,ui">React Docs</A>
        </DL><p>
      </DL><p>`;

    const importRes = await app.request(
      '/api/import',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ html }),
      },
      env,
      ctx
    );
    expect(importRes.status).toBe(200);
    const imp = (await importRes.json()) as { imported: number };
    expect(imp.imported).toBe(1);

    // Delta sync from cursor=0
    const syncRes1 = await app.request(
      '/api/sync',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ cursor: 0 }),
      },
      env,
      ctx
    );
    const s1 = (await syncRes1.json()) as {
      bookmarks: Array<{ id: string; url: string }>;
      collections: Array<{ name: string }>;
      nextCursor: number;
    };
    expect(s1.bookmarks).toHaveLength(1);
    expect(s1.collections[0].name).toBe('Frontend');
    expect(s1.nextCursor).toBeGreaterThan(0);

    // Push delete tombstone & pull incremental delta
    const syncRes2 = await app.request(
      '/api/sync',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          cursor: s1.nextCursor,
          mutations: {
            bookmarks: [{ id: s1.bookmarks[0].id, action: 'delete' }],
          },
        }),
      },
      env,
      ctx
    );
    const s2 = (await syncRes2.json()) as {
      bookmarks: Array<{ id: string; deletedAt: number | null }>;
    };
    expect(s2.bookmarks).toHaveLength(1);
    expect(s2.bookmarks[0].deletedAt).not.toBeNull();
  });
});
