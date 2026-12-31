import {
  Bookmark as BookmarkIcon,
  FolderPlus,
  Github,
  Inbox,
  Layers,
  Loader2,
  Menu,
  Plus,
  Search,
  Settings,
  Star,
  Tag,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { BookmarkCard } from './components/BookmarkCard';
import { QuickSavePopup } from './components/QuickSavePopup';
import { ReaderDrawer } from './components/ReaderDrawer';
import { SettingsModal } from './components/SettingsModal';
import type {
  AuthConfig,
  Bookmark,
  BookmarkCounts,
  CollectionItem,
  LinkedAccount,
  SmartView,
  TagCount,
  UserProfile,
} from './types';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            options: {
              theme?: 'outline' | 'filled_blue' | 'filled_black';
              size?: 'large' | 'medium' | 'small';
              width?: number;
              text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
              shape?: 'rectangular' | 'pill' | 'circle' | 'square';
            }
          ) => void;
        };
      };
    };
    AppleID?: {
      auth?: {
        init: (config: {
          clientId: string;
          scope: string;
          redirectURI: string;
          usePopup: boolean;
        }) => void;
        signIn: () => Promise<{
          authorization?: { id_token?: string };
          user?: { name?: { firstName?: string; lastName?: string } };
        }>;
      };
    };
  }
}

