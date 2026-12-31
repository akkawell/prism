import type { Env } from '../env';
import { normalizeTagList, safeJsonParse } from '../utils/tags';

export interface AiClassifyInput {
  userId: string;
  urlHash: string;
  url: string;
  type: string;
  title: string;
  description: string;
  excerpt: string;
  topics?: string[];
  existingVocab?: string[];
}

export interface AiClassifyResult {
  summary: string;
  tags: string[];
  model: string;
  cached: boolean;
  status: 'ok' | 'failed' | 'skipped';
}

const DEFAULT_PRIMARY_MODEL = '@cf/qwen/qwen3-30b-a3b-fp8';
const DEFAULT_FALLBACK_MODEL = '@cf/meta/llama-3.1-8b-instruct-fp8';
const DEFAULT_DAILY_LIMIT = 30;

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function getUserAiUsage(
  env: Env,
  userId: string
): Promise<{ used: number; limit: number; remaining: number; dayUtc: string }> {
  const limit = Math.max(parseInt(env.AI_DAILY_LIMIT ?? `${DEFAULT_DAILY_LIMIT}`, 10) || DEFAULT_DAILY_LIMIT, 0);
  const dayUtc = todayUtc();
  const row = await env.DB.prepare(
    'SELECT count FROM ai_usage_daily WHERE user_id = ? AND day_utc = ?'
  )
    .bind(userId, dayUtc)
    .first<{ count: number }>();
  const used = row?.count ?? 0;
  return { used, limit, remaining: Math.max(limit - used, 0), dayUtc };
}

async function consumeAiQuota(env: Env, userId: string): Promise<boolean> {
  const usage = await getUserAiUsage(env, userId);
  if (usage.used >= usage.limit) return false;

  await env.DB.prepare(
    `INSERT INTO ai_usage_daily (user_id, day_utc, count) VALUES (?, ?, 1)
     ON CONFLICT(user_id, day_utc) DO UPDATE SET count = count + 1`
  )
    .bind(userId, usage.dayUtc)
    .run();
  return true;
}

