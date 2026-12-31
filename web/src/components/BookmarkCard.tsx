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
    <article className="group rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300 hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {/* Header line */}
          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {isGitHub ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-1.5 py-0.5 font-medium text-white">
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
                  ? 'Repo'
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
                    className="h-3.5 w-3.5 rounded-sm object-contain"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <span className="truncate font-medium text-slate-600">{bookmark.domain}</span>
              </span>
            )}

            {meta.archived && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-800">
                <Archive className="h-3 w-3" />
                Archived
              </span>
            )}

            {bookmark.type === 'github_issue' && meta.state && (
              <span
                className={`rounded-md px-1.5 py-0.5 font-medium capitalize ${
                  meta.state === 'merged'
                    ? 'bg-purple-100 text-purple-700'
                    : meta.state === 'closed'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-emerald-100 text-emerald-700'
                }`}
              >
                {meta.state}
              </span>
            )}

            {bookmark.type === 'github_code' && meta.startLine && (
              <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] text-blue-700">
                #L{meta.startLine}
                {meta.endLine && meta.endLine !== meta.startLine ? `-L${meta.endLine}` : ''}
              </span>
            )}

            {bookmark.metaStatus === 'pending' && (
              <span className="inline-flex items-center gap-1 text-blue-600">
                <Loader2 className="h-3 w-3 animate-spin" />
                抓取中
              </span>
            )}

            {bookmark.hasSnapshot && (
              <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
                {bookmark.snapshotFormat === 'markdown' ? 'README 离线' : '正文离线'}
              </span>
            )}
          </div>

          {/* Title */}
          <h3 className="text-[15px] font-semibold leading-snug text-slate-900">
            <a
              href={bookmark.url}
              target="_blank"
              rel="noreferrer"
              className="hover:text-blue-600 hover:underline"
            >
              {bookmark.title || bookmark.url}
            </a>
          </h3>

          {/* Description */}
          {bookmark.description && (
            <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-slate-600">
              {bookmark.description}
            </p>
          )}

          {/* GitHub Code / Gist snippet */}
          {(bookmark.type === 'github_code' || bookmark.type === 'github_gist') && meta.snippet && (
            <pre className="mt-2.5 max-h-44 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
              <code>{meta.snippet}</code>
            </pre>
          )}

          {/* GitHub Repo metrics */}
          {bookmark.type === 'github_repo' && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-slate-600">
              {meta.language && (
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: meta.languageColor || '#64748b' }}
                  />
                  {meta.language}
                </span>
              )}
              {typeof meta.stars === 'number' && (
                <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {formatStars(meta.stars)}
                </span>
              )}
              {meta.license && (
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{meta.license}</span>
              )}
              {meta.pushedAt && <span>更新于 {formatRelative(meta.pushedAt)}</span>}
            </div>
          )}

          {/* Personal Note */}
          {bookmark.note && (
            <div className="mt-2 rounded-lg border border-amber-200/70 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-900">
              {bookmark.note}
            </div>
          )}

          {/* Tags & adoptable GitHub topics */}
          {(bookmark.tags.length > 0 || (meta.topics && meta.topics.length > 0)) && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {bookmark.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-700"
                >
                  #{tag}
                </button>
              ))}
              {meta.topics
                ?.filter((t) => !bookmark.tags.includes(t.toLowerCase()))
                .slice(0, 5)
                .map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => onAdoptTopic(bookmark, topic)}
                    title="点击采纳为个人标签"
                    className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-slate-300 px-2 py-0.5 text-[11px] text-slate-500 transition hover:border-blue-400 hover:text-blue-600"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    {topic}
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>

      {/* Actions footer */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpenReader(bookmark)}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <BookOpen className="h-3.5 w-3.5" />
            {bookmark.hasSnapshot
              ? bookmark.snapshotFormat === 'markdown'
                ? 'README 快照'
                : '离线阅读'
              : '详情/编辑'}
          </button>
          <a
            href={bookmark.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            原文
          </a>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onToggleRead(bookmark)}
            title={bookmark.isUnread ? '标为已读' : '放回稍后读'}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 transition ${
              bookmark.isUnread
                ? 'text-slate-500 hover:bg-emerald-50 hover:text-emerald-700'
                : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            <Check className="h-3.5 w-3.5" />
            {bookmark.isUnread ? '已读' : '已阅'}
          </button>
          <button
            type="button"
            onClick={() => onToggleStar(bookmark)}
            title={bookmark.isStarred ? '取消星标' : '加星标'}
            className={`rounded-md p-1.5 transition ${
              bookmark.isStarred
                ? 'text-amber-500 hover:bg-amber-50'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
            }`}
          >
            <Star className={`h-3.5 w-3.5 ${bookmark.isStarred ? 'fill-amber-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onDelete(bookmark)}
            title="删除"
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </article>
  );
}