export default function App() {
  const [authConfig, setAuthConfig] = useState<AuthConfig | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [linkedAccounts, setLinkedAccounts] = useState<LinkedAccount[]>([]);
  const [booting, setBooting] = useState(true);
  const [authError, setAuthError] = useState('');

  // Filters & navigation
  const [view, setView] = useState<SmartView>('all');
  const [selectedCollection, setSelectedCollection] = useState<string>('');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [selectedLang, setSelectedLang] = useState<string>('');
  const [sort, setSort] = useState<'created' | 'stars' | 'pushed'>('created');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Data
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [counts, setCounts] = useState<BookmarkCounts>({
    all: 0,
    unread: 0,
    starred: 0,
    github: 0,
    untagged: 0,
    archived: 0,
  });
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [tags, setTags] = useState<TagCount[]>([]);
  const [languages, setLanguages] = useState<Array<{ language: string; cnt: number }>>([]);
  const [loading, setLoading] = useState(false);

  // Quick save & modals
  const [quickInput, setQuickInput] = useState('');
  const [savingQuick, setSavingQuick] = useState(false);
  const [toast, setToast] = useState('');
  const [activeBookmark, setActiveBookmark] = useState<Bookmark | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const [googleReady, setGoogleReady] = useState(false);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2800);
  };

  // Bootstrap auth state
  useEffect(() => {
    Promise.all([
      api.getAuthConfig().catch(() => null),
      api.getMe().catch(() => null),
    ]).then(([cfg, me]) => {
      setAuthConfig(cfg);
      if (me) {
        setUser(me.user);
        setLinkedAccounts(me.linkedAccounts);
      }
      setBooting(false);
    });
  }, []);

  // Load Google Identity Services SDK & render button when logged out
  useEffect(() => {
    if (booting || user || !authConfig?.googleClientIds.length) return;
    const clientId = authConfig.googleClientIds[0];

    const renderGoogle = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (resp: { credential?: string }) => {
          if (!resp.credential) return;
          setAuthError('');
          try {
            const res = await api.loginOAuth('google', resp.credential);
            setUser(res.user);
            const me = await api.getMe();
            setLinkedAccounts(me.linkedAccounts);
          } catch (err) {
            setAuthError(err instanceof Error ? err.message : 'Google 登录失败');
          }
        },
      });
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'signin_with',
        shape: 'rectangular',
      });
      setGoogleReady(true);
    };

    if (window.google?.accounts?.id) {
      renderGoogle();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener('load', renderGoogle);
      return () => existing.removeEventListener('load', renderGoogle);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = renderGoogle;
    document.head.appendChild(script);
  }, [booting, user, authConfig]);

  // Load Apple Sign-In JS SDK when configured
  useEffect(() => {
    if (booting || user || !authConfig?.appleClientIds.length) return;
    const src = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js';
    if (document.querySelector(`script[src="${src}"]`)) return;
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    document.head.appendChild(script);
  }, [booting, user, authConfig]);

  // Debounce search query
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => clearTimeout(t);
  }, [query]);

  // Cmd+K global search focus
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        view,
        sort: view === 'github' ? sort : 'created',
        includeStats: '1',
      });
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (selectedCollection) params.set('collectionId', selectedCollection);
      if (selectedTag) params.set('tag', selectedTag);
      if (view === 'github' && selectedLang) params.set('language', selectedLang);

      const [bmRes, colRes] = await Promise.all([
        api.listBookmarks(params),
        api.listCollections(),
      ]);
      setBookmarks(bmRes.bookmarks);
      if (bmRes.counts) setCounts(bmRes.counts);
      if (bmRes.githubLanguages) setLanguages(bmRes.githubLanguages);
      if (bmRes.tags) setTags(bmRes.tags);
      setCollections(colRes.collections);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '加载失败');
    } finally {
      setLoading(false);
    }
  }, [user, view, sort, debouncedQuery, selectedCollection, selectedTag, selectedLang]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleDevLogin = async () => {
    setAuthError('');
    try {
      const res = await api.loginDev();
      setUser(res.user);
      const me = await api.getMe();
      setLinkedAccounts(me.linkedAccounts);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '登录失败');
    }
  };

  const handleAppleLogin = async () => {
    if (!authConfig?.appleClientIds.length || !window.AppleID?.auth) return;
    setAuthError('');
    try {
      window.AppleID.auth.init({
        clientId: authConfig.appleClientIds[0],
        scope: 'name email',
        redirectURI: window.location.origin,
        usePopup: true,
      });
      const data = await window.AppleID.auth.signIn();
      const idToken = data.authorization?.id_token;
      if (!idToken) throw new Error('Apple 未返回有效的 identityToken');
      const fullName = [data.user?.name?.firstName, data.user?.name?.lastName]
        .filter(Boolean)
        .join(' ')
        .trim();
      const res = await api.loginOAuth('apple', idToken, fullName || undefined);
      setUser(res.user);
      const me = await api.getMe();
      setLinkedAccounts(me.linkedAccounts);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Apple 登录失败');
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setSettingsOpen(false);
  };

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickInput.trim()) return;
    setSavingQuick(true);
    try {
      const res = await api.quickSave({
        input: quickInput.trim(),
        collectionId: selectedCollection || null,
      });
      setQuickInput('');
      showToast(res.existed ? '已更新已有书签' : '已收藏，后台正在抓取元数据与快照...');
      await loadData();
      if (res.bookmark.metaStatus === 'pending') {
        setTimeout(() => loadData(), 2500);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleToggleStar = async (bm: Bookmark) => {
    const res = await api.updateBookmark(bm.id, { isStarred: !bm.isStarred });
    setBookmarks((prev) => prev.map((item) => (item.id === bm.id ? res.bookmark : item)));
    loadData();
  };

  const handleToggleRead = async (bm: Bookmark) => {
    const res = await api.updateBookmark(bm.id, { isUnread: !bm.isUnread });
    setBookmarks((prev) => prev.map((item) => (item.id === bm.id ? res.bookmark : item)));
    loadData();
  };

  const handleDelete = async (bm: Bookmark) => {
    await api.deleteBookmark(bm.id);
    setBookmarks((prev) => prev.filter((item) => item.id !== bm.id));
    showToast('已删除书签');
    loadData();
  };

  const handleAdoptTopic = async (bm: Bookmark, topic: string) => {
    const nextTags = Array.from(new Set([...bm.tags, topic.toLowerCase()]));
    const res = await api.updateBookmark(bm.id, { tags: nextTags });
    setBookmarks((prev) => prev.map((item) => (item.id === bm.id ? res.bookmark : item)));
    showToast(`已添加标签 #${topic.toLowerCase()}`);
    loadData();
  };

  const handleCreateCollection = async () => {
    const name = window.prompt('输入合集名称：');
    if (!name?.trim()) return;
    await api.createCollection(name.trim());
    loadData();
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        加载中...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f5f5f7] p-6">
        <div
          className="pointer-events-none absolute -top-32 left-1/2 h-[460px] w-[760px] -translate-x-1/2 rounded-full opacity-60 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, rgba(129,140,248,0.28) 0%, rgba(56,189,248,0.14) 45%, rgba(244,114,182,0) 75%)',
          }}
        />
        <div className="relative w-full max-w-sm rounded-3xl border border-[#e5e5ea] bg-white/90 p-9 text-center shadow-[0_12px_40px_rgba(0,0,0,0.06)] backdrop-blur-xl">
          <img
            src="/apple-touch-icon.png"
            alt="Prism"
            className="mx-auto h-16 w-16 rounded-[18px] shadow-[0_8px_24px_rgba(79,70,229,0.28)]"
          />
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-[#111114]">Prism</h1>
          <p className="mt-1.5 text-sm text-[#5a5a66]">光影之间，留存一切值得读的页面</p>
          <div
            className="mx-auto mt-4 h-[2.5px] w-12 rounded-full"
            style={{
              background: 'linear-gradient(90deg, #38bdf8, #818cf8, #f472b6)',
            }}
          />

          <div className="mt-8 space-y-2.5">
            {authConfig?.googleClientIds.length ? (
              <div className="min-h-[44px]">
                <div ref={googleBtnRef} className="flex justify-center" />
                {!googleReady && (
                  <p className="py-2 text-center text-xs text-[#8e8e98]">正在加载 Google 登录...</p>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#e5e5ea] bg-white py-3 text-sm font-medium text-[#5a5a66] disabled:opacity-45"
              >
                通过 Google 登录
              </button>
            )}

            {authConfig?.appleClientIds.length ? (
              <button
                type="button"
                onClick={handleAppleLogin}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#111114] py-3 text-sm font-medium text-white transition hover:bg-black"
              >
                通过 Apple 登录
              </button>
            ) : null}

            {authConfig?.devLoginEnabled && (
              <button
                type="button"
                onClick={handleDevLogin}
                className="mt-2 w-full rounded-2xl bg-indigo-600 py-3 text-sm font-medium text-white transition hover:bg-indigo-700"
              >
                开发模式一键登录
              </button>
            )}

            {authError && <p className="text-center text-xs text-rose-600">{authError}</p>}
          </div>
          <p className="mt-6 text-[11px] text-[#8e8e98]">数据安全存储于 Cloudflare D1 & R2</p>
        </div>
      </div>
    );
  }

  // Dedicated Bookmarklet quick-save popup route
  if (window.location.pathname === '/save') {
    return <QuickSavePopup />;
  }

  const navItems: Array<{ key: SmartView; label: string; count: number; icon: typeof Inbox }> = [
    { key: 'unread', label: '稍后读', count: counts.unread, icon: Inbox },
    { key: 'all', label: '全部书签', count: counts.all, icon: Layers },
    { key: 'starred', label: '星标常用', count: counts.starred, icon: Star },
    { key: 'github', label: 'GitHub 开源库', count: counts.github, icon: Github },
    { key: 'untagged', label: '待整理', count: counts.untagged, icon: Tag },
  ];

  const selectView = (nextView: SmartView) => {
    setView(nextView);
    setSelectedCollection('');
    setSelectedTag('');
    setSelectedLang('');
    setSidebarOpen(false);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-center justify-between border-b border-[#ececef] px-4 py-4">
        <div className="flex items-center gap-2.5">
          <img
            src="/apple-touch-icon.png"
            alt="Prism"
            className="h-7 w-7 rounded-lg shadow-xs"
          />
          <span className="font-bold tracking-tight text-[#111114]">Prism</span>
        </div>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1 text-slate-400 lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-3">
        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.key && !selectedCollection && !selectedTag;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => selectView(item.key)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                <span
                  className={`text-xs ${active ? 'text-slate-300' : 'text-slate-400'}`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Collections */}
        <div className="mt-6">
          <div className="mb-1.5 flex items-center justify-between px-3 text-xs font-semibold text-slate-400">
            <span>合集</span>
            <button
              type="button"
              onClick={handleCreateCollection}
              title="新建合集"
              className="rounded p-0.5 hover:bg-slate-100 hover:text-slate-700"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-0.5">
            {collections.map((c) => {
              const active = selectedCollection === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setView('all');
                    setSelectedTag('');
                    setSelectedCollection(c.id);
                    setSidebarOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-sm transition ${
                    active ? 'bg-blue-50 font-medium text-blue-700' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span className="truncate">{c.name}</span>
                  <span className="text-xs text-slate-400">{c.count}</span>
                </button>
              );
            })}
            {collections.length === 0 && (
              <p className="px-3 py-1 text-xs text-slate-400">暂无合集</p>
            )}
          </div>
        </div>

        {/* Tags */}
        {tags.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 px-3 text-xs font-semibold text-slate-400">标签</div>
            <div className="flex flex-wrap gap-1.5 px-2">
              {tags.map((t) => {
                const active = selectedTag === t.name;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setView('all');
                      setSelectedCollection('');
                      setSelectedTag(active ? '' : t.name);
                      setSidebarOpen(false);
                    }}
                    className={`rounded-full px-2.5 py-0.5 text-xs transition ${
                      active
                        ? 'bg-blue-600 font-medium text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    #{t.name} <span className="opacity-70">{t.cnt}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 p-3">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
        >
          <span className="flex items-center gap-2 truncate">
            <Settings className="h-4 w-4 shrink-0" />
            <span className="truncate">{user.displayName}</span>
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f5f5f7]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 border-r border-slate-200 lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over sidebar */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="h-full w-64 border-r border-slate-200 shadow-xl">{sidebarContent}</div>
          <div className="flex-1 bg-slate-900/35" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-4xl flex-col gap-2.5 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              {/* Search */}
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="全文搜索标题、备注、README、正文... (⌘K)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Quick-Save input */}
            <form onSubmit={handleQuickSave} className="flex items-center gap-2">
              <input
                value={quickInput}
                onChange={(e) => setQuickInput(e.target.value)}
                placeholder="粘贴网址，或直接粘贴微信/小红书/GitHub 混合分享口令，回车秒存..."
                className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm shadow-2xs focus:border-slate-900 focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingQuick || !quickInput.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-700 disabled:opacity-45"
              >
                {savingQuick ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                收藏
              </button>
            </form>

            {/* GitHub Smart Filter Bar */}
            {view === 'github' && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedLang('')}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                      !selectedLang
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    全部语言
                  </button>
                  {languages.map((item) => (
                    <button
                      key={item.language}
                      type="button"
                      onClick={() => setSelectedLang(item.language)}
                      className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                        selectedLang === item.language
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {item.language} <span className="opacity-65">{item.cnt}</span>
                    </button>
                  ))}
                </div>
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as 'created' | 'stars' | 'pushed')}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:outline-none"
                >
                  <option value="created">按收藏时间</option>
                  <option value="stars">按 ★ Star 最多</option>
                  <option value="pushed">按最近活跃</option>
                </select>
              </div>
            )}
          </div>
        </header>

        {/* Bookmark Feed */}
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-5 sm:px-6">
          {(selectedCollection || selectedTag) && (
            <div className="mb-3 flex items-center gap-2 text-xs text-slate-600">
              <span>当前筛选：</span>
              {selectedCollection && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-blue-700">
                  合集: {collections.find((c) => c.id === selectedCollection)?.name}
                  <button type="button" onClick={() => setSelectedCollection('')}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
              {selectedTag && (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-blue-700">
                  #{selectedTag}
                  <button type="button" onClick={() => setSelectedTag('')}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              )}
            </div>
          )}

          {loading && bookmarks.length === 0 ? (
            <div className="flex items-center justify-center py-20 text-sm text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在加载...
            </div>
          ) : bookmarks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center">
              <BookmarkIcon className="mx-auto h-9 w-9 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-700">这里还没有书签</p>
              <p className="mt-1 text-xs text-slate-400">
                在上方粘贴网址或 GitHub 仓库链接，回车即可 1 秒收藏。
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {bookmarks.map((bm) => (
                <BookmarkCard
                  key={bm.id}
                  bookmark={bm}
                  onOpenReader={setActiveBookmark}
                  onToggleStar={handleToggleStar}
                  onToggleRead={handleToggleRead}
                  onDelete={handleDelete}
                  onSelectTag={(t) => {
                    setSelectedCollection('');
                    setView('all');
                    setSelectedTag(t);
                  }}
                  onAdoptTopic={handleAdoptTopic}
                />
              ))}
            </div>
          )}
        </main>
      </div>

      {/* Offline Reader & Edit Drawer */}
      <ReaderDrawer
        bookmark={activeBookmark}
        collections={collections}
        onClose={() => setActiveBookmark(null)}
        onUpdated={(updated) => {
          setActiveBookmark(updated);
          setBookmarks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
          loadData();
        }}
      />

      {/* Settings & Import Modal */}
      <SettingsModal
        open={settingsOpen}
        user={user}
        linkedAccounts={linkedAccounts}
        onClose={() => setSettingsOpen(false)}
        onDataChanged={loadData}
        onLogout={handleLogout}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
