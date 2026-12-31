const CJK_CHAR_RE = /([\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af])/g;
const CJK_RUN_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]+/g;
const ALNUM_RUN_RE = /[a-zA-Z0-9_]+/g;

/**
 * Pads CJK characters with spaces so SQLite FTS5 `unicode61` tokenizer
 * indexes each CJK character individually, enabling exact Chinese phrase search
 * alongside normal English word/prefix search.
 */
export function prepareFtsText(text: string): string {
  if (!text) return '';
  return text.replace(CJK_CHAR_RE, ' $1 ').replace(/\s+/g, ' ').trim();
}

/**
 * Converts arbitrary user input into a safe SQLite FTS5 MATCH query string.
 * Prevents syntax errors on queries containing `c++`, `foo-bar`, quotes, colons, etc.
 */
export function toSafeFtsQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const clauses: string[] = [];

  // Split by whitespace first to preserve intended search terms
  const chunks = trimmed.split(/\s+/);
  for (const chunk of chunks) {
    // Strip unsafe FTS5 syntax operators while keeping CJK and alphanumeric runs
    const cleaned = chunk.replace(/["*^():;{}\[\]\\/!@#$%&+=~`<>|?,.\-']/g, ' ');

    // Extract CJK runs as quoted spaced phrases so "书签" matches `"书 签"`
    const cjkMatches = cleaned.match(CJK_RUN_RE) ?? [];
    for (const run of cjkMatches) {
      const spaced = Array.from(run).join(' ');
      if (spaced) {
        clauses.push(`"${spaced}"`);
      }
    }

    // Extract alphanumeric runs as prefix searches
    const withoutCjk = cleaned.replace(CJK_RUN_RE, ' ');
    const alnumMatches = withoutCjk.match(ALNUM_RUN_RE) ?? [];
    for (const word of alnumMatches) {
      clauses.push(`"${word.toLowerCase()}"*`);
    }
  }

  // Deduplicate and cap clause count to keep queries fast
  return Array.from(new Set(clauses)).slice(0, 12).join(' ');
}

/**
 * Strips basic Markdown formatting to produce clean plain text for FTS5 indexing.
 */
export function stripMarkdownForSearch(md: string, maxChars = 3000): string {
  if (!md) return '';
  return md
    .replace(/```[\s\S]*?```/g, (block) => block.replace(/```[a-zA-Z0-9_-]*/g, ' '))
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, ' $1 ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^[#>*\-+]+\s*/gm, '')
    .replace(/[`*_~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

/**
 * Replaces the FTS5 index row for a bookmark.
 */
export async function upsertBookmarkFts(
  db: D1Database,
  params: {
    userId: string;
    bookmarkId: string;
    title: string;
    description: string;
    note: string;
    domain: string;
    tags: string[];
    topics?: string[];
    aiTags?: string[];
    aiSummary?: string;
    snapshotExcerpt?: string;
  }
): Promise<void> {
  const tagsText = [
    ...params.tags,
    ...(params.aiTags ?? []),
    ...(params.topics ?? []),
  ].join(' ');
  const descText = [params.description, params.aiSummary ?? ''].filter(Boolean).join(' ');
  let excerpt = params.snapshotExcerpt;

  // Preserve previously indexed snapshot excerpt when callers update metadata/tags/notes only
  if (excerpt === undefined) {
    const existing = await db
      .prepare('SELECT snapshot_excerpt FROM bookmarks_fts WHERE bookmark_id = ? LIMIT 1')
      .bind(params.bookmarkId)
      .first<{ snapshot_excerpt: string | null }>();
    excerpt = existing?.snapshot_excerpt ?? '';
  }

  await db.batch([
    db.prepare('DELETE FROM bookmarks_fts WHERE bookmark_id = ?').bind(params.bookmarkId),
    db
      .prepare(
        `INSERT INTO bookmarks_fts (
           user_id, bookmark_id, title, description, note, domain, tags_text, snapshot_excerpt
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        params.userId,
        params.bookmarkId,
        prepareFtsText(params.title),
        prepareFtsText(descText),
        prepareFtsText(params.note),
        prepareFtsText(params.domain),
        prepareFtsText(tagsText),
        params.snapshotExcerpt === undefined
          ? excerpt
          : prepareFtsText(excerpt.slice(0, 3000))
      ),
  ]);
}

export async function deleteBookmarkFts(db: D1Database, bookmarkId: string): Promise<void> {
  await db.prepare('DELETE FROM bookmarks_fts WHERE bookmark_id = ?').bind(bookmarkId).run();
}
