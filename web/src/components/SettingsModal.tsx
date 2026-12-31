import {
  Bookmark as BookmarkIcon,
  Download,
  Github,
  LogOut,
  Smartphone,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import type { DeviceSession, LinkedAccount, UserProfile } from '../types';

interface Props {
  open: boolean;
  user: UserProfile;
  linkedAccounts: LinkedAccount[];
  onClose: () => void;
  onDataChanged: () => void;
  onLogout: () => void;
}

export function SettingsModal({
  open,
  user,
  linkedAccounts,
  onClose,
  onDataChanged,
  onLogout,
}: Props) {
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [ghUser, setGhUser] = useState('');
  const [ghMsg, setGhMsg] = useState('');
  const [importingGh, setImportingGh] = useState(false);
  const [htmlMsg, setHtmlMsg] = useState('');
  const [importingHtml, setImportingHtml] = useState(false);
  const [aiUsage, setAiUsage] = useState<{ used: number; limit: number; remaining: number; model: string } | null>(null);
  const [aiMsg, setAiMsg] = useState('');
  const [backfilling, setBackfilling] = useState(false);

  useEffect(() => {
    if (!open) return;
    api
      .getSessions()
      .then((res) => setSessions(res.sessions))
      .catch(() => {});
    api
      .getAiUsage()
      .then((res) => setAiUsage(res))
      .catch(() => {});
  }, [open]);

  if (!open) return null;

  const origin = window.location.origin;
  const bookmarkletHref = `javascript:(function(){var u=encodeURIComponent(location.href),t=encodeURIComponent(document.title),s=encodeURIComponent(String(window.getSelection()));window.open('${origin}/save?url='+u+'&title='+t+'&note='+s,'prism_save','width=460,height=520');})();`;

  const handleImportStars = async () => {
    if (!ghUser.trim()) return;
    setImportingGh(true);
    setGhMsg('');
    try {
      const res = await api.importGitHubStars(ghUser.trim());
      setGhMsg(`已导入 ${res.imported} 个仓库（跳过 ${res.skipped} 个重复），后台将自动拉取 README 快照。`);
      onDataChanged();
    } catch (err) {
      setGhMsg(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImportingGh(false);
    }
  };

  const handleImportHtml = async (file?: File) => {
    if (!file) return;
    setImportingHtml(true);
    setHtmlMsg('');
    try {
      const res = await api.importHtmlFile(file);
      setHtmlMsg(`解析 ${res.totalParsed} 条，新增 ${res.imported} 条，跳过 ${res.skipped} 条重复。`);
      onDataChanged();
    } catch (err) {
      setHtmlMsg(err instanceof Error ? err.message : '导入失败');
    } finally {
      setImportingHtml(false);
    }
  };

  const handleRevoke = async (id: string) => {
    await api.revokeSession(id);
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleAiBackfill = async () => {
    setBackfilling(true);
    setAiMsg('');
    try {
      const res = await api.triggerAiBackfill();
      setAiMsg(`已排队补全 ${res.queued} 条历史书签（立即处理前 ${res.immediate} 条），稍后刷新查看。`);
      onDataChanged();
    } catch (err) {
      setAiMsg(err instanceof Error ? err.message : '操作失败');
    } finally {
      setBackfilling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">设置与工具</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 p-6 text-sm">
          {/* Workers AI Auto-Tagging */}
          <section className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-slate-900">Workers AI 自动归类与中文摘要</div>
                <div className="mt-0.5 text-xs text-slate-600">
                  {aiUsage
                    ? `今日剩余 ${aiUsage.remaining} / ${aiUsage.limit} 次 · 模型 ${aiUsage.model}`
                    : '自动提取中文摘要并复用已有标签词表'}
                </div>
              </div>
              <button
                type="button"
                onClick={handleAiBackfill}
                disabled={backfilling}
                className="shrink-0 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {backfilling ? '排队中...' : '补全旧书签'}
              </button>
            </div>
            {aiMsg && <p className="mt-2 text-xs text-indigo-700">{aiMsg}</p>}
          </section>

          {/* Bookmarklet */}
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <BookmarkIcon className="h-4 w-4 text-blue-600" />
              桌面浏览器快存小工具（Bookmarklet）
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              无需安装浏览器插件：将下面按钮直接拖到 Chrome / Safari / Arc 书签栏，浏览任意网页或 GitHub 仓库时点一下即可弹出收藏窗口。
            </p>
            <a
              href={bookmarkletHref}
              onClick={(e) => e.preventDefault()}
              className="mt-3 inline-flex cursor-grab items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white shadow-xs"
            >
              <BookmarkIcon className="h-3.5 w-3.5" />
              收藏到 Prism
            </a>
          </section>

          {/* GitHub Stars Import */}
          <section className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <Github className="h-4 w-4" />
              导入 GitHub Stars 历史收藏
            </div>
            <p className="mt-1 text-xs text-slate-500">
              输入你的 GitHub 用户名，批量拉取公开 Star 仓库（最多 300 个），支持按语言筛选和全文搜 README。
            </p>
            <div className="mt-3 flex gap-2">
              <input
                value={ghUser}
                onChange={(e) => setGhUser(e.target.value)}
                placeholder="GitHub 用户名（例如 torvalds）"
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleImportStars}
                disabled={importingGh}
                className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50"
              >
                {importingGh ? '导入中...' : '开始导入'}
              </button>
            </div>
            {ghMsg && <p className="mt-2 text-xs text-emerald-700">{ghMsg}</p>}
          </section>

          {/* HTML Import / Export */}
          <section className="rounded-xl border border-slate-200 p-4">
            <div className="font-semibold text-slate-900">浏览器书签 HTML 导入 / 导出</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                <Upload className="h-3.5 w-3.5" />
                {importingHtml ? '导入中...' : '导入 HTML 文件'}
                <input
                  type="file"
                  accept=".html,.htm"
                  className="hidden"
                  onChange={(e) => handleImportHtml(e.target.files?.[0])}
                />
              </label>
              <a
                href="/api/export"
                download="bookmarks-export.html"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                导出全部书签 HTML
              </a>
            </div>
            {htmlMsg && <p className="mt-2 text-xs text-emerald-700">{htmlMsg}</p>}
          </section>

          {/* Account & Sessions */}
          <section className="rounded-xl border border-slate-200 p-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-slate-900">{user.displayName}</div>
                <div className="text-xs text-slate-500">{user.email ?? '未绑定邮箱'}</div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                退出登录
              </button>
            </div>
            {linkedAccounts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {linkedAccounts.map((acc) => (
                  <span
                    key={acc.id}
                    className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600"
                  >
                    已绑定 {acc.provider === 'apple' ? 'Apple' : 'Google'}
                    {acc.email ? ` (${acc.email})` : ''}
                  </span>
                ))}
              </div>
            )}

            <div className="mt-4 space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <Smartphone className="h-3.5 w-3.5" />
                已登录设备（{sessions.length}）
              </div>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="min-w-0 truncate">
                    <span className="font-medium text-slate-800">{s.deviceName}</span>
                    <span className="ml-2 text-slate-400">{s.platform}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRevoke(s.id)}
                    className="ml-2 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                    title="吊销设备"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
