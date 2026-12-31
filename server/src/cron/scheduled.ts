import { enrichBookmarkById, runAiClassifyForBookmark } from '../adapters/enricher';
import type { Env } from '../env';
import { nextUserServerTimestamp } from '../utils/clock';
import { safeJsonParse } from '../utils/tags';

/**
 * Processes queued bookmarks (from bulk HTML or GitHub Stars imports)
 * in safe batches so Worker subrequest limits are never exceeded.
 */
export async function processQueuedBookmarks(env: Env, batchSize = 15): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT id FROM bookmarks
     WHERE deleted_at IS NULL AND meta_status = 'queued'
     ORDER BY created_at ASC
     LIMIT ?`
  )
    .bind(batchSize)
    .all<{ id: string }>();

  let processed = 0;
  for (const row of rows.results) {
    await enrichBookmarkById(env, row.id);
    processed++;
  }
  return processed;
}

/**
 * Refreshes star counts, pushed_at timestamps, and archived status
 * for the stalest GitHub repository bookmarks.
 */
export async function refreshStaleGitHubRepos(env: Env, limit = 20): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT id, user_id, meta_json FROM bookmarks
     WHERE deleted_at IS NULL AND type = 'github_repo'
     ORDER BY COALESCE(json_extract(meta_json, '$.lastCheckedAt'), 0) ASC
     LIMIT ?`
  )
    .bind(limit)
    .all<{ id: string; user_id: string; meta_json: string }>();

  if (rows.results.length === 0) return 0;

  const headers: Record<string, string> = {
    'User-Agent': 'Prism-Bookmark-Worker/1.0',
    Accept: 'application/vnd.github+json',
  };
  if (env.GITHUB_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN.trim()}`;
  }

  let updatedCount = 0;
  for (const row of rows.results) {
    const meta = safeJsonParse<Record<string, unknown>>(row.meta_json, {});
    const owner = typeof meta.owner === 'string' ? meta.owner : null;
    const repo = typeof meta.repo === 'string' ? meta.repo : null;
    if (!owner || !repo) continue;

    try {
      const resp = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
        headers,
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) continue;

      const data = (await resp.json()) as {
        stargazers_count?: number;
        forks_count?: number;
        archived?: boolean;
        pushed_at?: string;
        language?: string | null;
      };

      const nextMeta = {
        ...meta,
        stars: data.stargazers_count ?? meta.stars,
        forks: data.forks_count ?? meta.forks,
        archived: Boolean(data.archived),
        language: data.language ?? meta.language,
        pushedAt: data.pushed_at ? Date.parse(data.pushed_at) : meta.pushedAt,
        lastCheckedAt: Date.now(),
      };

      const ts = await nextUserServerTimestamp(env.DB, row.user_id);
      await env.DB.prepare(
        'UPDATE bookmarks SET meta_json = ?, server_updated_at = ? WHERE id = ? AND user_id = ?'
      )
        .bind(JSON.stringify(nextMeta), ts, row.id, row.user_id)
        .run();
      updatedCount++;
    } catch {
      // skip transient failures
    }
  }

  return updatedCount;
}

export async function processPendingAiClassification(env: Env, batchSize = 10): Promise<number> {
  const rows = await env.DB.prepare(
    `SELECT id FROM bookmarks
     WHERE deleted_at IS NULL AND ai_status = 'pending'
     ORDER BY created_at DESC
     LIMIT ?`
  )
    .bind(batchSize)
    .all<{ id: string }>();

  let count = 0;
  for (const row of rows.results) {
    await runAiClassifyForBookmark(env, row.id);
    count++;
  }
  return count;
}

export async function handleScheduled(controller: ScheduledController, env: Env): Promise<void> {
  if (controller.cron === '0 3 * * SUN') {
    await refreshStaleGitHubRepos(env, env.GITHUB_TOKEN ? 40 : 10);
  } else {
    await processQueuedBookmarks(env, 12);
    await processPendingAiClassification(env, 8);
  }
}
