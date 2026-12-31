import DOMPurify from 'dompurify';
import { ExternalLink, Loader2, RefreshCw, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { api } from '../api';
import type { Bookmark, CollectionItem } from '../types';

interface Props {
  bookmark: Bookmark | null;
  collections: CollectionItem[];
  onClose: () => void;
  onUpdated: (bm: Bookmark) => void;
}

export function ReaderDrawer({ bookmark, collections, onClose, onUpdated }: Props) {
  const [tab, setTab] = useState<'reader' | 'edit'>('reader');
  const [fontSize, setFontSize] = useState<number>(15);
  const [snapshot, setSnapshot] = useState<{ format: 'markdown' | 'html'; content: string } | null>(null);
  const [loadingSnap, setLoadingSnap] = useState(false);
  const [snapError, setSnapError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!bookmark) return;
    setTitle(bookmark.title);
    setNote(bookmark.note);
    setTagsInput(bookmark.tags.join(', '));
    setCollectionId(bookmark.collectionId ?? '');
    setSnapshot(null);
    setSnapError('');
    setTab(bookmark.hasSnapshot ? 'reader' : 'edit');

    if (bookmark.hasSnapshot) {
      setLoadingSnap(true);
      api
        .getSnapshot(bookmark.id)
        .then((res) => setSnapshot({ format: res.format, content: res.content }))
        .catch((err) => setSnapError(err instanceof Error ? err.message : '加载快照失败'))
        .finally(() => setLoadingSnap(false));
    }
  }, [bookmark]);

  if (!bookmark) return null;

  const handleSaveEdit = async () => {
    setSaving(true);
    try {
      const tags = tagsInput
        .split(/[,，\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await api.updateBookmark(bookmark.id, {
        title,
        note,
        tags,
        collectionId: collectionId || null,
      });
      onUpdated(res.bookmark);
    } finally {
      setSaving(false);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    setSnapError('');
    try {
      const res = await api.refreshBookmark(bookmark.id);
      onUpdated(res.bookmark);
      if (res.bookmark.hasSnapshot) {
        const snap = await api.getSnapshot(res.bookmark.id);
        setSnapshot({ format: snap.format, content: snap.content });
        setTab('reader');
      }
    } catch (err) {
      setSnapError(err instanceof Error ? err.message : '重新抓取失败');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setTab('reader')}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                tab === 'reader' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {bookmark.snapshotFormat === 'markdown' ? 'README 阅读' : '离线快照'}
            </button>
            <button
              type="button"
              onClick={() => setTab('edit')}
              className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                tab === 'edit' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              编辑信息
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            {tab === 'reader' && (
              <div className="hidden items-center rounded-lg border border-slate-200 text-xs sm:flex">
                {[13, 15, 17].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontSize(sz)}
                    className={`px-2 py-1 ${
                      fontSize === sz ? 'bg-slate-100 font-semibold text-slate-900' : 'text-slate-500'
                    }`}
                  >
                    {sz === 13 ? '小' : sz === 15 ? '中' : '大'}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              title="重新抓取元数据与离线快照"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <a
              href={bookmark.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              title="打开原网页"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {tab === 'reader' ? (
            <>
              <h2 className="text-xl font-bold text-slate-900">{bookmark.title}</h2>
              <p className="mt-1 truncate text-xs text-slate-400">{bookmark.url}</p>

              {loadingSnap ? (
                <div className="flex items-center justify-center py-20 text-slate-500">
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  正在加载离线快照...
                </div>
              ) : snapshot ? (
                <div className="reader-prose mt-5 text-slate-800" style={{ fontSize }}>
                  {snapshot.format === 'markdown' ? (
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{snapshot.content}</ReactMarkdown>
                  ) : (
                    <div
                      dangerouslySetInnerHTML={{
                        __html: DOMPurify.sanitize(snapshot.content),
                      }}
                    />
                  )}
                </div>
              ) : (
                <div className="mt-12 rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                  <p>{snapError || '暂无离线快照，可点击右上角刷新按钮立即抓取。'}</p>
                  <button
                    type="button"
                    onClick={handleRefresh}
                    disabled={refreshing}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    立即抓取快照
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">标题</label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  标签（用逗号或空格分隔）
                </label>
                <input
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="cloudflare, typescript, llm"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">所属合集</label>
                <select
                  value={collectionId}
                  onChange={(e) => setCollectionId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">未分组</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">个人批注 / 备注</label>
                <textarea
                  rows={5}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="记录为什么收藏这个页面、核心结论或使用命令..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {saving ? '保存中...' : '保存修改'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