function buildPrompts(input: AiClassifyInput): { system: string; user: string } {
  const vocabHint = input.existingVocab?.length
    ? `优先从用户已有标签词典中复用相关词（避免同义词分裂）：${input.existingVocab.slice(0, 80).join(', ')}。`
    : '';

  const system = [
    '你是一个极简书签归类助手。根据给定网页或 GitHub 项目的标题、简介和内容片段，输出严格合法的 JSON 对象（不要 Markdown 代码块、不要多余解释）：',
    '{"summary": "一句话简洁中文摘要（15~55字，说明核心用途/观点）", "tags": ["2到4个小写简洁主题标签"]}',
    '规则：',
    '1. 主题标签用简短常见英文小写或中文（如 ai, tts, voice, llm, rust, cloudflare, flutter, design, agent, frontend）。',
    '2. 识别隐含主题：如 Kokoro/Fish Speech/Edge-TTS 归为 tts/ai，vLLM/Ollama/Dify 归为 ai/llm。',
    vocabHint,
  ]
    .filter(Boolean)
    .join('\n');

  const contentLines = [
    `URL: ${input.url}`,
    `类型: ${input.type}`,
    `标题: ${input.title}`,
    input.description ? `简介: ${input.description.slice(0, 400)}` : '',
    input.topics?.length ? `Topics: ${input.topics.slice(0, 15).join(', ')}` : '',
    input.excerpt ? `内容片段: ${input.excerpt.slice(0, 2200)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return { system, user: contentLines };
}

function extractJsonObject(raw: string): { summary?: string; tags?: string[] } | null {
  if (!raw) return null;
  // Strip <think>...</think> reasoning blocks emitted by Qwen3 reasoning models
  const stripped = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const start = stripped.indexOf('{');
  const end = stripped.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  try {
    return JSON.parse(stripped.slice(start, end + 1)) as { summary?: string; tags?: string[] };
  } catch {
    return null;
  }
}

async function runWorkersAiModel(
  ai: Ai,
  model: string,
  system: string,
  user: string
): Promise<string> {
  const res = (await ai.run(model as keyof AiModels, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: 320,
    temperature: 0.2,
  } as never)) as { response?: string; choices?: Array<{ message?: { content?: string } }> };

  if (typeof res?.response === 'string') return res.response;
  const msg = res?.choices?.[0]?.message?.content;
  return typeof msg === 'string' ? msg : '';
}

async function runOpenAiCompatible(
  env: Env,
  system: string,
  user: string
): Promise<{ text: string; model: string }> {
  const baseUrl = (env.AI_BASE_URL ?? '').replace(/\/+$/, '');
  const model = env.AI_MODEL?.trim() || 'gpt-4o-mini';
  const resp = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.AI_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 320,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!resp.ok) {
    throw new Error(`External AI HTTP ${resp.status}`);
  }
  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  return { text: data.choices?.[0]?.message?.content ?? '', model };
}

export async function classifyBookmarkWithAi(
  env: Env,
  input: AiClassifyInput
): Promise<AiClassifyResult> {
  // 1. Check global URL-level AI cache first (zero extra AI cost when multiple users save same URL)
  const cached = await env.DB.prepare(
    'SELECT summary, tags_json, model FROM url_ai_cache WHERE url_hash = ?'
  )
    .bind(input.urlHash)
    .first<{ summary: string; tags_json: string; model: string }>();

  if (cached && (cached.summary || cached.tags_json !== '[]')) {
    return {
      summary: cached.summary,
      tags: safeJsonParse<string[]>(cached.tags_json, []),
      model: cached.model,
      cached: true,
      status: 'ok',
    };
  }

  const hasExternal = Boolean(env.AI_BASE_URL?.trim() && env.AI_API_KEY?.trim());
  if (!hasExternal && !env.AI) {
    return { summary: '', tags: [], model: '', cached: false, status: 'skipped' };
  }

  // 2. Enforce per-user daily AI quota
  const allowed = await consumeAiQuota(env, input.userId);
  if (!allowed) {
    return { summary: '', tags: [], model: '', cached: false, status: 'skipped' };
  }

  const { system, user } = buildPrompts(input);
  let rawText = '';
  let usedModel = '';

  try {
    if (hasExternal) {
      const out = await runOpenAiCompatible(env, system, user);
      rawText = out.text;
      usedModel = out.model;
    } else if (env.AI) {
      const primary = env.AI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
      const fallback = env.AI_FALLBACK_MODEL?.trim() || DEFAULT_FALLBACK_MODEL;
      try {
        rawText = await runWorkersAiModel(env.AI, primary, system, user);
        usedModel = primary;
      } catch {
        rawText = await runWorkersAiModel(env.AI, fallback, system, user);
        usedModel = fallback;
      }
    }
  } catch {
    return { summary: '', tags: [], model: usedModel, cached: false, status: 'failed' };
  }

  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    return { summary: '', tags: [], model: usedModel, cached: false, status: 'failed' };
  }

  const summary = (parsed.summary ?? '').trim().slice(0, 120);
  const tags = normalizeTagList(Array.isArray(parsed.tags) ? parsed.tags : []).slice(0, 5);

  if (!summary && tags.length === 0) {
    return { summary: '', tags: [], model: usedModel, cached: false, status: 'failed' };
  }

  // 3. Persist in global URL cache for reuse across all users
  await env.DB.prepare(
    `INSERT INTO url_ai_cache (url_hash, summary, tags_json, model, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(url_hash) DO UPDATE SET
       summary = excluded.summary,
       tags_json = excluded.tags_json,
       model = excluded.model,
       created_at = excluded.created_at`
  )
    .bind(input.urlHash, summary, JSON.stringify(tags), usedModel, Date.now())
    .run();

  return { summary, tags, model: usedModel, cached: false, status: 'ok' };
}
