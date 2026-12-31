import type { BookmarkType } from './url';

export interface ParsedSearchIntent {
  query: string;
  types: BookmarkType[] | null;
}

const ARTICLE_KEYWORDS = new Set(['文章', '博客', '教程', 'article', 'articles', 'blog', 'post']);
const GITHUB_KEYWORDS = new Set(['项目', '开源', '仓库', '库', 'repo', 'repos', 'project', 'projects', 'github']);
const CODE_KEYWORDS = new Set(['代码', '源码', 'code', 'snippet']);
const ISSUE_KEYWORDS = new Set(['issue', 'pr', 'pull']);

/**
 * Lightweight natural intent splitter so queries like "tts 文章" or "ai 项目"
 * automatically translate into structured type filters + clean keyword search.
 */
export function parseSearchIntent(raw: string): ParsedSearchIntent {
  const trimmed = raw.trim();
  if (!trimmed) return { query: '', types: null };

  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 2) {
    return { query: trimmed, types: null };
  }

  let types: BookmarkType[] | null = null;
  const kept: string[] = [];

  for (const token of tokens) {
    const lower = token.toLowerCase();
    if (!types && ARTICLE_KEYWORDS.has(lower)) {
      types = ['article'];
      continue;
    }
    if (!types && GITHUB_KEYWORDS.has(lower)) {
      types = ['github_repo', 'github_code', 'github_issue', 'github_gist'];
      continue;
    }
    if (!types && CODE_KEYWORDS.has(lower)) {
      types = ['github_code', 'github_gist'];
      continue;
    }
    if (!types && ISSUE_KEYWORDS.has(lower)) {
      types = ['github_issue'];
      continue;
    }
    kept.push(token);
  }

  return {
    query: kept.join(' ').trim(),
    types,
  };
}
