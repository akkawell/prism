import { CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { CollectionItem } from '../types';

export function QuickSavePopup() {
  const params = new URLSearchParams(window.location.search);
  const [urlInput, setUrlInput] = useState(params.get('url') ?? '');
  const [title, setTitle] = useState(params.get('title') ?? '');
  const [note, setNote] = useState(params.get('note') ?? '');
  const [tags, setTags] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ existed: boolean } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .listCollections()
      .then((res) => setCollections(res.collections))
      .catch(() => {});
  }, []);

  const handleSave = async () => {
    if (!urlInput.trim()) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.quickSave({
        input: urlInput,
        title: title.trim() || undefined,
        note: note.trim() || undefined,
        tags: tags
          .split(/[,，\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
        collectionId: collectionId || null,
      });
      setResult({ existed: res.existed });
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900">
            {result.existed ? '已更新已有书签' : '已保存到书签库'}
          </h1>
          <p className="mt-1 text-xs text-slate-500">后台正在自动抓取标题、GitHub 信息与离线快照。</p>
          <button
            type="button"
            onClick={() => window.close()}
            className="mt-5 w-full rounded-lg bg-slate-900 py-2 text-sm font-medium text-white hover:bg-slate-700"
          >
            关闭窗口
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h1 className="text-base font-bold text-slate-900">快速收藏</h1>
        <div className="mt-4 space-y-3">
          <input
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="粘贴网址或包含链接的分享文字"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="标题（留空则自动抓取）"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="标签（空格或逗号分隔）"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <select
            value={collectionId}
            onChange={(e) => setCollectionId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          >
            <option value="">不指定合集</option>
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="个人备注（可选）"
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleSave();
            }}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {saving ? '保存中...' : '立即收藏 (⌘+Enter)'}
          </button>
        </div>
      </div>
    </div>
  );
}
