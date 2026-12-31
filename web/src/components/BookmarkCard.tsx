import {
  Archive,
  BookOpen,
  Check,
  Code2,
  ExternalLink,
  FileCode2,
  GitPullRequest,
  Github,
  Loader2,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import type { Bookmark } from '../types';

function formatStars(n?: number): string {
  if (typeof n !== 'number') return '0';
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function formatRelative(ts?: number | null): string {
  if (!ts) return '';
  const diff = Date.now() - ts;
  const days = Math.floor(diff / 86_400_000);
  if (days <= 0) return '今天';
  if (days < 30) return `${days} 天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} 个月前`;
  return `${Math.floor(months / 12)} 年前`;
}

interface Props {
  bookmark: Bookmark;
  onOpenReader: (bm: Bookmark) => void;
  onToggleStar: (bm: Bookmark) => void;
  onToggleRead: (bm: Bookmark) => void;
  onDelete: (bm: Bookmark) => void;
  onSelectTag: (tag: string) => void;
  onAdoptTopic: (bm: Bookmark, topic: string) => void;
}

export function BookmarkCard({
  bookmark,
  onOpenReader,
  onToggleStar,
  onToggleRead,
  onDelete,
  onSelectTag,
  onAdoptTopic,
}: Props) {
  const isGitHub = bookmark.type.startsWith('github_');
  const meta = bookmark.meta ?? {};

  return (
    <article className="group rounded-2xl border border-[#e5e5ea] bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.03)] transition hover:border-[#d1d1d8] hover:shadow-[0_6px_20px_rgba(0,0,0,0.05)]">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {/* Tier 1: quiet source eyebrow */}
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-[#6e6e79]">
            {isGitHub ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-[#18181b] px-1.5 py-0.5 text-[11px] font-medium text-white">
                {bookmark.type === 'github_code' ? (
                  <FileCode2 className="h-3 w-3" />
                ) : bookmark.type === 'github_issue' ? (
                  <GitPullRequest className="h-3 w-3" />
                ) : bookmark.type === 'github_gist' ? (
                  <Code2 className="h-3 w-3" />
                ) : (
                  <Github className="h-3 w-3" />
                )}
                {bookmark.type === 'github_repo'
                  ? meta.owner || 'GitHub'
                  : bookmark.type === 'github_code'
                    ? 'Code'
                    : bookmark.type === 'github_issue'
                      ? meta.kind === 'pr'
                        ? 'PR'
                        : 'Issue'
                      : 'Gist'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 truncate">
                {bookmark.faviconUrl && (
                  <img
                    src={bookmark.faviconUrl}
                    alt=""
                    className="h-4 w-4 rounded-sm object-contain"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <span className="truncate font-medium text-[#5a5a66]">{bookmark.domain}</span>
              </span>
            )}

            {meta.archived && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800">
                <Archive className="h-3 w-3" />
                Archived
              </span>
            )}

            {bookmark.type === 'github_code' && meta.startLine && (
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-indigo-600">
                L{meta.startLine}
                {meta.endLine && meta.endLine !== meta.startLine ? `–${meta.endLine}` : ''}
              </span>
            )}

            {bookmark.metaStatus === 'pending' && (
              <span className="inline-flex items-center gap-1 text-indigo-600">
                <Loader2 className="h-3 w-3 animate-spin" />
                抓取中
              </span>
            )}

            {bookmark.hasSnapshot && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                {bookmark.snapshotFormat === 'markdown' ? 'README 离线' : '正文离线'}
              </span>
            )}

            {bookmark.isUnread && (
              <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" title="未读" />
            )}

            {/* Hover actions right-aligned to keep resting cards quiet */}
            <div className="ml-auto flex items-center gap-0.5 opacity-80 transition sm:opacity-0 sm:group-hover:opacity-100">
              <button
                type="button"
                onClick={() => onOpenReader(bookmark)}
                title={bookmark.hasSnapshot ? '离线阅读' : '详情/编辑'}
                className="rounded-lg p-1.5 text-[#6e6e79] hover:bg-[#f0f0f3] hover:text-[#111114]"
              >
                <BookOpen className="h-3.5 w-3.5" />
              </button>
              <a
                href={bookmark.url}
                target="_blank"
                rel="noreferrer"
                title="打开原文"
                className="rounded-lg p-1.5 text-[#6e6e79] hover:bg-[#f0f0f3] hover:text-[#111114]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <button
                type="button"
                onClick={() => onToggleRead(bookmark)}
                title={bookmark.isUnread ? '标为已读' : '放回稍后读'}
                className={`rounded-lg p-1.5 transition ${
                  bookmark.isUnread
                    ? 'text-[#6e6e79] hover:bg-emerald-50 hover:text-emerald-700'
                    : 'text-emerald-600 hover:bg-emerald-50'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onToggleStar(bookmark)}
                title={bookmark.isStarred ? '取消星标' : '加星标'}
                className={`rounded-lg p-1.5 transition ${
                  bookmark.isStarred
                    ? 'text-amber-500 hover:bg-amber-50'
                    : 'text-[#6e6e79] hover:bg-[#f0f0f3] hover:text-[#111114]'
                }`}
              >
                <Star className={`h-3.5 w-3.5 ${bookmark.isStarred ? 'fill-amber-400' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onDelete(bookmark)}
                title="删除"
                className="rounded-lg p-1.5 text-[#6e6e79] hover:bg-rose-50 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Tier 2: Crisp title + description */}
          <h3 className="text-[15.5px] font-semibold leading-snug tracking-[-0.015em] text-[#111114]">
            <button
              type="button"
              onClick={() => onOpenReader(bookmark)}
              className="text-left hover:text-indigo-600"
            >
              {bookmark.title || bookmark.url}
            </button>
          </h3>

          {(bookmark.aiSummary || bookmark.description) && (
            <p className="mt-1 line-clamp-2 text-[13.5px] leading-relaxed text-[#5a5a66]">
              {bookmark.aiSummary || bookmark.description}
            </p>
          )}

          {/* Raycast-style code window */}
          {(bookmark.type === 'github_code' || bookmark.type === 'github_gist') && meta.snippet && (
            <div className="mt-3 overflow-hidden rounded-xl bg-[#0f111a]">
              <div className="flex items-center gap-1.5 bg-[#171a26] px-3 py-1.5">
                <span className="h-2 w-2 rounded-full bg-[#ff5f56]" />
                <span className="h-2 w-2 rounded-full bg-[#ffbd2e]" />
                <span className="h-2 w-2 rounded-full bg-[#27c93f]" />
                <span className="ml-2 truncate font-mono text-[11px] text-[#8b949e]">
                  {meta.filePath || 'snippet'}
                </span>
              </div>
              <pre className="max-h-44 overflow-auto p-3 font-mono text-xs leading-relaxed text-[#e6edf3]">
                <code>{meta.snippet}</code>
              </pre>
            </div>
          )}

          {bookmark.note && (
            <div className="mt-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
              {bookmark.note}
            </div>
          )}

          {/* Tier 3: Unified quiet metadata + tags */}
          {(bookmark.type === 'github_repo' ||
            bookmark.tags.length > 0 ||
            (bookmark.aiTags && bookmark.aiTags.length > 0) ||
            (meta.topics && meta.topics.length > 0)) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
              {bookmark.type === 'github_repo' && meta.language && (
                <span className="inline-flex items-center gap-1.5 font-medium text-[#5a5a66]">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: meta.languageColor || '#64748b' }}
                  />
                  {meta.language}
                </span>
              )}
              {bookmark.type === 'github_repo' && typeof meta.stars === 'number' && (
                <span className="inline-flex items-center gap-1 font-semibold text-[#111114]">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                  {formatStars(meta.stars)}
                </span>
              )}
              {bookmark.type === 'github_repo' && meta.license && (
                <span className="text-[#8e8e98]">{meta.license}</span>
              )}
              {bookmark.type === 'github_repo' && meta.pushedAt && (
                <span className="text-[#8e8e98]">更新于 {formatRelative(meta.pushedAt)}</span>
              )}
              {Array.from(new Set([...bookmark.tags, ...(bookmark.aiTags ?? [])])).map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className="font-medium text-indigo-600 hover:underline"
                >
                  #{tag}
                </button>
              ))}
              {meta.topics
                ?.filter((t) => !bookmark.tags.includes(t.toLowerCase()))
                .slice(0, 4)
                .map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => onAdoptTopic(bookmark, topic)}
                    title="点击采纳为标签"
                    className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-[#d4d4dc] px-2 py-0.5 text-[11px] text-[#7a7a86] transition hover:border-indigo-400 hover:text-indigo-600"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    {topic}
                  </button>
                ))}
            </div>
          )}
        </div>

        {!isGitHub && bookmark.coverUrl && (
          <img
            src={bookmark.coverUrl}
            alt=""
            className="hidden h-16 w-16 shrink-0 rounded-xl object-cover sm:block"
            onError={(e) => {
              e.currentTarget.style.display = 'none';
            }}
          />
        )}
      </div>
    </article>
  );
}
