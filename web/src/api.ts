import type {
  AuthConfig,
  Bookmark,
  BookmarkCounts,
  CollectionItem,
  DeviceSession,
  LinkedAccount,
  TagCount,
  UserProfile,
} from './types';

let refreshingPromise: Promise<boolean> | null = null;

async function tryRefreshSession(): Promise<boolean> {
  if (!refreshingPromise) {
    refreshingPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshingPromise = null;
      });
  }
  return refreshingPromise;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 401 && retryOn401 && !path.startsWith('/api/auth/')) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiFetch<T>(path, init, false);
    }
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error || `HTTP ${res.status}`);
  }

  return (await res.json()) as T;
}

export const api = {
  getAuthConfig: () => apiFetch<AuthConfig>('/api/auth/config', {}, false),
  loginDev: () =>
    apiFetch<{ user: UserProfile }>('/api/auth/dev', {
      method: 'POST',
      body: JSON.stringify({ deviceName: navigator.userAgent.slice(0, 48), platform: 'web' }),
    }, false),
  loginOAuth: (provider: 'google' | 'apple', idToken: string, fullName?: string) =>
    apiFetch<{ user: UserProfile }>(`/api/auth/oauth/${provider}`, {
      method: 'POST',
      body: JSON.stringify({
        idToken,
        fullName,
        deviceName: 'Web Browser',
        platform: 'web',
      }),
    }, false),
  getMe: () =>
    apiFetch<{ user: UserProfile; linkedAccounts: LinkedAccount[] }>('/api/auth/me'),
  getSessions: () => apiFetch<{ sessions: DeviceSession[] }>('/api/auth/sessions'),
  revokeSession: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/auth/sessions/${id}`, { method: 'DELETE' }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, false),

  listBookmarks: (params: URLSearchParams) =>
    apiFetch<{
      bookmarks: Bookmark[];
      counts?: BookmarkCounts;
      githubLanguages?: Array<{ language: string; cnt: number }>;
      tags?: TagCount[];
    }>(`/api/bookmarks?${params.toString()}`),

  quickSave: (payload: {
    input: string;
    title?: string;
    note?: string;
    tags?: string[];
    collectionId?: string | null;
  }) =>
    apiFetch<{ bookmark: Bookmark; existed: boolean }>('/api/bookmarks/quick', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateBookmark: (id: string, payload: Record<string, unknown>) =>
    apiFetch<{ bookmark: Bookmark }>(`/api/bookmarks/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteBookmark: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/bookmarks/${id}`, { method: 'DELETE' }),

  refreshBookmark: (id: string) =>
    apiFetch<{ bookmark: Bookmark }>(`/api/bookmarks/${id}/refresh`, { method: 'POST' }),

  getSnapshot: (id: string) =>
    apiFetch<{ id: string; title: string; url: string; format: 'markdown' | 'html'; content: string }>(
      `/api/bookmarks/${id}/snapshot`
    ),

  listCollections: () => apiFetch<{ collections: CollectionItem[] }>('/api/collections'),
  createCollection: (name: string) =>
    apiFetch<{ collection: CollectionItem }>('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  deleteCollection: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/collections/${id}`, { method: 'DELETE' }),

  importGitHubStars: (username: string, token?: string) =>
    apiFetch<{ imported: number; skipped: number }>('/api/github/import-stars', {
      method: 'POST',
      body: JSON.stringify({ username, token }),
    }),

  importHtmlFile: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiFetch<{ imported: number; skipped: number; totalParsed: number }>('/api/import', {
      method: 'POST',
      body: form,
    });
  },

  getAiUsage: () =>
    apiFetch<{ used: number; limit: number; remaining: number; enabled: boolean; model: string }>(
      '/api/ai/usage'
    ),

  triggerAiBackfill: () =>
    apiFetch<{ queued: number; immediate: number }>('/api/ai/backfill', {
      method: 'POST',
    }),
};
