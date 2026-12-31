-- 0001_init.sql: Multi-user Bookmark System schema for Cloudflare D1

-- 1. Users table
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL;

-- 2. OAuth accounts (supports linking Google + Apple to a single user)
CREATE TABLE IF NOT EXISTS oauth_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google', 'apple')),
  provider_user_id TEXT NOT NULL,
  email TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(provider, provider_user_id)
);
CREATE INDEX IF NOT EXISTS idx_oauth_user ON oauth_accounts(user_id);

-- 3. Sessions (hashed refresh tokens for multi-device management & revocation)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name TEXT NOT NULL,
  platform TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- 4. Collections (top-level groups)
CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  icon TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_collections_sync ON collections(user_id, server_updated_at);

-- 5. Bookmarks
CREATE TABLE IF NOT EXISTS bookmarks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  raw_url TEXT,
  url_hash TEXT NOT NULL,
  domain TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'article'
    CHECK (type IN ('article', 'github_repo', 'github_code', 'github_issue', 'github_gist')),
  title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  collection_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  meta_json TEXT NOT NULL DEFAULT '{}',
  favicon_key TEXT,
  cover_key TEXT,
  snapshot_key TEXT,
  snapshot_format TEXT CHECK (snapshot_format IN ('html', 'markdown') OR snapshot_format IS NULL),
  has_snapshot INTEGER NOT NULL DEFAULT 0,
  is_unread INTEGER NOT NULL DEFAULT 1,
  is_starred INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  meta_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (meta_status IN ('pending', 'queued', 'ok', 'failed')),
  created_at INTEGER NOT NULL,
  server_updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE(user_id, url_hash)
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_sync ON bookmarks(user_id, server_updated_at);
CREATE INDEX IF NOT EXISTS idx_bookmarks_created ON bookmarks(user_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bookmarks_type ON bookmarks(user_id, type, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bookmarks_gh_lang
  ON bookmarks(user_id, json_extract(meta_json, '$.language'))
  WHERE type = 'github_repo' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_bookmarks_queued
  ON bookmarks(meta_status, created_at)
  WHERE deleted_at IS NULL AND meta_status = 'queued';

-- 6. Tags dictionary & mapping
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  server_updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  UNIQUE(user_id, name)
);
CREATE INDEX IF NOT EXISTS idx_tags_sync ON tags(user_id, server_updated_at);

CREATE TABLE IF NOT EXISTS bookmark_tags (
  bookmark_id TEXT NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (bookmark_id, tag_id)
);

-- 7. FTS5 full-text index (CJK padded + English unicode61 tokenizer)
CREATE VIRTUAL TABLE IF NOT EXISTS bookmarks_fts USING fts5(
  user_id UNINDEXED,
  bookmark_id UNINDEXED,
  title,
  description,
  note,
  domain,
  tags_text,
  snapshot_excerpt,
  tokenize = 'unicode61'
);
