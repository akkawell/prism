import type { Env } from '../env';
import { stripMarkdownForSearch } from '../utils/fts';
import { classifyUrlType } from '../utils/url';
import type { EnrichResult, LinkAdapter } from './types';

const GH_API = 'https://api.github.com';
const USER_AGENT = 'Prism-Bookmark-Worker/1.0';
const MAX_CODE_BYTES = 200 * 1024;

const LANGUAGE_COLORS: Record<string, string> = {
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Rust: '#dea584',
  Dart: '#00B4AB',
  Python: '#3572A5',
  Go: '#00ADD8',
  Swift: '#F05138',
  Kotlin: '#A97BFF',
  Java: '#b07219',
  C: '#555555',
  'C++': '#f34b7d',
  'C#': '#178600',
  Ruby: '#701516',
  PHP: '#4F5D95',
  Shell: '#89e051',
  Vue: '#41b883',
  HTML: '#e34c26',
  CSS: '#563d7c',
  Zig: '#ec915c',
};

const EXT_LANG: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  rs: 'rust',
  dart: 'dart',
  py: 'python',
  go: 'go',
  swift: 'swift',
  kt: 'kotlin',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  h: 'c',
  sql: 'sql',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  sh: 'bash',
  md: 'markdown',
  css: 'css',
  html: 'html',
  vue: 'vue',
};

