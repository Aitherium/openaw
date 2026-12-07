-- 004_unified_pillars.sql — Unified 4-pillar tables & schema extensions

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (requester_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_friend_requests_recipient ON friend_requests (recipient_id, status);
CREATE INDEX IF NOT EXISTS idx_friend_requests_requester ON friend_requests (requester_id, status);

CREATE TABLE IF NOT EXISTS friendships (
  user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_a, user_b),
  CHECK (user_a < user_b)
);

CREATE INDEX IF NOT EXISTS idx_friendships_b ON friendships (user_b);

CREATE TABLE IF NOT EXISTS connections (
  id TEXT PRIMARY KEY,
  requester_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (requester_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_connections_recipient ON connections (recipient_id, status);
CREATE INDEX IF NOT EXISTS idx_connections_requester ON connections (requester_id, status);

CREATE TABLE IF NOT EXISTS feed_post_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES feed_post_comments(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  vote_score INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  edited_at TEXT,
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_feed_post_comments_post ON feed_post_comments (post_id, created_at ASC);

CREATE TABLE IF NOT EXISTS feed_post_reactions (
  post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (post_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS thread_votes (
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dir INTEGER NOT NULL CHECK (dir IN (-1, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (thread_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_spaces (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  tagline TEXT NOT NULL DEFAULT '',
  theme_preset TEXT NOT NULL DEFAULT 'darkglass',
  accent_color TEXT NOT NULL DEFAULT '#5FA8FF',
  bg_color TEXT NOT NULL DEFAULT '#0d0c0a',
  surface_color TEXT NOT NULL DEFAULT '#171512',
  text_color TEXT NOT NULL DEFAULT '#f3efe6',
  font_family TEXT NOT NULL DEFAULT 'system',
  layout_mode TEXT NOT NULL DEFAULT 'classic',
  custom_bio_md TEXT NOT NULL DEFAULT '',
  featured_media_id TEXT,
  top_friends_json TEXT NOT NULL DEFAULT '[]',
  profile_song_title TEXT NOT NULL DEFAULT '',
  profile_song_media_id TEXT,
  widgets_json TEXT NOT NULL DEFAULT '{}',
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','friends','private')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS space_guestbook (
  id TEXT PRIMARY KEY,
  space_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_space_guestbook_owner ON space_guestbook (space_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','friends','project','private')),
  width INTEGER,
  height INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_media_assets_owner ON media_assets (owner_id, created_at DESC);

ALTER TABLE member_profiles ADD COLUMN company TEXT NOT NULL DEFAULT '';
ALTER TABLE member_profiles ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE member_profiles ADD COLUMN open_to_work INTEGER NOT NULL DEFAULT 0;
ALTER TABLE member_profiles ADD COLUMN experience_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE member_profiles ADD COLUMN education_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE member_profiles ADD COLUMN certifications_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE audit_log ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN entry_hash TEXT;

ALTER TABLE opportunity_applications ADD COLUMN reviewed_by TEXT;
ALTER TABLE opportunity_applications ADD COLUMN reviewed_at TEXT;
ALTER TABLE opportunity_applications ADD COLUMN reviewer_note TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS thread_reactions (
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (thread_id, user_id, emoji)
);

ALTER TABLE feed_posts ADD COLUMN edited_at TEXT;
ALTER TABLE opportunities ADD COLUMN updated_at TEXT;
