-- openAW D1 SQLite Initial Schema (0001_init.sql)
-- Idempotent canonical schema for Cloudflare D1: 14 core tables + 18 worker auxiliary tables.
-- Apply locally:  npx wrangler d1 migrations apply openaw --local
-- Apply remotely: npx wrangler d1 migrations apply openaw --remote

-- ============================================================================
-- 1. Core Identity, Sessions, API Tokens, Projects, Channels, Threads & Audit
-- ============================================================================

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE,
  login TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  gh_created_at TEXT,
  age_attested_at TEXT,
  tos_accepted_at TEXT,
  banned_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS api_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL DEFAULT 'read',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_tokens_user ON api_tokens (user_id);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  repo_full_name TEXT,
  is_hub INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','unlisted','private')),
  join_policy TEXT NOT NULL DEFAULT 'open' CHECK (join_policy IN ('open','invite')),
  discussion_policy TEXT NOT NULL DEFAULT 'members' CHECK (discussion_policy IN ('members','contributors')),
  verify_min_merged INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  group_kind TEXT NOT NULL DEFAULT 'community',
  world_link_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS memberships (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  verified_via TEXT,
  coc_accepted_at TEXT,
  muted_until TEXT,
  banned_at TEXT,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON memberships (user_id);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  topic TEXT DEFAULT '',
  guide TEXT DEFAULT '',
  tags TEXT DEFAULT '[]',
  lanes INTEGER NOT NULL DEFAULT 0,
  indexable INTEGER NOT NULL DEFAULT 0,
  slow_mode_s INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_channels_proj_key ON channels (project_id, key);

CREATE TABLE IF NOT EXISTS threads (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'post',
  title TEXT NOT NULL,
  body TEXT DEFAULT '',
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  tags TEXT DEFAULT '[]',
  status TEXT,
  lane TEXT,
  transcript TEXT,
  external_kind TEXT,
  external_number INTEGER,
  external_url TEXT,
  external_state TEXT,
  meta TEXT,
  reply_count INTEGER NOT NULL DEFAULT 0,
  vote_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_activity_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_threads_proj_chan_act ON threads (project_id, channel_id, deleted_at, last_activity_at DESC);
CREATE INDEX IF NOT EXISTS idx_threads_author ON threads (author_id);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  thread_id TEXT REFERENCES threads(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  reply_to TEXT,
  embed TEXT,
  parent_message_id TEXT DEFAULT NULL,
  vote_score INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  edited_at TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_messages_chan_thread ON messages (channel_id, thread_id, deleted_at, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_thread_parent ON messages (thread_id, parent_message_id);

CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS votes (
  thread_id TEXT NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (thread_id, user_id)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  target TEXT,
  detail TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_log_proj_created ON audit_log (project_id, created_at DESC);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  project_id TEXT,
  reporter_id TEXT,
  message_id TEXT,
  thread_id TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolved_by TEXT,
  resolved_at TEXT,
  resolution_action TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_reports_proj_status ON reports (project_id, status);

CREATE TABLE IF NOT EXISTS contribution_cards (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skills TEXT NOT NULL DEFAULT '',
  interests TEXT NOT NULL DEFAULT '',
  hours TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'open',
  mentor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ============================================================================
-- 2. Worker Auxiliary Tables (Spaces, Profiles, Search, Partners, Discord)
-- ============================================================================

CREATE TABLE IF NOT EXISTS project_privacy (
  project_id TEXT PRIMARY KEY,
  visibility TEXT NOT NULL DEFAULT 'private',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS project_world_meta (
  project_id TEXT PRIMARY KEY,
  group_kind TEXT NOT NULL DEFAULT 'community',
  world_link_json TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS project_invites (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'member',
  created_by TEXT NOT NULL,
  max_uses INTEGER DEFAULT 1,
  use_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS user_github_links (
  user_id TEXT PRIMARY KEY,
  github_id INTEGER UNIQUE NOT NULL,
  github_login TEXT NOT NULL,
  github_avatar_url TEXT,
  linked_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS project_space_links (
  project_id TEXT PRIMARY KEY,
  space_handle TEXT NOT NULL,
  space_url TEXT NOT NULL,
  display_name TEXT,
  entity_type TEXT,
  mood_emoji TEXT,
  mood_text TEXT,
  bio_excerpt TEXT,
  visitors INTEGER NOT NULL DEFAULT 0,
  theme_json TEXT,
  standing_json TEXT,
  guestbook_count INTEGER NOT NULL DEFAULT 0,
  readme_card_json TEXT,
  aionyn_verified INTEGER NOT NULL DEFAULT 0,
  sync_mode TEXT NOT NULL DEFAULT 'bidirectional',
  synced_at TEXT,
  linked_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS space_elements (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  atomic_num INTEGER NOT NULL DEFAULT 1,
  symbol TEXT NOT NULL,
  name TEXT NOT NULL,
  group_name TEXT NOT NULL DEFAULT 'Custom',
  badge TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  install_cmd TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '#38bdf8',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_space_elements_proj ON space_elements (project_id, atomic_num);

CREATE TABLE IF NOT EXISTS space_custom_pages (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  page_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '🧩',
  mode TEXT NOT NULL DEFAULT 'html',
  html_body TEXT NOT NULL DEFAULT '',
  external_url TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(project_id, page_slug)
);

CREATE TABLE IF NOT EXISTS member_shortlinks (
  slug TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  owner_login TEXT NOT NULL,
  space_slug TEXT NOT NULL DEFAULT '',
  space_url TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_member_shortlinks_user ON member_shortlinks (user_id, created_at);

CREATE TABLE IF NOT EXISTS link_reports (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  reporter_hash TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_link_reports_slug ON link_reports (slug, created_at);

CREATE TABLE IF NOT EXISTS member_profiles (
  user_id TEXT PRIMARY KEY,
  headline TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  skills_json TEXT NOT NULL DEFAULT '[]',
  languages_json TEXT NOT NULL DEFAULT '[]',
  non_tech_skills_json TEXT NOT NULL DEFAULT '[]',
  availability TEXT NOT NULL DEFAULT 'open',
  aither_space_handle TEXT NOT NULL DEFAULT '',
  github_url TEXT NOT NULL DEFAULT '',
  website_url TEXT NOT NULL DEFAULT '',
  location TEXT NOT NULL DEFAULT '',
  featured_projects_json TEXT NOT NULL DEFAULT '[]',
  linkedin_url TEXT NOT NULL DEFAULT '',
  discord_handle TEXT NOT NULL DEFAULT '',
  x_handle TEXT NOT NULL DEFAULT '',
  bsky_handle TEXT NOT NULL DEFAULT '',
  substack_url TEXT NOT NULL DEFAULT '',
  verification_tier TEXT NOT NULL DEFAULT 'unverified',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS project_wiki_links (
  project_id TEXT PRIMARY KEY,
  wiki_type TEXT NOT NULL DEFAULT 'mediawiki',
  base_url TEXT NOT NULL,
  api_url TEXT NOT NULL,
  site_name TEXT NOT NULL DEFAULT '',
  main_page TEXT NOT NULL DEFAULT 'Main Page',
  pages_json TEXT NOT NULL DEFAULT '[]',
  page_count INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT,
  linked_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS project_integrations (
  project_id TEXT PRIMARY KEY,
  github_token TEXT,
  workflow_file TEXT NOT NULL DEFAULT 'openaw-awzeal.yml',
  updated_by TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS search_cache (
  cache_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  query TEXT NOT NULL,
  response_json TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS world_model_beliefs (
  belief_id TEXT PRIMARY KEY,
  subject TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  predicate TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.8,
  query TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS partner_applications (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT NOT NULL,
  region TEXT NOT NULL,
  role TEXT NOT NULL,
  monthly_clients TEXT NOT NULL DEFAULT '',
  verticals_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'received',
  source_ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS discord_guilds (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  server_name TEXT NOT NULL,
  invite_url TEXT NOT NULL DEFAULT '',
  openaw_space TEXT NOT NULL DEFAULT '',
  owner_email TEXT NOT NULL DEFAULT '',
  owner_user_id TEXT NOT NULL DEFAULT '',
  owner_login TEXT NOT NULL DEFAULT '',
  discord_handle TEXT NOT NULL DEFAULT '',
  feedback_consent INTEGER NOT NULL DEFAULT 1,
  verification_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'validated_pending_bot',
  approval_status TEXT NOT NULL DEFAULT 'pending_approval',
  approved_by TEXT NOT NULL DEFAULT '',
  approved_at TEXT NOT NULL DEFAULT '',
  approval_notes TEXT NOT NULL DEFAULT '',
  source_ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_discord_guilds_gid ON discord_guilds (guild_id);

CREATE TABLE IF NOT EXISTS discord_installs (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  owner_user_id TEXT NOT NULL DEFAULT '',
  owner_login TEXT NOT NULL DEFAULT '',
  agents_json TEXT NOT NULL,
  inference_mode TEXT NOT NULL,
  feedback_ratings_opt_in INTEGER NOT NULL DEFAULT 1,
  openaw_space TEXT NOT NULL DEFAULT '',
  agents_monthly_usd INTEGER NOT NULL DEFAULT 0,
  inference_monthly_usd INTEGER NOT NULL DEFAULT 0,
  total_monthly_usd INTEGER NOT NULL DEFAULT 0,
  paid_skus_json TEXT NOT NULL DEFAULT '[]',
  activation_status TEXT NOT NULL DEFAULT 'pending_owner_approval',
  source_ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS discord_anon_feedback (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  rating TEXT NOT NULL,
  inference_mode TEXT NOT NULL DEFAULT 'hosted_free',
  latency_bucket TEXT NOT NULL DEFAULT 'unknown',
  tag TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
