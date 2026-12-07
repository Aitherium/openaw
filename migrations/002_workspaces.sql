-- 002_workspaces.sql — Workspace Docs, Tasks, AitherOne, Realtime & GrantDesk tables

CREATE TABLE IF NOT EXISTS workspace_docs (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_ws_docs_proj ON workspace_docs(project_id, pinned DESC, position ASC, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ws_docs_parent ON workspace_docs(parent_id);

CREATE TABLE IF NOT EXISTS workspace_doc_revisions (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES workspace_docs(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  title TEXT NOT NULL,
  content_md TEXT NOT NULL,
  edited_by TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ws_doc_rev_doc ON workspace_doc_revisions(doc_id, version DESC);

CREATE TABLE IF NOT EXISTS workspace_milestones (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  position INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ws_milestones_proj ON workspace_milestones(project_id, position, created_at);

CREATE TABLE IF NOT EXISTS workspace_tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  milestone_id TEXT REFERENCES workspace_milestones(id) ON DELETE SET NULL,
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

CREATE INDEX IF NOT EXISTS idx_ws_tasks_proj ON workspace_tasks(project_id, status, position, created_at);
CREATE INDEX IF NOT EXISTS idx_ws_tasks_ms ON workspace_tasks(milestone_id);

CREATE TABLE IF NOT EXISTS workspace_task_checks (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES workspace_tasks(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ws_checks_task ON workspace_task_checks(task_id, position, created_at);

-- Note: AitherOne tables intentionally omit strict FKs on project_slug/owner_id
-- because ensureAitherOneTables() seeds starter rows with owner_id='aither'/'system'
-- and project_slug='openaw' before projects/users may exist.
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

CREATE INDEX IF NOT EXISTS idx_one_nb_proj ON aitherone_notebooks(project_slug, updated_at DESC);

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

CREATE INDEX IF NOT EXISTS idx_one_db_proj ON aitherone_databases(project_slug, updated_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_db_rows (
  id TEXT PRIMARY KEY,
  database_id TEXT NOT NULL REFERENCES aitherone_databases(id) ON DELETE CASCADE,
  project_slug TEXT NOT NULL,
  cells_json TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL DEFAULT 'system',
  updated_by TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_one_rows_db ON aitherone_db_rows(database_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS aitherone_doc_comments (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES workspace_docs(id) ON DELETE CASCADE,
  project_slug TEXT NOT NULL,
  author_login TEXT NOT NULL,
  body TEXT NOT NULL,
  anchor_text TEXT NOT NULL DEFAULT '',
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_one_comments_doc ON aitherone_doc_comments(doc_id, created_at ASC);

CREATE TABLE IF NOT EXISTS aitherone_doc_proposals (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL REFERENCES workspace_docs(id) ON DELETE CASCADE,
  project_slug TEXT NOT NULL,
  proposer TEXT NOT NULL,
  summary TEXT NOT NULL,
  proposed_md TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewer TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_one_proposals_proj ON aitherone_doc_proposals(project_slug, status, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_uid TEXT NOT NULL UNIQUE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_ws_events_proj_id ON workspace_events(project_id, id ASC);
CREATE INDEX IF NOT EXISTS idx_ws_events_proj_chan ON workspace_events(project_id, channel, id DESC);

CREATE TABLE IF NOT EXISTS workspace_presence (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_ws_presence_proj_seen ON workspace_presence(project_id, last_seen_at DESC);

CREATE TABLE IF NOT EXISTS workspace_relay_bindings (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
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

CREATE INDEX IF NOT EXISTS idx_ws_relay_proj ON workspace_relay_bindings(project_id, channel);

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

CREATE INDEX IF NOT EXISTS idx_grant_kb_cat ON grant_kb_cards(category, jurisdiction);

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

CREATE INDEX IF NOT EXISTS idx_grant_inv_user ON grant_investigations(user_id, updated_at DESC);
