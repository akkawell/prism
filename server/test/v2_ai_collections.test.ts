import { describe, expect, it, vi } from 'vitest';
import { classifyBookmarkWithAi, getUserAiUsage } from '../src/ai/classifier';
import { app } from '../src/index';
import { parseSearchIntent } from '../src/utils/intent';
import { createMockExecutionContext, createTestEnv } from './mockEnv';

describe('V2 intent search, Workers AI cache & quota, and smart collections', () => {
  it('parses natural search intents like "tts 文章" and "ai 项目"', () => {
    expect(parseSearchIntent('tts 文章')).toEqual({
      query: 'tts',
      types: ['article'],
    });
    expect(parseSearchIntent('ai 项目')).toEqual({
      query: 'ai',
      types: ['github_repo', 'github_code', 'github_issue', 'github_gist'],
    });
    expect(parseSearchIntent('cloudflare')).toEqual({
      query: 'cloudflare',
      types: null,
    });
  });

  it('reuses url_ai_cache across users and enforces AI_DAILY_LIMIT', async () => {
    const runSpy = vi.fn(async () => ({
      response: '<think>reasoning</think>\n{"summary":"开源本地语音合成模型，支持中文克隆","tags":["TTS","AI","voice"]}',
    }));
    const env = createTestEnv({
      AI: { run: runSpy } as unknown as Ai,
      AI_DAILY_LIMIT: '1',
    });

    // Seed two users in D1 so FK passes for ai_usage_daily
    await env.DB.prepare(
      "INSERT INTO users (id, email, display_name, created_at, updated_at) VALUES ('u1', 'a@test.com', 'A', 1, 1)"
    ).run();
    await env.DB.prepare(
      "INSERT INTO users (id, email, display_name, created_at, updated_at) VALUES ('u2', 'b@test.com', 'B', 1, 1)"
    ).run();

    // 1st call for u1 invokes AI and populates url_ai_cache
    const r1 = await classifyBookmarkWithAi(env, {
      userId: 'u1',
      urlHash: 'hash-kokoro',
      url: 'https://example.com/kokoro',
      type: 'article',
      title: 'Kokoro Voice Model',
      description: 'Fast local speech synthesis',
      excerpt: '',
    });
    expect(r1.status).toBe('ok');
    expect(r1.cached).toBe(false);
    expect(r1.tags).toEqual(['tts', 'ai', 'voice']);
    expect(runSpy).toHaveBeenCalledTimes(1);

    // 2nd user saving same URL hits global cache without calling AI again
    const r2 = await classifyBookmarkWithAi(env, {
      userId: 'u2',
      urlHash: 'hash-kokoro',
      url: 'https://example.com/kokoro',
      type: 'article',
      title: 'Kokoro Voice Model',
      description: '',
      excerpt: '',
    });
    expect(r2.status).toBe('ok');
    expect(r2.cached).toBe(true);
    expect(runSpy).toHaveBeenCalledTimes(1);

    // u1 hits AI_DAILY_LIMIT=1 on a brand-new URL
    const r3 = await classifyBookmarkWithAi(env, {
      userId: 'u1',
      urlHash: 'hash-another',
      url: 'https://example.com/other',
      type: 'article',
      title: 'Another Article',
      description: '',
      excerpt: '',
    });
    expect(r3.status).toBe('skipped');
    expect((await getUserAiUsage(env, 'u1')).remaining).toBe(0);
  });

  it('computes counts for rule-based smart collections via API', async () => {
    const env = createTestEnv();
    const { ctx } = createMockExecutionContext();

    const loginRes = await app.request(
      '/api/auth/dev',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceName: 'Test', platform: 'web' }),
      },
      env,
      ctx
    );
    const { accessToken } = (await loginRes.json()) as { accessToken: string };
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    };

    // Create smart collection: AI 项目
    const colRes = await app.request(
      '/api/collections',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          name: 'AI 项目',
          icon: '🤖',
          rule: { types: ['github_repo'], tags: ['ai'] },
        }),
      },
      env,
      ctx
    );
    expect(colRes.status).toBe(201);

    // Save 1 matching GitHub repo + 1 article
    await app.request(
      '/api/bookmarks/quick',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ input: 'https://github.com/ollama/ollama', tags: ['ai'] }),
      },
      env,
      ctx
    );
    await app.request(
      '/api/bookmarks/quick',
      {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ input: 'https://example.com/tts-guide', tags: ['tts'] }),
      },
      env,
      ctx
    );

    const listRes = await app.request('/api/collections', { headers: authHeaders }, env, ctx);
    const listData = (await listRes.json()) as {
      collections: Array<{ name: string; count: number; rule: { tags: string[] } | null }>;
    };
    expect(listData.collections).toHaveLength(1);
    expect(listData.collections[0].name).toBe('AI 项目');
    expect(listData.collections[0].count).toBe(1);
  });
});