function ghHeaders(env: Env, accept = 'application/vnd.github+json'): HeadersInit {
  const headers: Record<string, string> = {
    'User-Agent': USER_AGENT,
    Accept: accept,
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (env.GITHUB_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${env.GITHUB_TOKEN.trim()}`;
  }
  return headers;
}

/**
 * Rewrites relative Markdown image/link paths inside README files so offline
 * snapshots rendered in Web & Flutter load assets reliably from raw.githubusercontent.com.
 */
export function rewriteReadmeRelativeUrls(
  markdown: string,
  owner: string,
  repo: string,
  branch: string
): string {
  const rawBase = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/`;
  const blobBase = `https://github.com/${owner}/${repo}/blob/${branch}/`;

  // Rewrite Markdown image URLs: ![alt](./path/to/img.png)
  let out = markdown.replace(/!\[([^\]]*)\]\(([^)\s]+)(\s+"[^"]*")?\)/g, (full, alt, target, title = '') => {
    if (/^(https?:|data:|mailto:|#)/i.test(target)) return full;
    const cleaned = target.replace(/^\.?\//, '');
    return `![${alt}](${rawBase}${cleaned}${title})`;
  });

  // Rewrite HTML <img src="./..."> tags
  out = out.replace(/(<img\b[^>]*\bsrc=["'])([^"']+)(["'])/gi, (full, prefix, target, suffix) => {
    if (/^(https?:|data:)/i.test(target)) return full;
    const cleaned = target.replace(/^\.?\//, '');
    return `${prefix}${rawBase}${cleaned}${suffix}`;
  });

  // Rewrite Markdown relative links: [text](./docs/guide.md)
  out = out.replace(/(?<!!)\[([^\]]+)\]\(([^)\s]+)(\s+"[^"]*")?\)/g, (full, text, target, title = '') => {
    if (/^(https?:|data:|mailto:|#)/i.test(target)) return full;
    const cleaned = target.replace(/^\.?\//, '');
    return `[${text}](${blobBase}${cleaned}${title})`;
  });

  return out;
}

function parseLineHash(hash: string): { startLine: number | null; endLine: number | null } {
  const match = hash.match(/^#L(\d+)(?:-L(\d+))?$/i);
  if (!match) return { startLine: null, endLine: null };
  const start = parseInt(match[1], 10);
  const end = match[2] ? parseInt(match[2], 10) : start;
  return {
    startLine: Number.isFinite(start) ? start : null,
    endLine: Number.isFinite(end) ? end : start,
  };
}

function extractCodeSnippet(
  code: string,
  startLine: number | null,
  endLine: number | null
): string {
  const lines = code.split(/\r?\n/);
  if (startLine && startLine >= 1 && startLine <= lines.length) {
    const end = Math.min(lines.length, Math.max(startLine, endLine ?? startLine));
    const sliceStart = Math.max(0, startLine - 1);
    const sliceEnd = Math.min(lines.length, Math.max(end, sliceStart + 1), sliceStart + 40);
    return lines.slice(sliceStart, sliceEnd).join('\n');
  }
  return lines.slice(0, 30).join('\n');
}

function guessLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  return EXT_LANG[ext] ?? '';
}

export class GitHubAdapter implements LinkAdapter {
  name = 'github';

  match(url: URL): boolean {
    const host = url.hostname.toLowerCase();
    if (host === 'gist.github.com') return true;
    if (host === 'github.com' || host === 'www.github.com') {
      const t = classifyUrlType(url);
      return t !== 'article';
    }
    return false;
  }

  async enrich(url: URL, env: Env): Promise<EnrichResult> {
    const type = classifyUrlType(url);
    try {
      if (type === 'github_repo') return await this.enrichRepo(url, env);
      if (type === 'github_code') return await this.enrichCode(url, env);
      if (type === 'github_issue') return await this.enrichIssueOrPr(url, env);
      if (type === 'github_gist') return await this.enrichGist(url, env);
    } catch {
      return { type, status: 'failed' };
    }
    return { type: 'article', status: 'failed' };
  }

  private async enrichRepo(url: URL, env: Env): Promise<EnrichResult> {
    const parts = url.pathname.split('/').filter(Boolean);
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/, '');

    const repoResp = await fetch(`${GH_API}/repos/${owner}/${repo}`, {
      headers: ghHeaders(env),
      signal: AbortSignal.timeout(8000),
    });

    if (repoResp.ok) {
      const data = (await repoResp.json()) as {
        full_name?: string;
        description?: string | null;
        stargazers_count?: number;
        forks_count?: number;
        language?: string | null;
        license?: { spdx_id?: string | null } | null;
        topics?: string[];
        archived?: boolean;
        pushed_at?: string;
        default_branch?: string;
        owner?: { avatar_url?: string };
      };

      const defaultBranch = data.default_branch ?? 'main';
      let readmeContent: string | null = null;

      try {
        const readmeResp = await fetch(`${GH_API}/repos/${owner}/${repo}/readme`, {
          headers: ghHeaders(env, 'application/vnd.github.raw+json'),
          signal: AbortSignal.timeout(8000),
        });
        if (readmeResp.ok) {
          const raw = await readmeResp.text();
          readmeContent = rewriteReadmeRelativeUrls(raw.slice(0, 500_000), owner, repo, defaultBranch);
        }
      } catch {
        // Repo may have no README; keep repo metadata
      }

      const language = data.language ?? null;
      const topics = Array.isArray(data.topics) ? data.topics.slice(0, 20) : [];

      return {
        type: 'github_repo',
        title: data.full_name ?? `${owner}/${repo}`,
        description: data.description ?? '',
        faviconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
        coverUrl: data.owner?.avatar_url ?? null,
        snapshotContent: readmeContent,
        snapshotFormat: readmeContent ? 'markdown' : null,
        snapshotExcerpt: readmeContent ? stripMarkdownForSearch(readmeContent, 3000) : '',
        suggestedTopics: topics,
        meta: {
          owner,
          repo,
          defaultBranch,
          language,
          languageColor: language ? (LANGUAGE_COLORS[language] ?? '#8b949e') : null,
          stars: data.stargazers_count ?? 0,
          forks: data.forks_count ?? 0,
          license: data.license?.spdx_id && data.license.spdx_id !== 'NOASSERTION' ? data.license.spdx_id : null,
          topics,
          archived: Boolean(data.archived),
          pushedAt: data.pushed_at ? Date.parse(data.pushed_at) : null,
          avatarUrl: data.owner?.avatar_url ?? null,
        },
        status: 'ok',
      };
    }

    // Fallback when unauthenticated API quota is exhausted (403/429): try raw README directly
    let fallbackReadme: string | null = null;
    try {
      const rawResp = await fetch(`https://raw.githubusercontent.com/${owner}/${repo}/HEAD/README.md`, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(6000),
      });
      if (rawResp.ok) {
        const raw = await rawResp.text();
        fallbackReadme = rewriteReadmeRelativeUrls(raw.slice(0, 500_000), owner, repo, 'HEAD');
      }
    } catch {
      // ignore fallback error
    }

    return {
      type: 'github_repo',
      title: `${owner}/${repo}`,
      faviconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
      snapshotContent: fallbackReadme,
      snapshotFormat: fallbackReadme ? 'markdown' : null,
      snapshotExcerpt: fallbackReadme ? stripMarkdownForSearch(fallbackReadme, 3000) : '',
      meta: { owner, repo },
      status: fallbackReadme ? 'ok' : 'failed',
    };
  }

  private async enrichCode(url: URL, _env: Env): Promise<EnrichResult> {
    const parts = url.pathname.split('/').filter(Boolean);
    const owner = parts[0];
    const repo = parts[1];
    const ref = parts[3];
    const filePath = parts.slice(4).join('/');
    const { startLine, endLine } = parseLineHash(url.hash);

    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${filePath}`;
    const resp = await fetch(rawUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      return {
        type: 'github_code',
        title: `${owner}/${repo} · ${filePath}${url.hash}`,
        meta: { owner, repo, ref, filePath, startLine, endLine },
        status: 'failed',
      };
    }

    const buf = await resp.arrayBuffer();
    const content = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, MAX_CODE_BYTES));
    const language = guessLanguageFromPath(filePath);
    const snippet = extractCodeSnippet(content, startLine, endLine);
    const lineLabel = startLine
      ? endLine && endLine !== startLine
        ? `#L${startLine}-L${endLine}`
        : `#L${startLine}`
      : '';

    const snapshotMd = `# ${owner}/${repo} — \`${filePath}${lineLabel}\`\n\n\`\`\`${language}\n${content}\n\`\`\``;

    return {
      type: 'github_code',
      title: `${owner}/${repo} · ${filePath}${lineLabel}`,
      description: snippet.split('\n').slice(0, 3).join(' ').slice(0, 200),
      faviconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
      snapshotContent: snapshotMd,
      snapshotFormat: 'markdown',
      snapshotExcerpt: `${owner} ${repo} ${filePath} ${snippet}`.slice(0, 3000),
      meta: {
        owner,
        repo,
        ref,
        filePath,
        startLine,
        endLine,
        language,
        snippet,
      },
      status: 'ok',
    };
  }

  private async enrichIssueOrPr(url: URL, env: Env): Promise<EnrichResult> {
    const parts = url.pathname.split('/').filter(Boolean);
    const owner = parts[0];
    const repo = parts[1];
    const kind = parts[2]; // 'issues' | 'pull'
    const number = parts[3];

    const apiPath = kind === 'pull' ? `pulls/${number}` : `issues/${number}`;
    const resp = await fetch(`${GH_API}/repos/${owner}/${repo}/${apiPath}`, {
      headers: ghHeaders(env),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      return {
        type: 'github_issue',
        title: `${owner}/${repo}#${number}`,
        meta: { owner, repo, number: parseInt(number, 10), kind },
        status: 'failed',
      };
    }

    const data = (await resp.json()) as {
      title?: string;
      body?: string | null;
      state?: string;
      merged?: boolean;
      comments?: number;
      user?: { login?: string; avatar_url?: string };
      labels?: Array<{ name?: string }>;
      created_at?: string;
    };

    const effectiveState = kind === 'pull' && data.merged ? 'merged' : (data.state ?? 'open');
    const labelNames = (data.labels ?? [])
      .map((l) => l.name)
      .filter((n): n is string => Boolean(n));
    const body = data.body ?? '';
    const md = `# ${data.title ?? `${owner}/${repo}#${number}`}\n\n> ${owner}/${repo} #${number} · **${effectiveState.toUpperCase()}** · by @${data.user?.login ?? 'unknown'}\n\n${body}`;

    return {
      type: 'github_issue',
      title: `${data.title ?? ''} · ${owner}/${repo}#${number}`.trim(),
      description: stripMarkdownForSearch(body, 280),
      faviconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
      snapshotContent: md,
      snapshotFormat: 'markdown',
      snapshotExcerpt: stripMarkdownForSearch(`${data.title ?? ''} ${body}`, 3000),
      suggestedTopics: labelNames,
      meta: {
        owner,
        repo,
        number: parseInt(number, 10),
        kind: kind === 'pull' ? 'pr' : 'issue',
        state: effectiveState,
        author: data.user?.login ?? null,
        comments: data.comments ?? 0,
        labels: labelNames,
      },
      status: 'ok',
    };
  }

  private async enrichGist(url: URL, env: Env): Promise<EnrichResult> {
    const parts = url.pathname.split('/').filter(Boolean);
    const gistId = parts[parts.length - 1];
    if (!gistId || !/^[a-f0-9]+$/i.test(gistId)) {
      return { type: 'github_gist', status: 'failed' };
    }

    const resp = await fetch(`${GH_API}/gists/${gistId}`, {
      headers: ghHeaders(env),
      signal: AbortSignal.timeout(8000),
    });

    if (!resp.ok) {
      return { type: 'github_gist', title: `Gist ${gistId}`, status: 'failed' };
    }

    const data = (await resp.json()) as {
      description?: string | null;
      owner?: { login?: string };
      files?: Record<string, { filename: string; language?: string | null; content?: string }>;
    };

    const files = Object.values(data.files ?? {});
    const primary = files[0];
    const title = data.description?.trim() || primary?.filename || `Gist ${gistId}`;
    const snippet = primary?.content?.split(/\r?\n/).slice(0, 24).join('\n') ?? '';
    const md = files
      .map(
        (f) =>
          `## \`${f.filename}\`\n\n\`\`\`${(f.language ?? '').toLowerCase()}\n${(f.content ?? '').slice(0, 100_000)}\n\`\`\``
      )
      .join('\n\n');

    return {
      type: 'github_gist',
      title,
      description: data.description ?? snippet.slice(0, 200),
      faviconUrl: 'https://github.githubassets.com/favicons/favicon.svg',
      snapshotContent: md || null,
      snapshotFormat: md ? 'markdown' : null,
      snapshotExcerpt: `${title} ${files.map((f) => f.filename).join(' ')} ${snippet}`.slice(0, 3000),
      meta: {
        gistId,
        owner: data.owner?.login ?? null,
        files: files.map((f) => ({ filename: f.filename, language: f.language ?? null })),
        language: primary?.language ?? null,
        snippet,
      },
      status: 'ok',
    };
  }
}
