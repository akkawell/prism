export type BookmarkType =
  | 'article'
  | 'github_repo'
  | 'github_code'
  | 'github_issue'
  | 'github_gist';

const URL_EXTRACT_RE = /https?:\/\/[^\s"'<>，。！？；：、（）【】《》「」『』]+/i;
const TRAILING_PUNCT_RE = /[.,!?;:'"\]}>、。，！？；：）》】」』]+$/;

const TRACKING_PARAMS = new Set([
  'spm',
  'from',
  'isappinstalled',
  'fbclid',
  'gclid',
  'igshid',
  'mkt_tok',
  'ref_src',
  'ref_url',
  's',
  't',
  'share_token',
  'share_id',
  'vd_source',
]);

const GITHUB_NON_REPO_SEGMENTS = new Set([
  'trending',
  'topics',
  'explore',
  'search',
  'settings',
  'notifications',
  'orgs',
  'marketplace',
  'sponsors',
  'features',
  'pricing',
  'login',
  'signup',
  'join',
  'about',
  'security',
  'team',
  'enterprise',
  'collections',
  'events',
  'pulls',
  'issues',
  'codespaces',
  'discussions',
  'account',
]);

const GITHUB_SEMANTIC_HASH_RE = /^#(L\d+(-L\d+)?|issuecomment-\d+|discussioncomment-\d+|r\d+)$/i;

/**
 * Extracts the first HTTP(S) URL from messy mobile share strings
 * (e.g., WeChat, Xiaohongshu, Zhihu, X share text).
 */
export function extractUrlFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const match = trimmed.match(URL_EXTRACT_RE);
  if (!match) {
    // Allow bare domains like "github.com/honojs/hono" if it has no whitespace
    if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
      return `https://${trimmed}`;
    }
    return null;
  }

  let candidate = match[0].replace(TRAILING_PUNCT_RE, '');

  // Balance trailing closing parentheses (keep wiki URLs like `_(foo)` intact)
  while (candidate.endsWith(')')) {
    const opens = (candidate.match(/\(/g) ?? []).length;
    const closes = (candidate.match(/\)/g) ?? []).length;
    if (closes > opens) {
      candidate = candidate.slice(0, -1).replace(TRAILING_PUNCT_RE, '');
    } else {
      break;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function classifyUrlType(url: URL): BookmarkType {
  const host = url.hostname.toLowerCase();

  if (host === 'gist.github.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 1) {
      return 'github_gist';
    }
  }

  if (host === 'github.com' || host === 'www.github.com') {
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && !GITHUB_NON_REPO_SEGMENTS.has(parts[0].toLowerCase())) {
      if (parts.length >= 4 && (parts[2] === 'blob' || parts[2] === 'tree')) {
        if (parts[2] === 'blob') return 'github_code';
      }
      if (parts.length >= 4 && (parts[2] === 'issues' || parts[2] === 'pull') && /^\d+$/.test(parts[3])) {
        return 'github_issue';
      }
      if (parts.length === 2) {
        return 'github_repo';
      }
    }
  }

  return 'article';
}

export interface NormalizedUrlResult {
  canonicalUrl: string;
  rawUrl: string;
  domain: string;
  type: BookmarkType;
}

/**
 * Normalizes a URL for idempotent deduplication while preserving semantic
 * GitHub anchors such as `#L10-L25` and `#issuecomment-123`.
 */
export function normalizeBookmarkUrl(rawInput: string): NormalizedUrlResult {
  const extracted = extractUrlFromInput(rawInput) ?? rawInput.trim();
  const parsed = new URL(extracted);

  parsed.protocol = parsed.protocol.toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();

  if (parsed.hostname === 'www.github.com') {
    parsed.hostname = 'github.com';
  }

  if (
    (parsed.protocol === 'https:' && parsed.port === '443') ||
    (parsed.protocol === 'http:' && parsed.port === '80')
  ) {
    parsed.port = '';
  }

  // Strip tracking parameters and sort remaining query params deterministically
  const kept: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
      return;
    }
    kept.push([key, value]);
  });
  kept.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  parsed.search = '';
  for (const [k, v] of kept) {
    parsed.searchParams.append(k, v);
  }

  // Strip trailing slash (except root path)
  if (parsed.pathname.length > 1) {
    parsed.pathname = parsed.pathname.replace(/\/+$/, '');
  }

  const isGitHub = parsed.hostname === 'github.com' || parsed.hostname === 'gist.github.com';
  if (isGitHub && parsed.hash && GITHUB_SEMANTIC_HASH_RE.test(parsed.hash)) {
    // Preserve GitHub line anchors & comment anchors (e.g., #L10-L25)
  } else {
    parsed.hash = '';
  }

  // Strip `.git` suffix on github repo links
  if (parsed.hostname === 'github.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length === 2 && parts[1].endsWith('.git')) {
      parts[1] = parts[1].slice(0, -4);
      parsed.pathname = `/${parts.join('/')}`;
    }
  }

  const type = classifyUrlType(parsed);
  return {
    canonicalUrl: parsed.toString(),
    rawUrl: rawInput.trim(),
    domain: parsed.hostname.replace(/^www\./, ''),
    type,
  };
}

export function deriveTitleFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const parts = u.pathname.split('/').filter(Boolean);
    if ((u.hostname === 'github.com' || u.hostname === 'www.github.com') && parts.length >= 2) {
      if (parts.length >= 4 && parts[2] === 'blob') {
        return `${parts[0]}/${parts[1]} · ${parts.slice(4).join('/')}${u.hash}`;
      }
      return `${parts[0]}/${parts[1]}`;
    }
    const last = parts[parts.length - 1];
    if (last) {
      return decodeURIComponent(last).slice(0, 120);
    }
    return u.hostname;
  } catch {
    return urlStr.slice(0, 120);
  }
}
