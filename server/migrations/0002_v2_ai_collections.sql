-- 0002_v2_ai_collections.sql: Smart collections rules + Workers AI summaries/tags + global URL AI cache & daily quota

ALTER TABLE collections ADD COLUMN color TEXT;
ALTER TABLE collections ADD COLUMN rule_json TEXT;

ALTER TABLE bookmarks ADD COLUMN ai_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE bookmarks ADD COLUMN ai_tags_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE bookmarks ADD COLUMN ai_status TEXT NOT NULL DEFAULT 'none'
  CHECK (ai_status IN ('none', 'pending', 'ok', 'failed', 'skipped'));

CREATE INDEX IF NOT EXISTS idx_bookmarks_ai_pending
  ON bookmarks(ai_status, created_at)
  WHERE deleted_at IS NULL AND ai_status = 'pending';

-- Global URL-level AI result cache (multiple users saving same URL only invoke AI once)
CREATE TABLE IF NOT EXISTS url_ai_cache (
  url_hash TEXT PRIMARY KEY,
  summary TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

-- Per-user daily AI quota tracker (anti-abuse & future Free/Pro tiering)
CREATE TABLE IF NOT EXISTS ai_usage_daily (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day_utc TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_utc)
);
