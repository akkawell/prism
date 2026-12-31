import { Hono } from 'hono';
import { requireAuth } from '../auth/middleware';
import type { AppEnv } from '../env';
import { nextUserServerTimestamp } from '../utils/clock';
import { upsertBookmarkFts } from '../utils/fts';
import { sha256Hex, uuidv7 } from '../utils/id';
import { normalizeTagList, syncBookmarkTags } from '../utils/tags';
import { normalizeBookmarkUrl } from '../utils/url';

const githubRoutes = new Hono<AppEnv>();
githubRoutes.use('*', requireAuth);

interface GitHubStarredRepo {
  full_name: string;
  name: string;
  html_url: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  topics?: string[];
  archived: boolean;
  pushed_at: string | null;
  default_branch: string;
  license?: { spdx_id?: string | null } | null;
  owner: { login: string; avatar_url?: string };
}

githubRoutes.post('/import-stars', async (c) => {
  const user = c.get('user');
  const body = (await c.req.json().catch(() => ({}))) as {
    username?: string;
    token?: string;
    tags?: string[];
    maxPages?: number;
  };

  const username = body.username?.trim();
  if (!username || !/^[a-zA-Z0-9-]+$/.test(username)) {
    return c.json({ error: 'Valid GitHub username is required' }, 400);
  }

  const maxPages = Math.min(Math.max(body.maxPages ?? 3, 1), 5);
  const authToken = body.token?.trim() || c.env.GITHUB_TOKEN?.trim();
  const extraTags = normalizeTagList(body.tags);

  const headers: Record<string, string> = {
    'User-Agent': 'Prism-Bookmark-Worker/1.0',
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  let imported = 0;
  let skipped = 0;

  for (let page = 1; page <= maxPages; page++) {
    const resp = await fetch(
      `https://api.github.com/users/${username}/starred?per_page=100&page=${page}`,
      {
        headers,
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!resp.ok) {
      if (page === 1) {
        return c.json(
          { error: `GitHub API returned ${resp.status} (${resp.statusText})` },
          resp.status === 404 ? 404 : 502
        );
      }
      break;
    }

    const repos = (await resp.json()) as GitHubStarredRepo[];
    if (!Array.isArray(repos) || repos.length === 0) break;

    for (const repo of repos) {
      const normalized = normalizeBookmarkUrl(repo.html_url);
      const urlHash = await sha256Hex(normalized.canonicalUrl);
      const exists = await c.env.DB.prepare(
        'SELECT id FROM bookmarks WHERE user_id = ? AND url_hash = ?'
      )
        .bind(user.id, urlHash)
        .first<{ id: string }>();

      if (exists) {
        skipped++;
        continue;
      }

      const id = uuidv7();
      const now = Date.now();
      const serverUpdatedAt = await nextUserServerTimestamp(c.env.DB, user.id);
      const meta = {
        owner: repo.owner.login,
        repo: repo.name,
        defaultBranch: repo.default_branch ?? 'main',
        language: repo.language ?? null,
        stars: repo.stargazers_count ?? 0,
        forks: repo.forks_count ?? 0,
        license:
          repo.license?.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
            ? repo.license.spdx_id
            : null,
        topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 20) : [],
        archived: Boolean(repo.archived),
        pushedAt: repo.pushed_at ? Date.parse(repo.pushed_at) : null,
        avatarUrl: repo.owner.avatar_url ?? null,
      };

      await c.env.DB.prepare(
        `INSERT INTO bookmarks (
           id, user_id, url, raw_url, url_hash, domain, type, title, description, note,
           tags_json, meta_json, favicon_key, cover_key, is_unread, is_starred, is_archived,
           meta_status, created_at, server_updated_at, deleted_at
         ) VALUES (?, ?, ?, ?, ?, 'github.com', 'github_repo', ?, ?, '', ?, ?, ?, ?, 0, 1, 0, 'queued', ?, ?, NULL)`
      )
        .bind(
          id,
          user.id,
          normalized.canonicalUrl,
          repo.html_url,
          urlHash,
          repo.full_name,
          repo.description ?? '',
          JSON.stringify(extraTags),
          JSON.stringify(meta),
          'https://github.githubassets.com/favicons/favicon.svg',
          repo.owner.avatar_url ?? null,
          now,
          serverUpdatedAt
        )
        .run();

      await syncBookmarkTags(c.env.DB, user.id, id, extraTags, serverUpdatedAt);
      await upsertBookmarkFts(c.env.DB, {
        userId: user.id,
        bookmarkId: id,
        title: repo.full_name,
        description: repo.description ?? '',
        note: '',
        domain: 'github.com',
        tags: extraTags,
        topics: meta.topics,
      });
      imported++;
    }

    if (repos.length < 100) break;
  }

  return c.json({ imported, skipped });
});

export default githubRoutes;
