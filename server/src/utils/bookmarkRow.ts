import { safeJsonParse } from './tags';
import type { BookmarkType } from './url';

export interface CollectionRule {
  types?: BookmarkType[];
  tags?: string[];
  languages?: string[];
  excludeArchived?: boolean;
}

export interface BookmarkRow {
  id: string;
  user_id: string;
  url: string;
  raw_url: string | null;
  url_hash: string;
  domain: string;
  type: BookmarkType;
  title: string;
  description: string;
  note: string;
  ai_summary?: string;
  ai_tags_json?: string;
  ai_status?: 'none' | 'pending' | 'ok' | 'failed' | 'skipped';
  collection_id: string | null;
  tags_json: string;
  meta_json: string;
  favicon_key: string | null;
  cover_key: string | null;
  snapshot_key: string | null;
  snapshot_format: 'html' | 'markdown' | null;
  has_snapshot: number;
  is_unread: number;
  is_starred: number;
  is_archived: number;
  meta_status: 'pending' | 'queued' | 'ok' | 'failed';
  created_at: number;
  server_updated_at: number;
  deleted_at: number | null;
}

export interface BookmarkDto {
  id: string;
  url: string;
  rawUrl: string | null;
  domain: string;
  type: BookmarkType;
  title: string;
  description: string;
  note: string;
  aiSummary: string;
  aiTags: string[];
  aiStatus: 'none' | 'pending' | 'ok' | 'failed' | 'skipped';
  collectionId: string | null;
  tags: string[];
  meta: Record<string, unknown>;
  faviconUrl: string | null;
  coverUrl: string | null;
  snapshotFormat: 'html' | 'markdown' | null;
  hasSnapshot: boolean;
  isUnread: boolean;
  isStarred: boolean;
  isArchived: boolean;
  metaStatus: 'pending' | 'queued' | 'ok' | 'failed';
  createdAt: number;
  serverUpdatedAt: number;
  deletedAt: number | null;
}

export function serializeBookmark(row: BookmarkRow): BookmarkDto {
  return {
    id: row.id,
    url: row.url,
    rawUrl: row.raw_url,
    domain: row.domain,
    type: row.type,
    title: row.title,
    description: row.description,
    note: row.note,
    aiSummary: row.ai_summary ?? '',
    aiTags: safeJsonParse<string[]>(row.ai_tags_json, []),
    aiStatus: row.ai_status ?? 'none',
    collectionId: row.collection_id,
    tags: safeJsonParse<string[]>(row.tags_json, []),
    meta: safeJsonParse<Record<string, unknown>>(row.meta_json, {}),
    faviconUrl: row.favicon_key
      ? row.favicon_key.startsWith('http')
        ? row.favicon_key
        : `/api/media/${row.favicon_key}`
      : null,
    coverUrl: row.cover_key
      ? row.cover_key.startsWith('http')
        ? row.cover_key
        : `/api/media/${row.cover_key}`
      : null,
    snapshotFormat: row.snapshot_format,
    hasSnapshot: row.has_snapshot === 1,
    isUnread: row.is_unread === 1,
    isStarred: row.is_starred === 1,
    isArchived: row.is_archived === 1,
    metaStatus: row.meta_status,
    createdAt: row.created_at,
    serverUpdatedAt: row.server_updated_at,
    deletedAt: row.deleted_at,
  };
}
