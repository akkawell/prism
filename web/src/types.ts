export type BookmarkType =
  | 'article'
  | 'github_repo'
  | 'github_code'
  | 'github_issue'
  | 'github_gist';

export type SmartView = 'unread' | 'all' | 'starred' | 'github' | 'untagged' | 'archived';

export interface BookmarkMeta {
  owner?: string;
  repo?: string;
  defaultBranch?: string;
  language?: string | null;
  languageColor?: string | null;
  stars?: number;
  forks?: number;
  license?: string | null;
  topics?: string[];
  archived?: boolean;
  pushedAt?: number | null;
  avatarUrl?: string | null;
  filePath?: string;
  startLine?: number | null;
  endLine?: number | null;
  snippet?: string;
  number?: number;
  kind?: 'issue' | 'pr';
  state?: 'open' | 'closed' | 'merged';
  author?: string | null;
  comments?: number;
  files?: Array<{ filename: string; language?: string | null }>;
}

export interface Bookmark {
  id: string;
  url: string;
  rawUrl: string | null;
  domain: string;
  type: BookmarkType;
  title: string;
  description: string;
  note: string;
  aiSummary?: string;
  aiTags?: string[];
  aiStatus?: 'none' | 'pending' | 'ok' | 'failed' | 'skipped';
  collectionId: string | null;
  tags: string[];
  meta: BookmarkMeta;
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

export interface CollectionRule {
  types?: BookmarkType[];
  tags?: string[];
  languages?: string[];
  excludeArchived?: boolean;
}

export interface CollectionItem {
  id: string;
  name: string;
  icon: string | null;
  color?: string | null;
  rule?: CollectionRule | null;
  sortOrder: number;
  count: number;
}

export interface TagCount {
  id: string;
  name: string;
  cnt: number;
}

export interface BookmarkCounts {
  all: number;
  unread: number;
  starred: number;
  github: number;
  untagged: number;
  archived: number;
}

export interface AuthConfig {
  googleClientIds: string[];
  appleClientIds: string[];
  devLoginEnabled: boolean;
}

export interface UserProfile {
  id: string;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
}

export interface LinkedAccount {
  id: string;
  provider: 'google' | 'apple';
  email: string | null;
  createdAt: number;
}

export interface DeviceSession {
  id: string;
  deviceName: string;
  platform: string;
  lastSeenAt: number;
  createdAt: number;
  expiresAt: number;
}
