-- openAW D1 SQLite Workspace & Social Schema (0002_workspaces_and_social.sql)
-- Idempotent migration pre-creating all social and workspace module tables and indexes.

-- ============================================================================
-- 1. Social Layer (src/social/social-api.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_follows (
  follower_id TEXT NOT NULL,
  following_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (follower_id, following_id)
);
CREATE INDEX IF NOT EXISTS idx_user_follows_following ON user_follows (following_id);

CREATE TABLE IF NOT EXISTS profile_endorsements (
  id TEXT PRIMARY KEY,
  target_user_id TEXT NOT NULL,
  endorser_id TEXT NOT NULL,
  skill TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  space_slug TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_endorsements_target ON profile_endorsements (target_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS feed_posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public',
  body TEXT NOT NULL,
  media_url TEXT NOT NULL DEFAULT '',
  link_url TEXT NOT NULL DEFAULT '',
  poll_json TEXT NOT NULL DEFAULT '',
  vote_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_feed_posts_created ON feed_posts (created_at DESC);

CREATE TABLE IF NOT EXISTS feed_post_votes (
  post_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  dir INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE IF NOT EXISTS comment_votes (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  dir INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  actor_login TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  target_url TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS dm_conversations (
  id TEXT PRIMARY KEY,
  user_a TEXT NOT NULL,
  user_b TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (user_a, user_b)
);

CREATE TABLE IF NOT EXISTS dm_messages (
  id TEXT PRIMARY KEY,
  conv_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_dm_messages_conv ON dm_messages (conv_id, created_at ASC);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  project_slug TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  compensation TEXT NOT NULL DEFAULT '',
  skills_json TEXT NOT NULL DEFAULT '[]',
  external_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_opportunities_status ON opportunities (status, created_at DESC);

CREATE TABLE IF NOT EXISTS opportunity_applications (
  id TEXT PRIMARY KEY,
  opp_id TEXT NOT NULL,
  applicant_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (opp_id, applicant_id)
);

CREATE TABLE IF NOT EXISTS world_events (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL DEFAULT '',
  location_url TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'openaw',
  external_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_world_events_starts ON world_events (starts_at ASC);

CREATE TABLE IF NOT EXISTS event_rsvps (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (event_id, user_id)
);

-- ============================================================================
-- 2. Workspace Docs (src/workspace-docs.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS workspace_docs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  parent_id TEXT,
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  icon TEXT NOT NULL DEFAULT '📄',
  content_md TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  source_url TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(project_id, slug)
);
CREATE INDEX IF NOT EXISTS idx_ws_docs_proj ON workspace_docs (project_id, pinned DESC, position ASC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ws_docs_parent ON workspace_docs (parent_id);

CREATE TABLE IF NOT EXISTS workspace_doc_revisions (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  content_md TEXT NOT NULL,
  edited_by TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_doc_rev_doc ON workspace_doc_revisions (doc_id, version DESC);

-- ============================================================================
-- 3. Workspace Tasks & Milestones (src/workspace-tasks.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS workspace_milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_milestones_proj ON workspace_milestones (project_id, position, created_at);

CREATE TABLE IF NOT EXISTS workspace_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  milestone_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'todo',
  lane TEXT NOT NULL DEFAULT 'now',
  priority TEXT NOT NULL DEFAULT 'p2',
  assignee_login TEXT,
  due_date TEXT,
  labels_json TEXT NOT NULL DEFAULT '[]',
  github_issue_url TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_tasks_proj ON workspace_tasks (project_id, status, position, created_at);
CREATE INDEX IF NOT EXISTS idx_ws_tasks_ms ON workspace_tasks (milestone_id);

CREATE TABLE IF NOT EXISTS workspace_task_checks (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_checks_task ON workspace_task_checks (task_id, position, created_at);

-- ============================================================================
-- 4. Workspace Realtime / AitherFlux (src/workspace-realtime.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS workspace_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_uid TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'general',
  event_type TEXT NOT NULL,
  entity_kind TEXT NOT NULL,
  entity_id TEXT,
  actor_id TEXT,
  actor_login TEXT NOT NULL DEFAULT 'system',
  actor_name TEXT,
  payload_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ws_events_proj_id ON workspace_events (project_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_ws_events_proj_chan ON workspace_events (project_id, channel, id DESC);

CREATE TABLE IF NOT EXISTS workspace_presence (
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  login TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  channel TEXT NOT NULL DEFAULT 'general',
  status TEXT NOT NULL DEFAULT 'online',
  typing INTEGER NOT NULL DEFAULT 0,
  typing_at TEXT,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_ws_presence_proj_seen ON workspace_presence (project_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS workspace_relay_bindings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT '*',
  room_id TEXT NOT NULL,
  relay_url TEXT NOT NULL,
  sync_mode TEXT NOT NULL DEFAULT 'bidirectional',
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(project_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_ws_relay_proj ON workspace_relay_bindings (project_id, channel);

-- ============================================================================
-- 5. GrantDesk & Global Law (src/workspace-grantdesk.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS law_edge_cache (
  cache_key TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  path TEXT NOT NULL DEFAULT '',
  as_of_date TEXT NOT NULL DEFAULT '',
  response_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS grant_kb_cards (
  slug TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  jurisdiction TEXT NOT NULL DEFAULT 'global',
  tags_json TEXT NOT NULL DEFAULT '[]',
  content_md TEXT NOT NULL,
  license TEXT NOT NULL DEFAULT 'CC0-1.0',
  source_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_grant_kb_cat ON grant_kb_cards (category, jurisdiction);

CREATE TABLE IF NOT EXISTS grant_investigations (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL DEFAULT '',
  user_id TEXT NOT NULL,
  org_name TEXT NOT NULL,
  ein TEXT NOT NULL DEFAULT '',
  topic TEXT NOT NULL,
  region TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL DEFAULT 'NEEDS_HUMAN_INPUT',
  dossier_json TEXT NOT NULL,
  draft_md TEXT NOT NULL,
  audit_json TEXT NOT NULL,
  doc_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_grant_inv_user ON grant_investigations (user_id, updated_at DESC);

-- ============================================================================
-- 6. AitherOne Notebooks, Databases, Sheets, Slides & Media (src/workspace-aitherone.js)
-- Note: Intentionally FK-free on project_slug/owner_id for starter-row seeding.
-- ============================================================================

CREATE TABLE IF NOT EXISTS aitherone_notebooks (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '📓',
  color TEXT NOT NULL DEFAULT '#5FA8FF',
  owner_id TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_nb_proj ON aitherone_notebooks (project_slug, updated_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_databases (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '📊',
  columns_json TEXT NOT NULL DEFAULT '[]',
  owner_id TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_db_proj ON aitherone_databases (project_slug, updated_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_db_rows (
  id TEXT PRIMARY KEY,
  database_id TEXT NOT NULL,
  project_slug TEXT NOT NULL,
  cells_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL DEFAULT 'system',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_rows_db ON aitherone_db_rows (database_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_doc_comments (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  project_slug TEXT NOT NULL,
  author_login TEXT NOT NULL,
  body TEXT NOT NULL,
  anchor_text TEXT NOT NULL DEFAULT '',
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_comments_doc ON aitherone_doc_comments (doc_id, created_at ASC);

CREATE TABLE IF NOT EXISTS aitherone_doc_proposals (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  project_slug TEXT NOT NULL,
  proposer TEXT NOT NULL,
  summary TEXT NOT NULL,
  proposed_md TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_one_proposals_proj ON aitherone_doc_proposals (project_slug, status, created_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_sheets (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '▦',
  rows_count INTEGER NOT NULL DEFAULT 16,
  cols_count INTEGER NOT NULL DEFAULT 8,
  cells_json TEXT NOT NULL DEFAULT '{}',
  tabs_json TEXT NOT NULL DEFAULT '',
  styles_json TEXT NOT NULL DEFAULT '{}',
  owner_id TEXT NOT NULL DEFAULT 'system',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_sheets_proj ON aitherone_sheets (project_slug, updated_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_slides (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  theme TEXT NOT NULL DEFAULT 'obsidian',
  slides_json TEXT NOT NULL DEFAULT '[]',
  owner_id TEXT NOT NULL DEFAULT 'system',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_slides_proj ON aitherone_slides (project_slug, updated_at DESC);

CREATE TABLE IF NOT EXISTS one_media (
  id TEXT PRIMARY KEY,
  project_slug TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  data_b64 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_one_media_proj ON one_media (project_slug, created_at DESC);

-- ============================================================================
-- 7. Crosslink & Crosstalk (src/workspace-crosslink.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS space_cross_links (
  id TEXT PRIMARY KEY,
  source_project_id TEXT NOT NULL,
  source_slug TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('project','message','thread')),
  source_id TEXT NOT NULL,
  source_channel_key TEXT,
  source_title TEXT NOT NULL DEFAULT '',
  source_excerpt TEXT NOT NULL DEFAULT '',
  target_project_id TEXT NOT NULL,
  target_slug TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_by_login TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cross_links_source ON space_cross_links (source_project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cross_links_target ON space_cross_links (target_project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cross_links_entity ON space_cross_links (source_kind, source_id);

CREATE TABLE IF NOT EXISTS space_sync_rules (
  id TEXT PRIMARY KEY,
  source_project_id TEXT NOT NULL,
  source_slug TEXT NOT NULL,
  source_kind TEXT NOT NULL DEFAULT 'openaw_space' CHECK (source_kind IN ('openaw_space','aither_space','town_venue')),
  target_project_id TEXT NOT NULL,
  target_slug TEXT NOT NULL,
  target_kind TEXT NOT NULL DEFAULT 'openaw_space' CHECK (target_kind IN ('openaw_space','aither_space','town_venue')),
  target_channel_key TEXT NOT NULL DEFAULT 'general',
  filter_mode TEXT NOT NULL DEFAULT 'updates' CHECK (filter_mode IN ('all','updates','releases','keyword')),
  keyword_tag TEXT NOT NULL DEFAULT '',
  aither_space_handle TEXT NOT NULL DEFAULT '',
  town_venue_id TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_by_login TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_rules_source ON space_sync_rules (source_project_id, enabled);
CREATE INDEX IF NOT EXISTS idx_sync_rules_target ON space_sync_rules (target_project_id, enabled);

CREATE TABLE IF NOT EXISTS space_sync_deliveries (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  origin_message_id TEXT NOT NULL,
  source_project_id TEXT NOT NULL,
  source_slug TEXT NOT NULL,
  source_kind TEXT NOT NULL DEFAULT 'message',
  source_endpoint_kind TEXT NOT NULL DEFAULT 'openaw_space',
  target_project_id TEXT NOT NULL,
  target_slug TEXT NOT NULL,
  target_endpoint_kind TEXT NOT NULL DEFAULT 'openaw_space',
  target_channel_key TEXT NOT NULL DEFAULT 'general',
  target_message_id TEXT NOT NULL,
  sync_hop INTEGER NOT NULL DEFAULT 1,
  payload_json TEXT NOT NULL DEFAULT '{}',
  delivery_status TEXT NOT NULL DEFAULT 'delivered',
  http_status INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(rule_id, origin_message_id)
);
CREATE INDEX IF NOT EXISTS idx_sync_deliveries_target ON space_sync_deliveries (target_project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_deliveries_source ON space_sync_deliveries (source_project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_deliveries_origin ON space_sync_deliveries (origin_message_id);
CREATE INDEX IF NOT EXISTS idx_sync_deliveries_target_msg ON space_sync_deliveries (target_message_id);

CREATE TABLE IF NOT EXISTS project_town_links (
  project_id TEXT PRIMARY KEY,
  town_venue_id TEXT NOT NULL,
  venue_name TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT 'Town Square',
  venue_url TEXT NOT NULL DEFAULT '',
  auto_sync_chatter INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS surface_bindings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  project_slug TEXT NOT NULL,
  surface_kind TEXT NOT NULL CHECK (surface_kind IN ('hearth','classroom','aither_workspace')),
  surface_id TEXT NOT NULL,
  surface_name TEXT NOT NULL DEFAULT '',
  surface_url TEXT NOT NULL DEFAULT '',
  visibility_policy TEXT NOT NULL DEFAULT 'private' CHECK (visibility_policy IN ('private','unlisted','public')),
  sync_enabled INTEGER NOT NULL DEFAULT 1,
  sync_direction TEXT NOT NULL DEFAULT 'bidirectional' CHECK (sync_direction IN ('outbound','inbound','bidirectional')),
  target_channel_key TEXT NOT NULL DEFAULT 'general',
  last_synced_at TEXT,
  last_sync_summary TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_by_login TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(project_id, surface_kind, surface_id)
);
CREATE INDEX IF NOT EXISTS idx_surface_bindings_surface ON surface_bindings (surface_kind, surface_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_surface_bindings_project ON surface_bindings (project_id, updated_at DESC);

-- ============================================================================
-- 8. Dual-Blog Studio (src/workspace-blogs.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS blog_sites (
  slug TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL DEFAULT 'system',
  owner_login TEXT NOT NULL DEFAULT 'system',
  project_slug TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  hosting_mode TEXT NOT NULL DEFAULT 'openaw_hosted',
  website_url TEXT NOT NULL DEFAULT '',
  import_rss_url TEXT NOT NULL DEFAULT '',
  substack_url TEXT NOT NULL DEFAULT '',
  substack_track TEXT NOT NULL DEFAULT 'journal',
  eng_label TEXT NOT NULL DEFAULT 'Engineering',
  journal_label TEXT NOT NULL DEFAULT 'Journal',
  publish_webhook_url TEXT NOT NULL DEFAULT '',
  github_repo TEXT NOT NULL DEFAULT '',
  webhook_secret TEXT NOT NULL DEFAULT '',
  custom_domain TEXT NOT NULL DEFAULT '',
  social_webhook_url TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS blog_posts (
  slug TEXT PRIMARY KEY,
  site_slug TEXT NOT NULL DEFAULT 'aitherium',
  post_slug TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  content_md TEXT NOT NULL DEFAULT '',
  track TEXT NOT NULL DEFAULT 'engineering',
  track_pinned INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  published_at TEXT NOT NULL DEFAULT '',
  tags_json TEXT NOT NULL DEFAULT '[]',
  author TEXT NOT NULL DEFAULT 'Author',
  canonical_url TEXT NOT NULL DEFAULT '',
  substack_sync TEXT NOT NULL DEFAULT 'skip',
  substack_url TEXT NOT NULL DEFAULT '',
  cover_image TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'openaw',
  created_by TEXT NOT NULL DEFAULT 'system',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blog_posts_track_status ON blog_posts (track, status, published_at DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_blog_posts_site_track ON blog_posts (site_slug, track, status, published_at DESC);

CREATE TABLE IF NOT EXISTS blog_sync_runs (
  id TEXT PRIMARY KEY,
  site_slug TEXT NOT NULL DEFAULT 'aitherium',
  ran_at TEXT NOT NULL,
  ran_by TEXT NOT NULL,
  veil_count INTEGER NOT NULL DEFAULT 0,
  engineering_count INTEGER NOT NULL DEFAULT 0,
  journal_count INTEGER NOT NULL DEFAULT 0,
  substack_matched INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS blog_webhook_deliveries (
  id TEXT PRIMARY KEY,
  site_slug TEXT NOT NULL,
  post_slug TEXT NOT NULL DEFAULT '',
  event TEXT NOT NULL DEFAULT 'post.published',
  target_url TEXT NOT NULL,
  status_code INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  response_snippet TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blog_webhook_deliveries_site ON blog_webhook_deliveries (site_slug, created_at DESC);

CREATE TABLE IF NOT EXISTS blog_subscribers (
  id TEXT PRIMARY KEY,
  site_slug TEXT NOT NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  unsubscribe_token TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'web',
  created_at TEXT NOT NULL,
  UNIQUE(site_slug, email)
);
CREATE INDEX IF NOT EXISTS idx_blog_subscribers_site_status ON blog_subscribers (site_slug, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_blog_subscribers_token ON blog_subscribers (unsubscribe_token);

CREATE TABLE IF NOT EXISTS blog_media (
  id TEXT PRIMARY KEY,
  site_slug TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  data_b64 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL DEFAULT 'member',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blog_media_site ON blog_media (site_slug, created_at DESC);

-- ============================================================================
-- 9. openAW Gigs (src/workspace-gigs.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS openaw_gigs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  app_slug TEXT NOT NULL,
  brief TEXT NOT NULL,
  spec_yaml TEXT NOT NULL DEFAULT '',
  tier_id TEXT NOT NULL DEFAULT 'app_micro_brick',
  budget_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  foundation_fee_bps INTEGER NOT NULL DEFAULT 1000,
  foundation_fee_cents INTEGER NOT NULL DEFAULT 0,
  builder_payout_cents INTEGER NOT NULL DEFAULT 0,
  fulfillment_mode TEXT NOT NULL DEFAULT 'openaw_members',
  brick_id TEXT NOT NULL,
  base_brick_version TEXT NOT NULL DEFAULT '1.0.0',
  status TEXT NOT NULL DEFAULT 'open',
  posted_by_user_id TEXT NOT NULL DEFAULT '',
  posted_by_login TEXT NOT NULL DEFAULT 'guest',
  claimed_by_user_id TEXT NOT NULL DEFAULT '',
  claimed_by_login TEXT NOT NULL DEFAULT '',
  stripe_connect_account_id TEXT NOT NULL DEFAULT '',
  commerce_order_id TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  repo_url TEXT NOT NULL DEFAULT '',
  pages_url TEXT NOT NULL DEFAULT '',
  bundle_sha256 TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_openaw_gigs_status ON openaw_gigs (status, created_at);

CREATE TABLE IF NOT EXISTS openaw_gig_submissions (
  id TEXT PRIMARY KEY,
  gig_id TEXT NOT NULL,
  builder_user_id TEXT NOT NULL,
  builder_login TEXT NOT NULL,
  repo_url TEXT NOT NULL,
  pages_url TEXT NOT NULL DEFAULT '',
  brick_id TEXT NOT NULL,
  bundle_sha256 TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'submitted',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_openaw_gig_subs_gig ON openaw_gig_submissions (gig_id);

CREATE TABLE IF NOT EXISTS openaw_builder_profiles (
  user_id TEXT PRIMARY KEY,
  login TEXT NOT NULL,
  headline TEXT NOT NULL DEFAULT '',
  skills_json TEXT NOT NULL DEFAULT '[]',
  github_handle TEXT NOT NULL DEFAULT '',
  stripe_connect_account_id TEXT NOT NULL DEFAULT '',
  payouts_enabled INTEGER NOT NULL DEFAULT 0,
  completed_gigs INTEGER NOT NULL DEFAULT 0,
  total_earned_cents INTEGER NOT NULL DEFAULT 0,
  foundation_contributed_cents INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
