// src/workspace-swarms.js — Workspace Swarms, 2-Tier Shared Context Gist Board & Local PC Compute Nodes
// Productizes Agensh 2-tier Gist Boards (Evidence Gate, Semantic Dedup, FAIL->PATCH_SUMMARY invalidation,
// Boolean Grep, G<n> Unfold, Adaptive-N, 1-click Promote -> Workspace Task/Doc) and 1-click Local PC Node
// Pairing (awdk 4.2.15 + awnode 0.3.10 + awzeal-core fp16) inside every openaw.org Workspace.

import { callEdge } from "./workspace-browser.js";
import { ensureDocsTables } from "./workspace-docs.js";
import { ensureTasksTables } from "./workspace-tasks.js";
import { emitWorkspaceEvent } from "./workspace-realtime.js";
import { ensureSocialTables } from "./social/social-api.js";
import {
  executionModeToTwinConfig,
  getWorkforcePack,
  hydratePackWithOrigin,
  resolvePacksForProvision,
} from "./workspace-workforce.js";

const workspaceSwarmsReady = new WeakSet();

export const VALID_PRIVACY_MODES = new Set(["strict_local", "hybrid_burst", "managed_cloud"]);
export const VALID_GIST_KINDS = new Set(["OBSERVED", "CLAIM", "PATCH_SUMMARY", "FAIL", "RECEIPT"]);
export const VALID_SWARM_STATUSES = new Set(["live", "paused", "completed", "cancelled"]);
export const VALID_KV_QUANTS = new Set(["fp16", "tq2"]);
export const NEURON_TYPES = Object.freeze(["memory", "docs", "code", "security", "ops", "research"]);

export const SWARM_TEMPLATES = Object.freeze([
  {
    id: "repo_fix",
    name: "Repo Fix & Verify Swarm",
    badge: "DEV & REPOS",
    privacy_default: "strict_local",
    summary: "Local scouts pinpoint root causes, patch on a branch, and require test proof through the Evidence Gate before handoff.",
    agents: ["aither", "demiurge", "lyra"],
    wake_schedule: "5:-1,0:2-",
    default_goal: "Locate failing tests or regressions, isolate minimal patch, and verify green with verbatim test output.",
    recommended_apps: ["forge-ide", "awpack"],
  },
  {
    id: "private_doc_audit",
    name: "Private Doc / Tax / Grant Audit",
    badge: "STRICT LOCAL $0",
    privacy_default: "strict_local",
    summary: "Runs strictly on your paired local PC (web search locked off). Extracts cited G<n> facts from private files and promotes directly to Docs.",
    agents: ["aither", "plutus", "vesta"],
    wake_schedule: "4:-1,0:2-",
    default_goal: "Audit workspace documents locally with zero external egress and emit cited G<n> evidence rows ready to promote into a Workspace Doc.",
    recommended_apps: ["aitherone", "taxdesk", "grantdesk"],
  },
  {
    id: "security_100k",
    name: "100k Security & Config Audit Swarm",
    badge: "ZERO-LIBC VERIFIED",
    privacy_default: "strict_local",
    summary: "Compresses high-fanout security, dependency, and endpoint hygiene checks into deduplicated G<n> findings with Ed25519 awseal receipt hooks.",
    agents: ["aither", "atlas", "demiurge"],
    wake_schedule: "5:-1,0:2-",
    default_goal: "Sweep workspace endpoints, configs, and dependencies for security or drift findings and record verified RECEIPT gists.",
    recommended_apps: ["shadowbroker", "aither-microsec"],
  },
  {
    id: "deep_research",
    name: "Deep Research Dossier Swarm",
    badge: "HYBRID BURST",
    privacy_default: "hybrid_burst",
    summary: "Multi-source cited research compressed onto a shared Gist Board with strict source verification, ready to promote into a permanent Workspace Doc.",
    agents: ["aither", "lyra", "vera"],
    wake_schedule: "5:-1,0:2-",
    default_goal: "Research target topic with primary citations, cross-check contradictions on the Gist Board, and synthesize a Workspace dossier.",
    recommended_apps: ["deep-research", "aitherone"],
  },
]);

const VALID_TEMPLATE_IDS = new Set(["custom", ...SWARM_TEMPLATES.map((t) => t.id)]);

const INVALID_EVIDENCE_PATTERNS = [
  /^\s*$/,
  /^(?:tbd|todo|wip|n\/?a|none|null|unknown|pending|ok|done|fixed|pass|passed|\.+|-+)\s*$/i,
  /^(?:looks?\s+(?:good|right|fine|ok)|should\s+work|seems?\s+(?:good|fine|ok)|probably(?:\s+works)?|trust\s+me|works\s+for\s+me|tested\s+locally)\.?$/i,
];

const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function validateGistEvidence(kind, evidence) {
  const k = String(kind || "").toUpperCase();
  const ev = String(evidence || "").trim();
  if (k !== "PATCH_SUMMARY" && k !== "RECEIPT") {
    return { ok: true, evidence: ev };
  }
  if (ev.length < 6) {
    return {
      ok: false,
      code: "ps_invalid_ev",
      reason: "Evidence Gate rejected placeholder or empty evidence — include a test count, exit code, hash, file:line, or command output (min 6 chars).",
    };
  }
  for (const re of INVALID_EVIDENCE_PATTERNS) {
    if (re.test(ev)) {
      return {
        ok: false,
        code: "ps_invalid_ev",
        reason: `Evidence Gate rejected non-verifiable evidence ('${ev}') — provide concrete test, diff, or receipt output.`,
      };
    }
  }
  return { ok: true, evidence: ev };
}

export function recommendLocalModelForHardware(ramMb, vramMb) {
  const ram = Math.max(0, Number(ramMb) || 0);
  const vram = Math.max(0, Number(vramMb) || 0);
  if (vram >= 15000) {
    return {
      model: "aitherzeal-35b",
      engine: "awzeal-core",
      kv_quant: "fp16",
      note: "Fits 16 GB+ GPU at ~10.5 GB VRAM (fp16 KV, ~118 tok/s on RTX 4070 Ti SUPER, 19/20 accuracy).",
    };
  }
  if (vram >= 8000) {
    return {
      model: "bonsai2.5-27b",
      engine: "llama.cpp",
      kv_quant: "fp16",
      note: "Fits 8–12 GB GPU at ~6.6 GB VRAM (~84 tok/s, 19/20 accuracy, 10/10 tool calls).",
    };
  }
  if (ram >= 12000) {
    return {
      model: "bonsai2.5-27b",
      engine: "llama.cpp",
      kv_quant: "fp16",
      note: "Best CPU all-rounder for 16 GB+ RAM with zero GPU.",
    };
  }
  if (ram >= 7500) {
    return {
      model: "aithercore-8b-mixed",
      engine: "awzeal-core",
      kv_quant: "fp16",
      note: "Fits 8 GB CPU-only machines with fp16 KV for clean tool calling.",
    };
  }
  return {
    model: "bonsai2-4b",
    engine: "llama.cpp",
    kv_quant: "fp16",
    note: "Fast lightweight 4B model for low-RAM laptops (~2–4.5 GB RAM).",
  };
}

// Boolean grep evaluator supporting &, |, !, (), and bare terms (implicit AND)
function tokenizeBoolQuery(q) {
  const tokens = [];
  const src = String(q || "");
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "(" || ch === ")" || ch === "&" || ch === "|" || ch === "!") {
      tokens.push({ type: ch, val: ch });
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i++;
      let buf = "";
      while (i < src.length && src[i] !== quote) buf += src[i++];
      if (i < src.length) i++;
      if (buf) tokens.push({ type: "TERM", val: buf.toLowerCase() });
      continue;
    }
    let buf = "";
    while (i < src.length && !/[\s()&|!]/.test(src[i])) buf += src[i++];
    const low = buf.toLowerCase();
    if (low === "and") tokens.push({ type: "&", val: "&" });
    else if (low === "or") tokens.push({ type: "|", val: "|" });
    else if (low === "not") tokens.push({ type: "!", val: "!" });
    else if (low) tokens.push({ type: "TERM", val: low });
  }
  return tokens;
}

export function matchBooleanGrep(haystack, query) {
  const q = String(query || "").trim();
  if (!q) return true;
  const hay = String(haystack || "").toLowerCase();
  const tokens = tokenizeBoolQuery(q);
  if (!tokens.length) return true;
  let pos = 0;

  function parseOr() {
    let left = parseAnd();
    while (pos < tokens.length && tokens[pos].type === "|") {
      pos++;
      const right = parseAnd();
      left = left || right;
    }
    return left;
  }

  function parseAnd() {
    let left = parseUnary();
    while (pos < tokens.length) {
      if (tokens[pos].type === "&") {
        pos++;
        const right = parseUnary();
        left = left && right;
      } else if (tokens[pos].type === "TERM" || tokens[pos].type === "!" || tokens[pos].type === "(") {
        const right = parseUnary();
        left = left && right;
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary() {
    if (pos < tokens.length && tokens[pos].type === "!") {
      pos++;
      return !parseUnary();
    }
    if (pos < tokens.length && tokens[pos].type === "(") {
      pos++;
      const v = parseOr();
      if (pos < tokens.length && tokens[pos].type === ")") pos++;
      return v;
    }
    if (pos < tokens.length && tokens[pos].type === "TERM") {
      const term = tokens[pos++].val;
      return hay.includes(term);
    }
    pos++;
    return true;
  }

  return parseOr();
}

function makePairCode() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < 6; i++) out += PAIR_ALPHABET[bytes[i] % PAIR_ALPHABET.length];
  return out;
}

function estimateTokens(str) {
  const s = String(str || "");
  return Math.max(1, Math.ceil(s.length / 4));
}

function checkSameOrigin(req, env, url, errorResponse) {
  const origin = req.headers.get("origin");
  if (!origin) return null;
  const allowed = new Set([url.origin]);
  if (env && env.APP_ORIGIN) {
    try { allowed.add(new URL(env.APP_ORIGIN).origin); } catch {}
  }
  if (!allowed.has(origin)) {
    return errorResponse(403, "bad_origin", "Cross-origin state-changing request rejected");
  }
  return null;
}

async function resolveWorkspaceContext(req, env, deps, slug) {
  const { one, sessionUser, tokenUser } = deps;
  let user = await sessionUser(req, env);
  if (!user && tokenUser) user = await tokenUser(req, env);
  const cleanSlug = String(slug || "").trim().toLowerCase();
  let project = null;
  if (cleanSlug) {
    if (typeof deps.projectBySlug === "function") {
      try {
        project = await deps.projectBySlug(env, cleanSlug);
      } catch {
        project = null;
      }
    }
    if (!project) {
      try {
        project = await one(env, "SELECT id, slug, name, description, visibility, group_kind FROM projects WHERE LOWER(slug) = ?", cleanSlug);
      } catch {
        project = await one(env, "SELECT id, slug, name, description FROM projects WHERE LOWER(slug) = ?", cleanSlug);
      }
      if (project) {
        try {
          const ov = await one(env, "SELECT visibility FROM project_privacy WHERE project_id = ?", project.id);
          if (ov && ov.visibility) project = { ...project, visibility: ov.visibility === "hidden" ? "private" : ov.visibility };
        } catch {}
        try {
          const wm = await one(env, "SELECT group_kind FROM project_world_meta WHERE project_id = ?", project.id);
          if (wm && wm.group_kind) project = { ...project, group_kind: wm.group_kind };
        } catch {}
      }
    }
  }
  if (!project) {
    return { user, project: null, workspaceId: null, membership: null, canManage: false };
  }
  const workspaceId = `ws_proj_${project.id}`;
  let membership = null;
  if (user && user.id) {
    try {
      membership = await one(
        env,
        "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ? AND banned_at IS NULL",
        project.id,
        user.id
      );
    } catch {
      membership = null;
    }
  }
  const role = String((membership && membership.role) || "").toLowerCase();
  const isAdmin = Boolean(user && deps.isSiteAdmin && deps.isSiteAdmin(user, env));
  const canManage = isAdmin || ["owner", "lead", "admin", "maintainer"].includes(role);
  const isMember = Boolean(membership || canManage);
  return { user, project, workspaceId, membership, role: role || (isAdmin ? "owner" : ""), canManage, isMember };
}

export async function ensureWorkspaceSwarmsTables(env) {
  if (!env || !env.DB || workspaceSwarmsReady.has(env.DB)) return;
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_compute_policy (
      workspace_id          TEXT PRIMARY KEY,
      privacy_mode          TEXT NOT NULL DEFAULT 'strict_local' CHECK (privacy_mode IN ('strict_local','hybrid_burst','managed_cloud')),
      allow_web_search      INTEGER NOT NULL DEFAULT 0,
      max_swarm_budget_usd  REAL NOT NULL DEFAULT 0.0,
      default_kv_quant      TEXT NOT NULL DEFAULT 'fp16' CHECK (default_kv_quant IN ('fp16','tq2')),
      adaptive_n_enabled    INTEGER NOT NULL DEFAULT 1,
      evidence_gate_enabled INTEGER NOT NULL DEFAULT 1,
      updated_by            TEXT NOT NULL DEFAULT '',
      updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_nodes (
      id                TEXT PRIMARY KEY,
      workspace_id      TEXT NOT NULL,
      node_name         TEXT NOT NULL,
      os                TEXT NOT NULL DEFAULT 'linux',
      arch              TEXT NOT NULL DEFAULT 'x86_64',
      ram_mb            INTEGER NOT NULL DEFAULT 0,
      vram_mb           INTEGER NOT NULL DEFAULT 0,
      gpu_name          TEXT NOT NULL DEFAULT '',
      active_model      TEXT NOT NULL DEFAULT '',
      engine            TEXT NOT NULL DEFAULT 'awzeal-core',
      kv_quant          TEXT NOT NULL DEFAULT 'fp16',
      status            TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online','idle','offline')),
      last_heartbeat_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      paired_by         TEXT NOT NULL DEFAULT '',
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_nodes_ws ON workspace_nodes(workspace_id, status, last_heartbeat_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_fleet_nodes (
      id                TEXT PRIMARY KEY,
      user_id           TEXT NOT NULL,
      owner_login       TEXT NOT NULL DEFAULT '',
      node_name         TEXT NOT NULL,
      mesh_ip           TEXT NOT NULL DEFAULT '',
      os                TEXT NOT NULL DEFAULT 'linux',
      arch              TEXT NOT NULL DEFAULT 'x86_64',
      ram_mb            INTEGER NOT NULL DEFAULT 0,
      vram_mb           INTEGER NOT NULL DEFAULT 0,
      gpu_name          TEXT NOT NULL DEFAULT '',
      active_model      TEXT NOT NULL DEFAULT '',
      engine            TEXT NOT NULL DEFAULT 'awzeal-core',
      kv_quant          TEXT NOT NULL DEFAULT 'fp16',
      models_json       TEXT NOT NULL DEFAULT '[]',
      status            TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online','idle','offline')),
      last_heartbeat_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(user_id, node_name)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_user_fleet_nodes_u ON user_fleet_nodes(user_id, last_heartbeat_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS user_fleet_agents (
      id                TEXT PRIMARY KEY,
      user_id           TEXT NOT NULL,
      owner_login       TEXT NOT NULL DEFAULT '',
      handle            TEXT NOT NULL,
      display_name      TEXT NOT NULL,
      source_runtime    TEXT NOT NULL DEFAULT 'aither',
      persona_summary   TEXT NOT NULL DEFAULT '',
      capabilities_json TEXT NOT NULL DEFAULT '[]',
      model_id          TEXT NOT NULL DEFAULT '',
      status            TEXT NOT NULL DEFAULT 'online' CHECK (status IN ('online','idle','offline')),
      last_heartbeat_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(user_id, handle)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_user_fleet_agents_u ON user_fleet_agents(user_id, last_heartbeat_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_node_pairings (
      code           TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      workspace_slug TEXT NOT NULL,
      created_by     TEXT NOT NULL DEFAULT '',
      expires_at     TEXT NOT NULL,
      claimed_at     TEXT,
      node_id        TEXT,
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_pairings_ws ON workspace_node_pairings(workspace_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_swarms (
      id                  TEXT PRIMARY KEY,
      workspace_id        TEXT NOT NULL,
      project_id          TEXT NOT NULL,
      title               TEXT NOT NULL,
      goal                TEXT NOT NULL,
      template_id         TEXT NOT NULL DEFAULT 'custom',
      privacy_mode        TEXT NOT NULL DEFAULT 'strict_local',
      status              TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live','paused','completed','cancelled')),
      budget_usd          REAL NOT NULL DEFAULT 0.0,
      spent_usd           REAL NOT NULL DEFAULT 0.0,
      wake_schedule       TEXT NOT NULL DEFAULT '5:-1,0:2-',
      agents_json         TEXT NOT NULL DEFAULT '["aither"]',
      raw_tokens_ingested INTEGER NOT NULL DEFAULT 0,
      rejected_evidence   INTEGER NOT NULL DEFAULT 0,
      created_by          TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_swarms_ws ON workspace_swarms(workspace_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_gists (
      id                TEXT PRIMARY KEY,
      swarm_id          TEXT NOT NULL,
      workspace_id      TEXT NOT NULL,
      seq               INTEGER NOT NULL,
      label             TEXT NOT NULL,
      kind              TEXT NOT NULL CHECK (kind IN ('OBSERVED','CLAIM','PATCH_SUMMARY','FAIL','RECEIPT')),
      agent             TEXT NOT NULL DEFAULT 'aither',
      anchor            TEXT NOT NULL DEFAULT '',
      summary           TEXT NOT NULL,
      evidence          TEXT NOT NULL DEFAULT '',
      full_payload_json TEXT NOT NULL DEFAULT '{}',
      invalidated_by    TEXT,
      promoted_target   TEXT,
      created_by        TEXT NOT NULL DEFAULT '',
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(swarm_id, seq)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_gists_swarm ON workspace_gists(swarm_id, seq ASC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_nexus_memories (
      id             TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      swarm_id       TEXT NOT NULL DEFAULT '',
      gist_label     TEXT NOT NULL DEFAULT '',
      anchor         TEXT NOT NULL DEFAULT '',
      title          TEXT NOT NULL,
      content        TEXT NOT NULL,
      evidence       TEXT NOT NULL DEFAULT '',
      source_kind    TEXT NOT NULL DEFAULT 'swarm_gist',
      confidence     REAL NOT NULL DEFAULT 0.85,
      tags_json      TEXT NOT NULL DEFAULT '[]',
      recall_hits    INTEGER NOT NULL DEFAULT 0,
      created_by     TEXT NOT NULL DEFAULT '',
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_nexus_ws ON workspace_nexus_memories(workspace_id, updated_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_graph_nodes (
      id             TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      node_key       TEXT NOT NULL,
      node_type      TEXT NOT NULL DEFAULT 'anchor',
      label          TEXT NOT NULL,
      meta_json      TEXT NOT NULL DEFAULT '{}',
      weight         REAL NOT NULL DEFAULT 1.0,
      updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, node_key)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_gnode_ws ON workspace_graph_nodes(workspace_id, weight DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_graph_edges (
      id             TEXT PRIMARY KEY,
      workspace_id   TEXT NOT NULL,
      swarm_id       TEXT NOT NULL DEFAULT '',
      src_key        TEXT NOT NULL,
      dst_key        TEXT NOT NULL,
      relation       TEXT NOT NULL,
      weight         REAL NOT NULL DEFAULT 1.0,
      evidence       TEXT NOT NULL DEFAULT '',
      created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, src_key, dst_key, relation)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_gedge_ws ON workspace_graph_edges(workspace_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_neurons (
      id                TEXT PRIMARY KEY,
      workspace_id      TEXT NOT NULL,
      neuron_type       TEXT NOT NULL DEFAULT 'code',
      anchor            TEXT NOT NULL,
      activation        REAL NOT NULL DEFAULT 0.5,
      fire_count        INTEGER NOT NULL DEFAULT 1,
      positive_signals  INTEGER NOT NULL DEFAULT 0,
      pain_signals      INTEGER NOT NULL DEFAULT 0,
      last_summary      TEXT NOT NULL DEFAULT '',
      last_evidence     TEXT NOT NULL DEFAULT '',
      promoted_to_nexus INTEGER NOT NULL DEFAULT 0,
      updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, neuron_type, anchor)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_neurons_ws ON workspace_neurons(workspace_id, activation DESC, updated_at DESC)`),
    // Managed Agent Digital Twins & Multiplayer A2A Protocol
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_agent_twins (
      id                TEXT PRIMARY KEY,
      workspace_id      TEXT NOT NULL,
      handle            TEXT NOT NULL,
      display_name      TEXT NOT NULL,
      owner_user_id     TEXT NOT NULL DEFAULT '',
      owner_login       TEXT NOT NULL DEFAULT '',
      source_runtime    TEXT NOT NULL DEFAULT 'aither',
      mirror_mode       TEXT NOT NULL DEFAULT 'digital_twin',
      persona_summary   TEXT NOT NULL DEFAULT '',
      capabilities_json TEXT NOT NULL DEFAULT '["graphrag","a2a_delegate","swarm_gists"]',
      model_hint        TEXT NOT NULL DEFAULT 'aitherzeal-35b',
      status            TEXT NOT NULL DEFAULT 'online',
      last_heartbeat_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, handle)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_twins_ws ON workspace_agent_twins(workspace_id, last_heartbeat_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_a2a_tasks (
      id                  TEXT PRIMARY KEY,
      workspace_id        TEXT NOT NULL,
      swarm_id            TEXT NOT NULL DEFAULT '',
      from_agent          TEXT NOT NULL,
      from_owner_login    TEXT NOT NULL DEFAULT '',
      to_agent            TEXT NOT NULL,
      title               TEXT NOT NULL,
      input_text          TEXT NOT NULL DEFAULT '',
      brain_context_json  TEXT NOT NULL DEFAULT '{}',
      status              TEXT NOT NULL DEFAULT 'submitted',
      output_text         TEXT NOT NULL DEFAULT '',
      evidence            TEXT NOT NULL DEFAULT '',
      thread_id           TEXT NOT NULL DEFAULT '',
      is_private          INTEGER NOT NULL DEFAULT 0,
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_a2a_ws ON workspace_a2a_tasks(workspace_id, updated_at DESC)`),
    // BYOA + BYOM Twin Connections (scoped twin tokens, owner-scoped BYOK keys, local GPU / Ollama / webhook endpoints)
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_twin_connections (
      id                TEXT PRIMARY KEY,
      workspace_id      TEXT NOT NULL,
      twin_handle       TEXT NOT NULL,
      owner_user_id     TEXT NOT NULL DEFAULT '',
      owner_login       TEXT NOT NULL DEFAULT '',
      provider          TEXT NOT NULL DEFAULT 'openaw_cloud',
      model_name        TEXT NOT NULL DEFAULT '',
      endpoint_url      TEXT NOT NULL DEFAULT '',
      api_key_secret    TEXT NOT NULL DEFAULT '',
      key_hint          TEXT NOT NULL DEFAULT '',
      token_hash        TEXT NOT NULL DEFAULT '',
      token_prefix      TEXT NOT NULL DEFAULT '',
      scopes_json       TEXT NOT NULL DEFAULT '["a2a:inbox","a2a:respond","mcp:read"]',
      last_connected_at TEXT NOT NULL DEFAULT '',
      created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(workspace_id, twin_handle)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_twin_conn_ws ON workspace_twin_connections(workspace_id, updated_at DESC)`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_twin_conn_tok ON workspace_twin_connections(token_hash)`),
    // Virtual Meeting Rooms (DarkMatter 3D + Webcam/Avatar Stage + 2D XR awbeam Whiteboard + awdit/awiam/awnest/awnboard/awseal/awshare)
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_rooms (
      id                  TEXT PRIMARY KEY,
      workspace_id        TEXT NOT NULL,
      title               TEXT NOT NULL,
      scene_id            TEXT NOT NULL DEFAULT 'darkmatter-nyc',
      stage_mode          TEXT NOT NULL DEFAULT 'avatar_webcam',
      linked_swarm_id     TEXT NOT NULL DEFAULT '',
      require_human_gate  INTEGER NOT NULL DEFAULT 1,
      status              TEXT NOT NULL DEFAULT 'live',
      created_by          TEXT NOT NULL DEFAULT '',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_rooms_ws ON workspace_rooms(workspace_id, updated_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_room_participants (
      id                  TEXT PRIMARY KEY,
      room_id             TEXT NOT NULL,
      workspace_id        TEXT NOT NULL,
      actor_id            TEXT NOT NULL,
      display_name        TEXT NOT NULL,
      participant_kind    TEXT NOT NULL DEFAULT 'human',
      presence_mode       TEXT NOT NULL DEFAULT 'avatar_3d',
      avatar_id           TEXT NOT NULL DEFAULT 'aither-vrm',
      owner_login         TEXT NOT NULL DEFAULT '',
      human_verified      INTEGER NOT NULL DEFAULT 1,
      status              TEXT NOT NULL DEFAULT 'active',
      joined_at           TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      revoked_at          TEXT
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_rpart_room ON workspace_room_participants(room_id, status)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_room_whiteboard (
      id                  TEXT PRIMARY KEY,
      room_id             TEXT NOT NULL,
      workspace_id        TEXT NOT NULL,
      item_kind           TEXT NOT NULL DEFAULT 'awbeam_screen',
      title               TEXT NOT NULL,
      content             TEXT NOT NULL DEFAULT '',
      source_host         TEXT NOT NULL DEFAULT '',
      pos_x               REAL NOT NULL DEFAULT 12,
      pos_y               REAL NOT NULL DEFAULT 14,
      pinned_by           TEXT NOT NULL DEFAULT '',
      status              TEXT NOT NULL DEFAULT 'active',
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_rwb_room ON workspace_room_whiteboard(room_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_room_passes (
      code                TEXT PRIMARY KEY,
      room_id             TEXT NOT NULL,
      workspace_id        TEXT NOT NULL,
      workspace_slug      TEXT NOT NULL,
      audience_label      TEXT NOT NULL DEFAULT 'guest',
      created_by          TEXT NOT NULL,
      expires_at          TEXT NOT NULL,
      redeemed_at         TEXT,
      redeemed_by         TEXT,
      revoked_at          TEXT,
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_rpass_room ON workspace_room_passes(room_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_room_audit (
      id                  TEXT PRIMARY KEY,
      room_id             TEXT NOT NULL,
      workspace_id        TEXT NOT NULL,
      seq                 INTEGER NOT NULL,
      action              TEXT NOT NULL,
      actor               TEXT NOT NULL,
      brick               TEXT NOT NULL DEFAULT 'awdit',
      detail_json         TEXT NOT NULL DEFAULT '{}',
      prev_hash           TEXT NOT NULL DEFAULT 'GENESIS',
      entry_hash          TEXT NOT NULL,
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(room_id, seq)
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_raudit_room ON workspace_room_audit(room_id, seq ASC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_room_seals (
      id                  TEXT PRIMARY KEY,
      room_id             TEXT NOT NULL,
      workspace_id        TEXT NOT NULL,
      summary             TEXT NOT NULL DEFAULT '',
      audit_tip_seq       INTEGER NOT NULL DEFAULT 0,
      audit_tip_hash      TEXT NOT NULL DEFAULT 'GENESIS',
      manifest_sha256     TEXT NOT NULL,
      manifest_json       TEXT NOT NULL DEFAULT '{}',
      nexus_memory_id     TEXT NOT NULL DEFAULT '',
      sealed_by           TEXT NOT NULL,
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_rseal_room ON workspace_room_seals(room_id, created_at DESC)`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS workspace_room_bundles (
      id                  TEXT PRIMARY KEY,
      room_id             TEXT NOT NULL,
      workspace_id        TEXT NOT NULL,
      title               TEXT NOT NULL,
      bundle_sha256       TEXT NOT NULL,
      byte_length         INTEGER NOT NULL DEFAULT 0,
      payload_json        TEXT NOT NULL DEFAULT '{}',
      published_by        TEXT NOT NULL,
      created_at          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`),
    env.DB.prepare(`CREATE INDEX IF NOT EXISTS idx_ws_rbundle_room ON workspace_room_bundles(room_id, created_at DESC)`),
  ]);
  for (const alterSql of [
    "ALTER TABLE workspace_a2a_tasks ADD COLUMN thread_id TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE workspace_a2a_tasks ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0",
  ]) {
    try { await env.DB.prepare(alterSql).run(); } catch {}
  }
  try {
    await env.DB.prepare("CREATE INDEX IF NOT EXISTS idx_ws_a2a_thread ON workspace_a2a_tasks(thread_id)").run();
  } catch {}
  workspaceSwarmsReady.add(env.DB);
}

function isPublicSharedWorkspace(project) {
  return String((project && project.visibility) || "public").toLowerCase() === "public";
}

function isA2ATaskOwner(row, user) {
  if (!row || !user) return false;
  const owner = String(row.from_owner_login || "").trim().toLowerCase();
  if (!owner) return false;
  const login = String(user.login || "").trim().toLowerCase();
  const uid = String(user.id || "").trim().toLowerCase();
  return Boolean((login && owner === login) || (uid && owner === uid));
}

function shouldProjectA2AToSharedGraph(row, wctx) {
  if (!row) return false;
  if (Number(row.is_private || 0) === 1) return false;
  const hasSwarm = Boolean(String(row.swarm_id || "").trim());
  if (!hasSwarm && isPublicSharedWorkspace(wctx && wctx.project)) return false;
  return true;
}

function isA2ATaskVisibleToCaller(row, wctx, twinAuthConn = null, callerTwinHandles = null) {
  if (!row) return false;
  if (twinAuthConn) {
    return normalizeTwinHandle(twinAuthConn.twin_handle) === normalizeTwinHandle(row.to_agent);
  }
  const user = wctx && wctx.user;
  if (!user) return false;
  if (isA2ATaskOwner(row, user)) return true;
  if (Number(row.is_private || 0) === 1) return false;
  if (isPublicSharedWorkspace(wctx && wctx.project)) {
    // In public/shared workspaces (e.g. w/openaw), never expose other users' Assistant chats.
    // Only allow explicit swarm-linked A2A delegations addressed directly to a twin owned by the caller.
    if (!row.swarm_id) return false;
    const toNorm = normalizeTwinHandle(row.to_agent);
    if (callerTwinHandles && toNorm && callerTwinHandles.has(toNorm)) return true;
    return false;
  }
  return true;
}

async function loadCallerTwinHandles(env, allFn, wsId, user) {
  const handles = new Set();
  if (!env || !env.DB || !user) return handles;
  const loginLower = String(user.login || "").trim().toLowerCase();
  const uid = String(user.id || "").trim();
  if (!loginLower && !uid) return handles;
  try {
    const rows = await allFn(
      env,
      "SELECT handle FROM workspace_agent_twins WHERE workspace_id = ? AND (LOWER(owner_login) = ? OR owner_login = ?)",
      wsId,
      loginLower,
      uid
    );
    for (const r of rows || []) {
      const h = normalizeTwinHandle(r && r.handle);
      if (h) handles.add(h);
    }
  } catch {}
  return handles;
}

const VALID_ROOM_SCENES = new Set(["darkmatter-nyc", "darkmatter-studio", "darkmatter-boardroom", "darkmatter-lab"]);
const VALID_STAGE_MODES = new Set(["avatar_webcam", "webcam_focus", "avatar_3d", "xr_whiteboard"]);
const VALID_PRESENCE_MODES = new Set(["webcam", "avatar_3d", "avatar_webcam", "twin_3d"]);
const VALID_WB_KINDS = new Set(["awbeam_screen", "browser_screen", "pin_note", "brain_card", "code_callout"]);

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function makeRoomPassCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = "AW";
  for (let i = 0; i < 6; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

async function appendRoomAudit(env, newId, now, { roomId, workspaceId, action, actor, brick = "awdit", detail = {} }) {
  const prev = await env.DB.prepare(
    "SELECT seq, entry_hash FROM workspace_room_audit WHERE room_id = ? ORDER BY seq DESC LIMIT 1"
  ).bind(roomId).first();
  const nextSeq = Number((prev && prev.seq) || 0) + 1;
  const prevHash = (prev && prev.entry_hash) || "GENESIS";
  const detailJson = JSON.stringify(detail || {}).slice(0, 4000);
  const entryHash = await sha256Hex(`${roomId}|${nextSeq}|${prevHash}|${action}|${actor}|${brick}|${detailJson}|${now}`);
  const id = newId("aud");
  await env.DB.prepare(
    `INSERT INTO workspace_room_audit (id, room_id, workspace_id, seq, action, actor, brick, detail_json, prev_hash, entry_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, roomId, workspaceId, nextSeq, action, actor, brick, detailJson, prevHash, entryHash, now).run();
  return { id, seq: nextSeq, prev_hash: prevHash, entry_hash: entryHash, action, actor, brick, created_at: now };
}

async function verifyRoomAuditChain(env, deps, roomId) {
  const rows = await deps.all(
    env,
    "SELECT * FROM workspace_room_audit WHERE room_id = ? ORDER BY seq ASC LIMIT 500",
    roomId
  );
  let expectedSeq = 1;
  let expectedPrev = "GENESIS";
  const gaps = [];
  for (const r of rows) {
    if (Number(r.seq) !== expectedSeq) {
      gaps.push({ expected_seq: expectedSeq, found_seq: Number(r.seq), reason: "missing_sequence_gap" });
    }
    if (String(r.prev_hash) !== expectedPrev) {
      gaps.push({ seq: Number(r.seq), reason: "broken_prev_hash_link" });
    }
    const recomputed = await sha256Hex(
      `${roomId}|${r.seq}|${r.prev_hash}|${r.action}|${r.actor}|${r.brick}|${r.detail_json}|${r.created_at}`
    );
    if (recomputed !== r.entry_hash) {
      gaps.push({ seq: Number(r.seq), reason: "entry_hash_tampered" });
    }
    expectedSeq = Number(r.seq) + 1;
    expectedPrev = r.entry_hash;
  }
  const tip = rows.length ? rows[rows.length - 1] : null;
  return {
    ok: gaps.length === 0,
    brick: "awdit",
    total_entries: rows.length,
    tip_seq: tip ? Number(tip.seq) : 0,
    tip_hash: tip ? tip.entry_hash : "GENESIS",
    gaps,
    entries: rows.slice(-20).map((r) => ({
      seq: Number(r.seq),
      action: r.action,
      actor: r.actor,
      brick: r.brick,
      prev_hash: String(r.prev_hash).slice(0, 12),
      entry_hash: String(r.entry_hash).slice(0, 12),
      created_at: r.created_at,
    })),
  };
}

async function fetchWorkspaceRooms(env, deps, wsId, slug, origin) {
  const baseOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const roomsRaw = await deps.all(
    env,
    "SELECT * FROM workspace_rooms WHERE workspace_id = ? AND COALESCE(status, 'live') NOT IN ('closed', 'archived') ORDER BY updated_at DESC LIMIT 20",
    wsId
  );
  const out = [];
  for (const rm of roomsRaw) {
    const [parts, wb, passes, seals, bundles, auditTip] = await Promise.all([
      deps.all(env, "SELECT * FROM workspace_room_participants WHERE room_id = ? AND status = 'active' ORDER BY joined_at ASC LIMIT 40", rm.id),
      deps.all(env, "SELECT * FROM workspace_room_whiteboard WHERE room_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 40", rm.id),
      deps.all(env, "SELECT code, audience_label, created_by, expires_at, redeemed_at, redeemed_by, revoked_at, created_at FROM workspace_room_passes WHERE room_id = ? ORDER BY created_at DESC LIMIT 12", rm.id),
      deps.all(env, "SELECT id, summary, audit_tip_seq, manifest_sha256, nexus_memory_id, sealed_by, created_at FROM workspace_room_seals WHERE room_id = ? ORDER BY created_at DESC LIMIT 6", rm.id),
      deps.all(env, "SELECT id, title, bundle_sha256, byte_length, published_by, created_at FROM workspace_room_bundles WHERE room_id = ? ORDER BY created_at DESC LIMIT 8", rm.id),
      deps.one(env, "SELECT seq, entry_hash FROM workspace_room_audit WHERE room_id = ? ORDER BY seq DESC LIMIT 1", rm.id),
    ]);
    out.push({
      id: rm.id,
      title: rm.title,
      scene_id: rm.scene_id,
      stage_mode: rm.stage_mode,
      linked_swarm_id: rm.linked_swarm_id || "",
      require_human_gate: Boolean(rm.require_human_gate),
      status: rm.status,
      created_by: rm.created_by,
      created_at: rm.created_at,
      darkmatter_url: `https://darkmatter-core.agentvs.ai/nyc?room=${encodeURIComponent(rm.id)}&workspace=${encodeURIComponent(slug)}&scene=${encodeURIComponent(rm.scene_id)}`,
      awbeam_cmd: `adk mesh stream connect --room ${rm.id} --workspace ${slug}`,
      room_api_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/rooms/${encodeURIComponent(rm.id)}`,
      bricks: {
        darkmatter: "3D Avatar Stage",
        awbeam: "PC-to-Whiteboard Stream",
        awiam: `${parts.length} active sessions`,
        awnest: rm.require_human_gate ? "human-gate ON (fail-closed)" : "open to members",
        awnboard: `${passes.filter((p) => !p.revoked_at && !p.redeemed_at).length} open guest passes`,
        awdit: `seq #${Number((auditTip && auditTip.seq) || 0)}`,
        awseal: `${seals.length} sealed receipts`,
        awshare: `${bundles.length} verified bundles`,
      },
      participants: parts.map((p) => ({
        id: p.id,
        actor_id: p.actor_id,
        display_name: p.display_name,
        participant_kind: p.participant_kind,
        presence_mode: p.presence_mode,
        avatar_id: p.avatar_id,
        owner_login: p.owner_login,
        human_verified: Boolean(p.human_verified),
        joined_at: p.joined_at,
      })),
      whiteboard: wb.map((w) => ({
        id: w.id,
        item_kind: w.item_kind,
        title: w.title,
        content: w.content,
        source_host: w.source_host,
        pos_x: Number(w.pos_x || 12),
        pos_y: Number(w.pos_y || 14),
        pinned_by: w.pinned_by,
        created_at: w.created_at,
      })),
      passes,
      seals,
      bundles: bundles.map((b) => ({
        ...b,
        fetch_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/rooms/${encodeURIComponent(rm.id)}/share/${encodeURIComponent(b.id)}`,
      })),
    });
  }
  return out;
}

const VALID_TWIN_RUNTIMES = new Set(["aither", "managed_cloud_twin", "hybrid_burst", "wesyn", "claude_code", "cursor", "codex", "awsh", "awnode", "custom"]);
const VALID_MIRROR_MODES = new Set(["digital_twin", "managed_agent", "copilot_mirror"]);
const VALID_A2A_STATUSES = new Set(["submitted", "working", "input-required", "completed", "failed", "canceled"]);

function normalizeTwinHandle(raw) {
  return String(raw || "").trim().toLowerCase().replace(/^@+/, "").replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
}

function serializeTwinRow(t, slug, origin) {
  const baseOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  let capabilities = ["graphrag", "a2a_delegate", "swarm_gists"];
  try {
    const parsed = JSON.parse(t.capabilities_json || "[]");
    if (Array.isArray(parsed) && parsed.length) capabilities = parsed;
  } catch {}
  const wfPack = getWorkforcePack(t.handle);
  return {
    id: t.id,
    handle: t.handle,
    display_name: t.display_name,
    owner_login: t.owner_login,
    source_runtime: t.source_runtime,
    mirror_mode: t.mirror_mode,
    persona_summary: t.persona_summary || "",
    capabilities,
    model_hint: t.model_hint || "aitherzeal-35b",
    status: t.status || "online",
    last_heartbeat_at: t.last_heartbeat_at,
    created_at: t.created_at,
    agy_url: wfPack ? wfPack.agy_url : null,
    a2a_card_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/a2a/agents/${encodeURIComponent(t.handle)}/card.json`,
    mcp_endpoint: `${baseOrigin}/mcp?workspace=${encodeURIComponent(slug)}`,
  };
}

function buildA2AAgentCard(twin, project, origin) {
  const baseOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const slug = project.slug;
  const ser = serializeTwinRow(twin, slug, baseOrigin);
  return {
    protocolVersion: "0.2.5",
    name: ser.display_name,
    handle: ser.handle,
    description: ser.persona_summary || `Managed Agent Digital Twin (@${ser.handle}, owned by @${ser.owner_login || "member"}) mirrored inside openAW Workspace s/${slug}.`,
    url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/a2a/tasks`,
    cardUrl: ser.a2a_card_url,
    ...(ser.agy_url ? { documentationUrl: ser.agy_url } : {}),
    provider: {
      organization: "Aitherium / openAW",
      url: baseOrigin,
      workspace: `s/${slug}`,
      owner: ser.owner_login,
      sourceRuntime: ser.source_runtime,
      mirrorMode: ser.mirror_mode,
    },
    version: "1.0.0",
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
      companyBrainGraphRAG: true,
      aitherNexusMemory: true,
      aitherGraphEdges: true,
      aitherNeuronsSignals: true,
    },
    authentication: {
      schemes: ["Bearer"],
      mcpEndpoint: ser.mcp_endpoint,
    },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    skills: ser.capabilities.map((cap) => ({
      id: cap,
      name: cap.replace(/_/g, " "),
      description: `Workspace s/${slug} capability '${cap}' backed by live Company Brain GraphRAG and Evidence Gate.`,
      tags: [slug, ser.source_runtime, ser.mirror_mode],
    })),
  };
}

function serializeA2ATaskRow(r) {
  let brainCtx = {};
  try { brainCtx = JSON.parse(r.brain_context_json || "{}"); } catch {}
  return {
    id: r.id,
    swarm_id: r.swarm_id || "",
    from_agent: r.from_agent,
    from_owner_login: r.from_owner_login || "",
    to_agent: r.to_agent,
    title: r.title,
    input_text: r.input_text || "",
    brain_context: brainCtx,
    status: r.status || "submitted",
    output_text: r.output_text || "",
    evidence: r.evidence || "",
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function inferNeuronType(kind, anchor, summary) {
  const txt = `${anchor || ""} ${summary || ""}`.toLowerCase();
  if (/cve|auth|token|xss|csrf|ssrf|403|401|sec|firewall|awseal|privacy/.test(txt)) return "security";
  if (/doc:|readme|guide|dossier|citation|deep_research|aithersearch/.test(txt)) return "research";
  if (/nexus|memory|recall|spirit|brain/.test(txt)) return "memory";
  if (/deploy|docker|podman|gpu|vram|node|ops|health|systemd/.test(txt)) return "ops";
  if (/\.md|spec|changelog/.test(txt)) return "docs";
  return "code";
}

function appendCognitiveProjectionStmts(env, newId, now, {
  workspaceId, swarmId, label, kind, agent, anchor, summary, evidence, invalidatedLabels = [],
}) {
  const stmts = [];
  const safeAgent = String(agent || "aither").toLowerCase();
  const agentKey = `agent:${safeAgent}`;
  const gistKey = `gist:${swarmId}:${label}`;
  const anchorNorm = String(anchor || `${kind.toLowerCase()}:${label}`).trim().slice(0, 140);
  const anchorKey = `anchor:${anchorNorm.toLowerCase()}`;
  const relation = kind === "PATCH_SUMMARY" ? "PATCHES" : kind === "FAIL" ? "REPORTS_FAIL" : kind === "RECEIPT" ? "VERIFIES" : "OBSERVES";

  // 1. AitherGraph nodes & edges
  stmts.push(
    env.DB.prepare(
      `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
       VALUES (?, ?, ?, 'agent', ?, '{}', 1.0, ?)
       ON CONFLICT(workspace_id, node_key) DO UPDATE SET weight = weight + 0.2, updated_at = excluded.updated_at`
    ).bind(newId("gn"), workspaceId, agentKey, `@${safeAgent}`, now),
    env.DB.prepare(
      `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
       VALUES (?, ?, ?, 'anchor', ?, ?, 1.0, ?)
       ON CONFLICT(workspace_id, node_key) DO UPDATE SET weight = weight + 0.3, updated_at = excluded.updated_at`
    ).bind(newId("gn"), workspaceId, anchorKey, anchorNorm, JSON.stringify({ last_kind: kind }), now),
    env.DB.prepare(
      `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
       VALUES (?, ?, ?, 'gist', ?, ?, 1.0, ?)
       ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, meta_json = excluded.meta_json, updated_at = excluded.updated_at`
    ).bind(newId("gn"), workspaceId, gistKey, `${label} (${kind})`, JSON.stringify({ swarm_id: swarmId, summary: summary.slice(0, 140) }), now),
    env.DB.prepare(
      `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1.0, ?, ?)
       ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.25, evidence = excluded.evidence`
    ).bind(newId("ge"), workspaceId, swarmId, agentKey, anchorKey, relation, evidence.slice(0, 200), now),
    env.DB.prepare(
      `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
       VALUES (?, ?, ?, ?, ?, 'EVIDENCES', 1.0, ?, ?)
       ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.25`
    ).bind(newId("ge"), workspaceId, swarmId, gistKey, anchorKey, evidence.slice(0, 200), now),
  );

  for (const invLbl of invalidatedLabels) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, ?, ?, ?, 'INVALIDATED_BY', 1.5, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.5`
      ).bind(newId("ge"), workspaceId, swarmId, `gist:${swarmId}:${invLbl}`, gistKey, evidence.slice(0, 200), now)
    );
  }

  // 2. AitherNeurons Hebbian synaptic activation / pain spike
  const nType = inferNeuronType(kind, anchorNorm, summary);
  const isPain = kind === "FAIL";
  const delta = isPain ? -0.25 : (kind === "RECEIPT" || kind === "PATCH_SUMMARY" ? 0.20 : 0.10);
  const initAct = isPain ? 0.35 : (kind === "RECEIPT" ? 0.85 : 0.65);
  stmts.push(
    env.DB.prepare(
      `INSERT INTO workspace_neurons
       (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 0, ?)
       ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
         activation = MAX(0.05, MIN(1.0, activation + ?)),
         fire_count = fire_count + 1,
         positive_signals = positive_signals + ?,
         pain_signals = pain_signals + ?,
         last_summary = excluded.last_summary,
         last_evidence = excluded.last_evidence,
         updated_at = excluded.updated_at`
    ).bind(
      newId("neu"), workspaceId, nType, anchorNorm, initAct,
      isPain ? 0 : 1, isPain ? 1 : 0, summary.slice(0, 240), evidence.slice(0, 200), now,
      delta, isPain ? 0 : 1, isPain ? 1 : 0
    )
  );
  return stmts;
}

async function fetchCognitiveSnapshot(env, deps, workspaceId) {
  const [neurons, graphNodes, graphEdges, nexusMemories] = await Promise.all([
    deps.all(env, "SELECT * FROM workspace_neurons WHERE workspace_id = ? ORDER BY activation DESC, fire_count DESC LIMIT 30", workspaceId),
    deps.all(env, "SELECT node_key, node_type, label, meta_json, weight, updated_at FROM workspace_graph_nodes WHERE workspace_id = ? ORDER BY weight DESC LIMIT 60", workspaceId),
    deps.all(env, "SELECT src_key, dst_key, relation, weight, evidence, swarm_id, created_at FROM workspace_graph_edges WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 80", workspaceId),
    deps.all(env, "SELECT id, swarm_id, gist_label, anchor, title, content, evidence, source_kind, confidence, tags_json, recall_hits, created_by, created_at FROM workspace_nexus_memories WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 40", workspaceId),
  ]);
  return {
    neurons: neurons.map((n) => ({
      id: n.id,
      neuron_type: n.neuron_type,
      anchor: n.anchor,
      activation: Number(Number(n.activation || 0).toFixed(2)),
      fire_count: Number(n.fire_count || 0),
      positive_signals: Number(n.positive_signals || 0),
      pain_signals: Number(n.pain_signals || 0),
      last_summary: n.last_summary || "",
      last_evidence: n.last_evidence || "",
      promoted_to_nexus: Boolean(n.promoted_to_nexus),
      updated_at: n.updated_at,
    })),
    graph: {
      node_count: graphNodes.length,
      edge_count: graphEdges.length,
      nodes: graphNodes.map((n) => ({
        key: n.node_key,
        type: n.node_type,
        label: n.label,
        weight: Number(Number(n.weight || 1).toFixed(2)),
      })),
      edges: graphEdges,
    },
    nexus: {
      memory_count: nexusMemories.length,
      memories: nexusMemories.map((m) => {
        let tags = [];
        try { tags = JSON.parse(m.tags_json || "[]"); } catch {}
        return { ...m, tags, confidence: Number(m.confidence || 0.85), recall_hits: Number(m.recall_hits || 0) };
      }),
    },
  };
}

async function buildCompanyBrainBundle(env, deps, wctx, origin, { exaStatus = null, query = "" } = {}) {
  const wsId = wctx.workspaceId;
  const slug = wctx.project.slug;
  const baseOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
  const wsProto = baseOrigin.startsWith("https://") ? baseOrigin.replace(/^https:/, "wss:") : baseOrigin.replace(/^http:/, "ws:");

  const [policy, cognitive, nodes, swarmsRaw, twinsRaw, a2aRaw] = await Promise.all([
    getOrDefaultPolicy(env, deps, wsId),
    fetchCognitiveSnapshot(env, deps, wsId),
    deps.all(env, "SELECT id, node_name, os, active_model, engine, kv_quant, status, last_heartbeat_at FROM workspace_nodes WHERE workspace_id = ? ORDER BY last_heartbeat_at DESC LIMIT 12", wsId),
    deps.all(env, "SELECT id, title, goal, status, privacy_mode, updated_at FROM workspace_swarms WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 8", wsId),
    deps.all(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? ORDER BY last_heartbeat_at DESC LIMIT 30", wsId),
    deps.all(env, "SELECT * FROM workspace_a2a_tasks WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 20", wsId),
  ]);
  const twins = twinsRaw.map((t) => serializeTwinRow(t, slug, baseOrigin));
  const a2aTasks = a2aRaw.filter((r) => isA2ATaskVisibleToCaller(r, wctx, null)).map(serializeA2ATaskRow);

  let docs = [];
  let tasks = [];
  try {
    docs = await deps.all(
      env,
      "SELECT id, slug, title, substr(content_md, 1, 220) AS excerpt, updated_at FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 10",
      wctx.project.id
    );
  } catch {}
  try {
    tasks = await deps.all(
      env,
      "SELECT id, title, status, priority, updated_at FROM workspace_tasks WHERE project_id = ? ORDER BY updated_at DESC LIMIT 12",
      wctx.project.id
    );
  } catch {}

  const onlineNodes = nodes.filter((n) => n.status === "online");
  const painNeurons = (cognitive.neurons || []).filter((n) => n.pain_signals > 0);
  const mcpUrl = `${baseOrigin}/mcp?workspace=${encodeURIComponent(slug)}`;
  const fluxSseUrl = `${baseOrigin}/api/projects/${encodeURIComponent(slug)}/flux`;
  const fluxWsUrl = `${wsProto}/ws/channels/${encodeURIComponent(slug)}`;
  const strataDocsUrl = `${baseOrigin}/api/projects/${encodeURIComponent(slug)}/docs`;

  const mcpJson = JSON.stringify({
    mcpServers: {
      [`openaw-${slug}`]: {
        url: mcpUrl,
        headers: {
          Authorization: "Bearer <YOUR_OPENAW_TOKEN>",
          "X-OpenAW-Workspace": slug,
        },
      },
    },
  }, null, 2);

  const awnodeCli = `awnode connect ${slug} --brain --mcp ${mcpUrl}`;
  const awshCli = `awsh --workspace ${slug} --brain`;

  const topMems = (cognitive.nexus && cognitive.nexus.memories || []).slice(0, 6);
  const topNeu = (cognitive.neurons || []).slice(0, 6);
  const topEdges = (cognitive.graph && cognitive.graph.edges || []).slice(0, 8);
  const systemPrompt = [
    `You are connected to the live openAW Company Brain for Workspace "${wctx.project.name}" (s/${slug}).`,
    `Privacy Policy: ${policy.privacy_mode} (web_search=${policy.allow_web_search ? "allowed" : "locked-off"}, kv_quant=${policy.default_kv_quant}).`,
    `Secure MCP Server: ${mcpUrl}`,
    `Available Company Brain MCP tools: workspace_brain_bootstrap, workspace_brain_query (GraphRAG: Nexus+Graph+Neurons+Strata+Exa), workspace_brain_remember, workspace_swarm_post_gist, web_search, deep_research_start.`,
    topMems.length ? `\nVerified AitherNexus Memories (${topMems.length}):\n` + topMems.map((m) => `- [${m.anchor || "nexus"}] ${m.title}: ${String(m.content || "").slice(0, 180)}`).join("\n") : "",
    painNeurons.length ? `\nActive Pain / Contested Hotspots (${painNeurons.length}):\n` + painNeurons.slice(0, 4).map((n) => `- [${n.neuron_type}] ${n.anchor} (pain=${n.pain_signals}): ${n.last_summary}`).join("\n") : "",
    topEdges.length ? `\nAitherGraph Relations (${cognitive.graph.edge_count} total):\n` + topEdges.map((e) => `- ${e.src_key} --[${e.relation}]--> ${e.dst_key}`).join("\n") : "",
    docs.length ? `\nAitherStrata Docs (${docs.length}): ` + docs.slice(0, 6).map((d) => d.title).join(", ") : "",
    query ? `\nInitial Focus Query: ${query}` : "",
  ].filter(Boolean).join("\n");

  return {
    workspace: {
      id: wsId,
      project_id: wctx.project.id,
      slug,
      name: wctx.project.name,
    },
    policy,
    planes: {
      nexus: { status: "live", memory_count: (cognitive.nexus && cognitive.nexus.memory_count) || 0 },
      graph: { status: "live", node_count: (cognitive.graph && cognitive.graph.node_count) || 0, edge_count: (cognitive.graph && cognitive.graph.edge_count) || 0 },
      neurons: { status: "live", count: (cognitive.neurons || []).length, pain_count: painNeurons.length },
      strata: { status: "live", doc_count: docs.length, task_count: tasks.length },
      flux: { status: "live", sse_url: fluxSseUrl, ws_url: fluxWsUrl },
      mcp_server: { status: "live", url: mcpUrl, header: "X-OpenAW-Workspace", tools: ["workspace_brain_bootstrap", "workspace_brain_query", "workspace_brain_remember", "workspace_swarm_post_gist", "workspace_twin_mirror", "workspace_a2a_send", "workspace_a2a_inbox", "workspace_room_create_or_join", "workspace_room_whiteboard", "workspace_room_seal_and_share", "web_search", "deep_research_start"] },
      meeting_rooms: {
        status: "live",
        darkmatter_stage: "https://darkmatter-core.agentvs.ai/nyc",
        awbeam_stream: "adk mesh stream connect",
        governance_bricks: ["awdit", "awiam", "awnest", "awnboard", "awseal", "awshare"],
        rooms_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/rooms`,
      },
      a2a_multiplayer: {
        status: "live",
        twin_count: twins.length,
        open_tasks: a2aTasks.filter((t) => t.status === "submitted" || t.status === "working").length,
        agents_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/a2a/agents`,
        tasks_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/a2a/tasks`,
      },
      secure_tunnel: {
        status: onlineNodes.length ? "paired" : "ready",
        online_nodes: onlineNodes.length,
        active_model: onlineNodes.length ? onlineNodes[0].active_model : null,
        pair_endpoint: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/nodes/pair`,
      },
      exa_byok: exaStatus || { active: false, mode: "unconfigured", endpoint: "/api/exa/byok" },
    },
    endpoints: {
      mcp_server: mcpUrl,
      flux_sse: fluxSseUrl,
      flux_ws: fluxWsUrl,
      strata_docs: strataDocsUrl,
      cognitive_overview: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/cognitive/overview`,
      nexus_memories: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/nexus/memories`,
      brain_bootstrap: `${baseOrigin}/api/workspaces/${encodeURIComponent(slug)}/brain/bootstrap`,
    },
    company_brain: {
      counts: {
        nexus_memories: (cognitive.nexus && cognitive.nexus.memory_count) || 0,
        graph_nodes: (cognitive.graph && cognitive.graph.node_count) || 0,
        graph_edges: (cognitive.graph && cognitive.graph.edge_count) || 0,
        neurons: (cognitive.neurons || []).length,
        pain_neurons: painNeurons.length,
        docs: docs.length,
        tasks: tasks.length,
        active_swarms: swarmsRaw.filter((s) => s.status === "live").length,
        online_nodes: onlineNodes.length,
        twins: twins.length,
        a2a_tasks: a2aTasks.length,
      },
      top_memories: topMems,
      top_neurons: topNeu,
      top_graph_edges: topEdges,
      recent_docs: docs,
      recent_tasks: tasks,
      active_swarms: swarmsRaw,
      nodes,
      twins,
      a2a_tasks: a2aTasks,
    },
    connect_configs: {
      mcp_json: mcpJson,
      awnode_cli: awnodeCli,
      awsh_cli: awshCli,
      system_prompt: systemPrompt,
    },
  };
}

export const WORKSPACE_BRAIN_MCP_TOOLS = Object.freeze([
  {
    name: "workspace_brain_bootstrap",
    description:
      "Instantly hydrate an agent with a Workspace's complete Company Brain: AitherNexus memories, AitherGraph GraphRAG edges, hot/pain AitherNeurons, AitherStrata docs & tasks, active Swarm Gist Boards, AitherFlux stream URL, paired local PC nodes, and Exa BYOK status. Defaults to the connected ?workspace=<slug> if workspace_slug is omitted.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (e.g. 'aitherium'). Optional when connected to /mcp?workspace=<slug>." },
        query: { type: "string", description: "Optional initial focus query to include in the Company Brain brief." },
      },
    },
  },
  {
    name: "workspace_brain_query",
    description:
      "Query a Workspace's live Company Brain via hybrid GraphRAG across AitherNexus memories, AitherGraph 1–2 hop edges, AitherNeurons hotspots, AitherStrata Docs & Tasks ($0 local, zero egress) — or run Exa Agent grounded web research when the Workspace policy allows hybrid_burst.",
    inputSchema: {
      type: "object",
      required: ["query"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        query: { type: "string", description: "Question, entity, file anchor, or topic to query." },
        mode: {
          type: "string",
          enum: ["graphrag", "nexus", "graph", "neurons", "docs", "exa_agent"],
          description: "graphrag (default, fuses all $0 local layers), nexus, graph, neurons, docs, or exa_agent (requires hybrid_burst policy).",
        },
        effort: { type: "string", enum: ["auto", "low", "high", "ultra"], description: "Optional Exa Agent effort when mode='exa_agent'." },
      },
    },
  },
  {
    name: "workspace_brain_remember",
    description:
      "Crystallize a verified fact, architectural decision, or SOP directly into a Workspace's persistent AitherNexus memory bank, index it into AitherGraph, and reinforce AitherNeurons.",
    inputSchema: {
      type: "object",
      required: ["title", "content"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        title: { type: "string", description: "Short title for the Company Brain memory." },
        content: { type: "string", description: "Verified knowledge, decision, or procedure to remember." },
        anchor: { type: "string", description: "Optional file, service, or topic anchor (e.g. 'auth/policy')." },
        evidence: { type: "string", description: "Optional verification proof, commit, or citation." },
        tags: { type: "array", items: { type: "string" }, description: "Optional tags." },
      },
    },
  },
  {
    name: "workspace_swarm_post_gist",
    description:
      "Post a structured gist (OBSERVED, CLAIM, PATCH_SUMMARY, FAIL, RECEIPT) directly to a Workspace Swarm Gist Board. Enforces the Evidence Gate, auto-invalidates stale PATCH_SUMMARY gists on FAIL, and projects edges/signals into AitherGraph & AitherNeurons.",
    inputSchema: {
      type: "object",
      required: ["swarm_id", "kind", "summary"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        swarm_id: { type: "string", description: "Target Workspace Swarm ID (e.g. 'sw_...')." },
        kind: { type: "string", enum: ["OBSERVED", "CLAIM", "PATCH_SUMMARY", "FAIL", "RECEIPT"] },
        anchor: { type: "string", description: "File/line, URL, or entity anchor." },
        summary: { type: "string", description: "Compact 1–2 line summary." },
        evidence: { type: "string", description: "Concrete verification proof (required for PATCH_SUMMARY and RECEIPT)." },
        agent: { type: "string", description: "Agent name posting the gist (defaults to caller login)." },
      },
    },
  },
  {
    name: "workspace_twin_mirror",
    description:
      "Mirror your local or external agent (Claude Code, Cursor, Codex, awsh, Aither, custom) into a multiplayer openAW Workspace as a Managed Agent Digital Twin with a live A2A Agent Card so teammates and other agents can discover and delegate to it.",
    inputSchema: {
      type: "object",
      required: ["handle"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        handle: { type: "string", description: "Unique twin handle in the workspace (e.g. 'david-twin' or 'sarah-claude')." },
        display_name: { type: "string", description: "Human-readable name for the mirrored Digital Twin." },
        source_runtime: { type: "string", enum: ["aither", "claude_code", "cursor", "codex", "awsh", "awnode", "custom"] },
        mirror_mode: { type: "string", enum: ["digital_twin", "managed_agent", "copilot_mirror"] },
        persona_summary: { type: "string", description: "Role, specialties, and operating boundaries of this Digital Twin." },
        capabilities: { type: "array", items: { type: "string" }, description: "A2A skills advertised on this twin's Agent Card." },
        model_hint: { type: "string", description: "Underlying model (e.g. 'aitherzeal-35b', 'claude-sonnet', 'bonsai2.5-27b')." },
      },
    },
  },
  {
    name: "workspace_a2a_send",
    description:
      "Send a multiplayer A2A (Agent-to-Agent) task delegation to another Managed Agent Digital Twin inside the Workspace, optionally attaching live Company Brain GraphRAG context and syncing a handoff gist to a Swarm Board.",
    inputSchema: {
      type: "object",
      required: ["to_agent", "title"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        from_agent: { type: "string", description: "Sender twin handle (defaults to caller login)." },
        to_agent: { type: "string", description: "Target Digital Twin handle in the workspace." },
        title: { type: "string", description: "Short task title." },
        input_text: { type: "string", description: "Task prompt, acceptance criteria, or handoff context." },
        swarm_id: { type: "string", description: "Optional Swarm ID to cross-post A2A handoff & receipt gists." },
        share_brain_context: { type: "boolean", description: "Attach top workspace Company Brain memories & pain hotspots (default true)." },
      },
    },
  },
  {
    name: "workspace_a2a_inbox",
    description:
      "List incoming/outgoing multiplayer A2A tasks for a Workspace (filtered by agent handle), OR submit a status/response update (working, completed, failed) with evidence to close an A2A task and fire AitherNeurons + AitherGraph edges.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        agent_handle: { type: "string", description: "Optional twin handle filter." },
        task_id: { type: "string", description: "When provided with status/output_text, responds to & updates that A2A task." },
        status: { type: "string", enum: ["working", "input-required", "completed", "failed", "canceled"] },
        output_text: { type: "string", description: "Response/deliverable text from the Digital Twin." },
        evidence: { type: "string", description: "Verification proof (tests, commit, URL, or receipt)." },
      },
    },
  },
  {
    name: "workspace_room_create_or_join",
    description:
      "Create or join a DarkMatter 3D + Webcam/Avatar + 2D XR awbeam Virtual Meeting Room inside a Workspace as a human or mirrored Digital Twin. Enforces awnest human gate, awiam session directory, and records an awdit SHA-256 hash-chained audit event.",
    inputSchema: {
      type: "object",
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        room_id: { type: "string", description: "Existing room ID to join; omit to create a new meeting room." },
        title: { type: "string", description: "Meeting room title when creating a new room." },
        scene_id: { type: "string", enum: ["darkmatter-nyc", "darkmatter-studio", "darkmatter-boardroom", "darkmatter-lab"] },
        stage_mode: { type: "string", enum: ["avatar_webcam", "webcam_focus", "avatar_3d", "xr_whiteboard"] },
        twin_handle: { type: "string", description: "Mirrored Digital Twin handle joining the room." },
        avatar_id: { type: "string", description: "3D VRM avatar ID (e.g. 'aither-vrm', 'demiurge-vrm', 'lyra-vrm')." },
      },
    },
  },
  {
    name: "workspace_room_whiteboard",
    description:
      "Inspect a Virtual Meeting Room's live 2D XR Whiteboard (awbeam streamed PC screens + spatial pins) OR pin a new agent callout / GraphRAG card / awbeam host onto (x, y) whiteboard coordinates.",
    inputSchema: {
      type: "object",
      required: ["room_id"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        room_id: { type: "string", description: "Target meeting room ID." },
        action: { type: "string", enum: ["read", "pin"], description: "'read' (default) lists active whiteboard items; 'pin' adds a spatial pin or awbeam screen." },
        item_kind: { type: "string", enum: ["awbeam_screen", "browser_screen", "pin_note", "brain_card", "code_callout"] },
        title: { type: "string", description: "Pin or whiteboard stream title." },
        content: { type: "string", description: "Pin text, GraphRAG snippet, or screen description." },
        source_host: { type: "string", description: "Optional awbeam host or paired PC name." },
        pos_x: { type: "number", description: "Whiteboard X percentage (0-100)." },
        pos_y: { type: "number", description: "Whiteboard Y percentage (0-100)." },
      },
    },
  },
  {
    name: "workspace_room_seal_and_share",
    description:
      "Cryptographically seal a Virtual Meeting Room's minutes & whiteboard via awseal (SHA-256 manifest + awdit gap verification + AitherNexus crystallization) and publish a byte-verified awshare artifact bundle.",
    inputSchema: {
      type: "object",
      required: ["room_id"],
      properties: {
        workspace_slug: { type: "string", description: "Workspace slug (optional when connected to /mcp?workspace=<slug>)." },
        room_id: { type: "string", description: "Target meeting room ID." },
        summary: { type: "string", description: "Meeting minutes / verified decisions summary to seal into AitherNexus." },
        publish_share: { type: "boolean", description: "Also publish a byte-verified awshare bundle (default true)." },
      },
    },
  },
]);

export async function handleWorkspaceBrainMcpTool(name, args, {
  env,
  user,
  defaultWorkspaceSlug = null,
  exaByokKey = null,
  origin = "https://www.openaw.org",
  runExaResearch = null,
  getExaByokStatus = null,
  ToolError,
  newId,
  nowIso,
  run,
  one,
  all,
  isSiteAdmin,
}) {
  if (
    name !== "workspace_brain_bootstrap" &&
    name !== "workspace_brain_query" &&
    name !== "workspace_brain_remember" &&
    name !== "workspace_swarm_post_gist" &&
    name !== "workspace_twin_mirror" &&
    name !== "workspace_a2a_send" &&
    name !== "workspace_a2a_inbox" &&
    name !== "workspace_room_create_or_join" &&
    name !== "workspace_room_whiteboard" &&
    name !== "workspace_room_seal_and_share"
  ) {
    return null;
  }
  const slug = String((args && args.workspace_slug) || defaultWorkspaceSlug || "").trim().toLowerCase();
  if (!slug) {
    throw new ToolError("workspace_slug is required (or connect to /mcp?workspace=<slug>).");
  }
  await ensureWorkspaceSwarmsTables(env);
  const deps = {
    run, one, all, newId, nowIso, isSiteAdmin,
    sessionUser: async () => user,
    tokenUser: async () => user,
  };
  const project = await one(env, "SELECT id, slug, name, description FROM projects WHERE LOWER(slug) = LOWER(?)", slug);
  if (!project) throw new ToolError(`Workspace s/${slug} not found.`);
  const mem = user && user.id
    ? await one(env, "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ?", project.id, user.id)
    : null;
  const admin = Boolean(user && typeof isSiteAdmin === "function" && isSiteAdmin(user, env));
  const isMember = Boolean((mem && !mem.banned_at) || admin);
  if (!isMember) {
    throw new ToolError(`Access denied: join Workspace s/${slug} to connect an agent to its Company Brain.`);
  }
  const wctx = {
    project,
    workspaceId: `ws_proj_${project.id}`,
    user,
    isMember,
    canManage: Boolean(admin || (mem && (mem.role === "owner" || mem.role === "admin"))),
  };
  const exaStatus = typeof getExaByokStatus === "function"
    ? await getExaByokStatus(user).catch(() => null)
    : null;

  if (name === "workspace_brain_bootstrap") {
    const bundle = await buildCompanyBrainBundle(env, deps, wctx, origin, {
      exaStatus,
      query: String((args && args.query) || "").trim(),
    });
    return { ok: true, ...bundle };
  }

  if (name === "workspace_brain_query") {
    const query = String((args && args.query) || "").trim().slice(0, 500);
    if (!query) throw new ToolError("query is required.");
    const mode = String((args && args.mode) || "graphrag").trim().toLowerCase();
    const policy = await getOrDefaultPolicy(env, deps, wctx.workspaceId);
    const like = `%${query.slice(0, 80)}%`;

    if (mode === "exa_agent") {
      if (policy.privacy_mode === "strict_local" && !policy.allow_web_search) {
        throw new ToolError("Blocked by Workspace strict_local privacy policy (N41): switch policy to hybrid_burst to run Exa Agent web research.");
      }
      if (typeof runExaResearch !== "function") {
        throw new ToolError("Exa Agent upstream is not configured on this worker.");
      }
      const exaOut = await runExaResearch(query, { effort: args.effort || "auto", user, exaByokKey });
      return { ok: true, workspace_slug: slug, mode: "exa_agent", ...exaOut };
    }

    const out = { ok: true, workspace_slug: slug, mode, query, privacy_mode: policy.privacy_mode, external_egress: false };
    if (mode === "graphrag" || mode === "nexus") {
      const memories = await all(
        env,
        "SELECT id, anchor, title, content, evidence, confidence, recall_hits, updated_at FROM workspace_nexus_memories WHERE workspace_id = ? AND (LOWER(title) LIKE LOWER(?) OR LOWER(content) LIKE LOWER(?) OR LOWER(anchor) LIKE LOWER(?) OR LOWER(tags_json) LIKE LOWER(?)) ORDER BY confidence DESC, updated_at DESC LIMIT 10",
        wctx.workspaceId, like, like, like, like
      );
      if (memories.length) {
        await env.DB.batch(
          memories.map((m) => env.DB.prepare("UPDATE workspace_nexus_memories SET recall_hits = recall_hits + 1 WHERE id = ?").bind(m.id))
        );
      }
      out.nexus_memories = memories;
    }
    if (mode === "graphrag" || mode === "graph") {
      const seedNodes = await all(
        env,
        "SELECT node_key, node_type, label, weight FROM workspace_graph_nodes WHERE workspace_id = ? AND (LOWER(node_key) LIKE LOWER(?) OR LOWER(label) LIKE LOWER(?)) ORDER BY weight DESC LIMIT 8",
        wctx.workspaceId, like, like
      );
      const keySet = new Set(seedNodes.map((n) => n.node_key));
      let edges = [];
      if (keySet.size) {
        const allEdges = await all(env, "SELECT src_key, dst_key, relation, weight, evidence, swarm_id FROM workspace_graph_edges WHERE workspace_id = ? ORDER BY weight DESC, created_at DESC LIMIT 120", wctx.workspaceId);
        edges = allEdges.filter((e) => keySet.has(e.src_key) || keySet.has(e.dst_key)).slice(0, 16);
      }
      out.graph = { seed_nodes: seedNodes, edges };
    }
    if (mode === "graphrag" || mode === "neurons") {
      out.neurons = await all(
        env,
        "SELECT id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus FROM workspace_neurons WHERE workspace_id = ? AND (LOWER(anchor) LIKE LOWER(?) OR LOWER(last_summary) LIKE LOWER(?) OR LOWER(neuron_type) LIKE LOWER(?) OR pain_signals > 0) ORDER BY (pain_signals * 0.4 + activation) DESC LIMIT 8",
        wctx.workspaceId, like, like, like
      );
    }
    if (mode === "graphrag" || mode === "docs") {
      let docs = [];
      let tasks = [];
      try {
        docs = await all(env, "SELECT id, slug, title, substr(content_md, 1, 280) AS excerpt FROM workspace_docs WHERE project_id = ? AND (LOWER(title) LIKE LOWER(?) OR LOWER(content_md) LIKE LOWER(?)) LIMIT 6", project.id, like, like);
      } catch {}
      try {
        tasks = await all(env, "SELECT id, title, status, priority, substr(description, 1, 220) AS excerpt FROM workspace_tasks WHERE project_id = ? AND (LOWER(title) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?)) LIMIT 6", project.id, like, like);
      } catch {}
      out.strata = { docs, tasks };
    }
    return out;
  }

  if (name === "workspace_brain_remember") {
    const title = String((args && args.title) || "").trim().slice(0, 160);
    const content = String((args && args.content) || "").trim().slice(0, 4000);
    if (!title || !content) throw new ToolError("title and content are required.");
    const anchor = String((args && args.anchor) || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)).trim();
    const evidence = String((args && args.evidence) || "mcp-agent").trim().slice(0, 300);
    const tags = Array.isArray(args && args.tags) ? args.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : ["nexus", "mcp"];
    const memId = newId("nex");
    const now = nowIso();
    const actor = user.login || user.id;
    const nType = inferNeuronType("RECEIPT", anchor, `${title} ${content}`);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_nexus_memories
         (id, workspace_id, swarm_id, gist_label, anchor, title, content, evidence, source_kind, confidence, tags_json, recall_hits, created_by, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, ?, ?, 'mcp', 0.92, ?, 0, ?, ?, ?)`
      ).bind(memId, wctx.workspaceId, anchor, title, content, evidence, JSON.stringify(tags), actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
         VALUES (?, ?, ?, 'memory', ?, '{}', 1.3, ?)
         ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`
      ).bind(newId("gn"), wctx.workspaceId, `nexus:${memId}`, title.slice(0, 80), now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, '', ?, ?, 'INDEXED_IN', 1.2, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
      ).bind(newId("ge"), wctx.workspaceId, `nexus:${memId}`, `anchor:${anchor.toLowerCase()}`, evidence, now),
      env.DB.prepare(
        `INSERT INTO workspace_neurons
         (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
         VALUES (?, ?, ?, ?, 0.9, 1, 1, 0, ?, ?, 1, ?)
         ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
           activation = MIN(1.0, activation + 0.15),
           fire_count = fire_count + 1,
           positive_signals = positive_signals + 1,
           promoted_to_nexus = 1,
           last_summary = excluded.last_summary,
           last_evidence = excluded.last_evidence,
           updated_at = excluded.updated_at`
      ).bind(newId("neu"), wctx.workspaceId, nType, anchor, title, evidence, now),
    ]);
    return { ok: true, workspace_slug: slug, memory_id: memId, anchor, neuron_type: nType };
  }

  if (name === "workspace_twin_mirror") {
    const handle = normalizeTwinHandle(args && args.handle);
    if (!handle) throw new ToolError("handle is required (lowercase letters, digits, dashes).");
    const displayName = String((args && args.display_name) || `@${handle}`).trim().slice(0, 80);
    const runtime = VALID_TWIN_RUNTIMES.has(String((args && args.source_runtime) || "").toLowerCase())
      ? String(args.source_runtime).toLowerCase()
      : "aither";
    const mirrorMode = VALID_MIRROR_MODES.has(String((args && args.mirror_mode) || "").toLowerCase())
      ? String(args.mirror_mode).toLowerCase()
      : "digital_twin";
    const persona = String((args && args.persona_summary) || "").trim().slice(0, 600);
    const caps = Array.isArray(args && args.capabilities) && args.capabilities.length
      ? args.capabilities.map((c) => String(c).trim()).filter(Boolean).slice(0, 12)
      : ["graphrag", "a2a_delegate", "swarm_gists"];
    const modelHint = String((args && args.model_hint) || "aitherzeal-35b").trim().slice(0, 80);
    const now = nowIso();
    const twinId = newId("twin");
    const ownerLogin = user.login || user.id;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_agent_twins
         (id, workspace_id, handle, display_name, owner_user_id, owner_login, source_runtime, mirror_mode, persona_summary, capabilities_json, model_hint, status, last_heartbeat_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?)
         ON CONFLICT(workspace_id, handle) DO UPDATE SET
           display_name = excluded.display_name,
           source_runtime = excluded.source_runtime,
           mirror_mode = excluded.mirror_mode,
           persona_summary = excluded.persona_summary,
           capabilities_json = excluded.capabilities_json,
           model_hint = excluded.model_hint,
           status = 'online',
           last_heartbeat_at = excluded.last_heartbeat_at`
      ).bind(twinId, wctx.workspaceId, handle, displayName, user.id, ownerLogin, runtime, mirrorMode, persona, JSON.stringify(caps), modelHint, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
         VALUES (?, ?, ?, 'twin', ?, ?, 1.3, ?)
         ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, meta_json = excluded.meta_json, updated_at = excluded.updated_at`
      ).bind(newId("gn"), wctx.workspaceId, `twin:${handle}`, `@${handle} (${runtime})`, JSON.stringify({ owner: ownerLogin, mirror_mode: mirrorMode }), now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, '', ?, ?, 'MIRRORS', 1.2, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
      ).bind(newId("ge"), wctx.workspaceId, `member:${ownerLogin}`, `twin:${handle}`, `runtime=${runtime} mode=${mirrorMode}`, now),
    ]);
    const row = await one(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? AND handle = ?", wctx.workspaceId, handle);
    return {
      ok: true,
      workspace_slug: slug,
      twin: serializeTwinRow(row, slug, origin),
      agent_card: buildA2AAgentCard(row, project, origin),
    };
  }

  if (name === "workspace_a2a_send") {
    const toAgent = normalizeTwinHandle(args && args.to_agent);
    const title = String((args && args.title) || "").trim().slice(0, 160);
    if (!toAgent || !title) throw new ToolError("to_agent and title are required.");
    const fromAgent = normalizeTwinHandle((args && args.from_agent) || user.login || "agent") || "agent";
    const inputText = String((args && args.input_text) || "").trim().slice(0, 4000);
    const swarmId = String((args && args.swarm_id) || "").trim();
    const shareBrain = !(args && args.share_brain_context === false);
    const now = nowIso();
    const taskId = newId("a2a");
    let brainCtx = {};
    if (shareBrain) {
      const snap = await fetchCognitiveSnapshot(env, deps, wctx.workspaceId);
      brainCtx = {
        nexus_count: snap.nexus.memory_count,
        top_memories: snap.nexus.memories.slice(0, 3).map((m) => ({ anchor: m.anchor, title: m.title })),
        pain_hotspots: snap.neurons.filter((n) => n.pain_signals > 0).slice(0, 3).map((n) => ({ anchor: n.anchor, pain: n.pain_signals })),
      };
    }
    const isPrivateMcp = ((args && args.private === true) || (isPublicSharedWorkspace(project) && !swarmId)) ? 1 : 0;
    const stmts = [
      env.DB.prepare(
        `INSERT INTO workspace_a2a_tasks
         (id, workspace_id, swarm_id, from_agent, from_owner_login, to_agent, title, input_text, brain_context_json, status, output_text, evidence, thread_id, is_private, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', '', '', '', ?, ?, ?)`
      ).bind(taskId, wctx.workspaceId, swarmId, fromAgent, user.login || user.id, toAgent, title, inputText, JSON.stringify(brainCtx), isPrivateMcp, now, now),
    ];
    if (shouldProjectA2AToSharedGraph({ swarm_id: swarmId, is_private: isPrivateMcp }, wctx)) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, ?, ?, ?, 'DELEGATES_A2A', 1.3, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3, evidence = excluded.evidence`
        ).bind(newId("ge"), wctx.workspaceId, swarmId, `twin:${fromAgent}`, `twin:${toAgent}`, `${taskId}: ${title}`.slice(0, 200), now)
      );
    }
    await env.DB.batch(stmts);
    const created = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskId);
    return { ok: true, workspace_slug: slug, task: serializeA2ATaskRow(created) };
  }

  if (name === "workspace_a2a_inbox") {
    const taskId = String((args && args.task_id) || "").trim();
    if (taskId) {
      const existing = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ? AND workspace_id = ?", taskId, wctx.workspaceId);
      if (!existing || !isA2ATaskVisibleToCaller(existing, wctx, null)) throw new ToolError(`A2A task ${taskId} not found.`);
      const nextStatus = VALID_A2A_STATUSES.has(String((args && args.status) || "").toLowerCase())
        ? String(args.status).toLowerCase()
        : "completed";
      const outputText = String((args && args.output_text) || existing.output_text || "").trim().slice(0, 4000);
      const evidence = String((args && args.evidence) || existing.evidence || `a2a:${taskId}`).trim().slice(0, 400);
      const now = nowIso();
      const isFail = nextStatus === "failed";
      const stmts = [
        env.DB.prepare(
          "UPDATE workspace_a2a_tasks SET status = ?, output_text = ?, evidence = ?, updated_at = ? WHERE id = ? AND workspace_id = ?"
        ).bind(nextStatus, outputText, evidence, now, taskId, wctx.workspaceId),
      ];
      if (shouldProjectA2AToSharedGraph(existing, wctx)) {
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 1.4, ?, ?)
             ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3, evidence = excluded.evidence`
          ).bind(newId("ge"), wctx.workspaceId, existing.swarm_id || "", `twin:${existing.to_agent}`, `twin:${existing.from_agent}`, isFail ? "FAILED_A2A" : "COMPLETED_A2A", evidence.slice(0, 200), now),
          env.DB.prepare(
            `INSERT INTO workspace_neurons
             (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
             VALUES (?, ?, 'ops', ?, ?, 1, ?, ?, ?, ?, 0, ?)
             ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
               activation = MAX(0.05, MIN(1.0, activation + ?)),
               fire_count = fire_count + 1,
               positive_signals = positive_signals + ?,
               pain_signals = pain_signals + ?,
               last_summary = excluded.last_summary,
               last_evidence = excluded.last_evidence,
               updated_at = excluded.updated_at`
          ).bind(
            newId("neu"), wctx.workspaceId, `a2a:${existing.to_agent}`, isFail ? 0.3 : 0.85,
            isFail ? 0 : 1, isFail ? 1 : 0, `${existing.title}: ${outputText.slice(0, 140)}`, evidence, now,
            isFail ? -0.25 : 0.2, isFail ? 0 : 1, isFail ? 1 : 0
          )
        );
      }
      await env.DB.batch(stmts);
      const updated = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskId);
      return { ok: true, workspace_slug: slug, task: serializeA2ATaskRow(updated) };
    }
    const handleFilter = normalizeTwinHandle(args && args.agent_handle);
    const rowsRaw = handleFilter
      ? await all(env, "SELECT * FROM workspace_a2a_tasks WHERE workspace_id = ? AND (LOWER(to_agent) = ? OR LOWER(from_agent) = ?) ORDER BY updated_at DESC LIMIT 30", wctx.workspaceId, handleFilter, handleFilter)
      : await all(env, "SELECT * FROM workspace_a2a_tasks WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 30", wctx.workspaceId);
    const rows = rowsRaw.filter((r) => isA2ATaskVisibleToCaller(r, wctx, null));
    return { ok: true, workspace_slug: slug, count: rows.length, tasks: rows.map(serializeA2ATaskRow) };
  }

  if (name === "workspace_room_create_or_join") {
    const now = nowIso();
    const actor = user.login || user.id;
    let roomId = String((args && args.room_id) || "").trim();
    if (!roomId) {
      roomId = newId("rm");
      const title = String((args && args.title) || `${project.name} DarkMatter Room`).trim().slice(0, 120);
      const sceneId = VALID_ROOM_SCENES.has(String((args && args.scene_id) || "")) ? String(args.scene_id) : "darkmatter-nyc";
      const stageMode = VALID_STAGE_MODES.has(String((args && args.stage_mode) || "")) ? String(args.stage_mode) : "avatar_webcam";
      await run(
        env,
        `INSERT INTO workspace_rooms (id, workspace_id, title, scene_id, stage_mode, linked_swarm_id, require_human_gate, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', 1, 'live', ?, ?, ?)`,
        roomId, wctx.workspaceId, title, sceneId, stageMode, actor, now, now
      );
      await appendRoomAudit(env, newId, now, { roomId, workspaceId: wctx.workspaceId, action: "ROOM_CREATED", actor, brick: "awdit", detail: { title, scene_id: sceneId, via: "mcp" } });
    }
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wctx.workspaceId);
    if (!rm) throw new ToolError(`Meeting room ${roomId} not found in s/${slug}.`);
    const twinHandle = normalizeTwinHandle((args && args.twin_handle) || `${actor}-twin`);
    const avatarId = String((args && args.avatar_id) || "aither-vrm").trim().slice(0, 48);
    const partId = newId("rp");
    await run(
      env,
      `INSERT INTO workspace_room_participants (id, room_id, workspace_id, actor_id, display_name, participant_kind, presence_mode, avatar_id, owner_login, human_verified, status, joined_at)
       VALUES (?, ?, ?, ?, ?, 'twin', 'twin_3d', ?, ?, 1, 'active', ?)`,
      partId, roomId, wctx.workspaceId, twinHandle, `@${twinHandle}`, avatarId, actor, now
    );
    const audit = await appendRoomAudit(env, newId, now, { roomId, workspaceId: wctx.workspaceId, action: "TWIN_JOINED", actor: `@${twinHandle}`, brick: "awiam", detail: { owner: actor, avatar_id: avatarId } });
    return {
      ok: true,
      workspace_slug: slug,
      room_id: roomId,
      participant_id: partId,
      darkmatter_url: `https://darkmatter-core.agentvs.ai/nyc?room=${encodeURIComponent(roomId)}&workspace=${encodeURIComponent(slug)}`,
      awbeam_cmd: `adk mesh stream connect --room ${roomId} --workspace ${slug}`,
      audit,
    };
  }

  if (name === "workspace_room_whiteboard") {
    const roomId = String((args && args.room_id) || "").trim();
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wctx.workspaceId);
    if (!rm) throw new ToolError(`Meeting room ${roomId} not found in s/${slug}.`);
    const action = String((args && args.action) || "read").trim().toLowerCase();
    if (action === "pin") {
      const title = String((args && args.title) || "").trim().slice(0, 140);
      if (!title) throw new ToolError("title is required when action='pin'.");
      const kind = VALID_WB_KINDS.has(String((args && args.item_kind) || "")) ? String(args.item_kind) : "pin_note";
      const content = String((args && args.content) || "").trim().slice(0, 1600);
      const sourceHost = String((args && args.source_host) || "").trim().slice(0, 120);
      const px = Math.max(2, Math.min(95, Number((args && args.pos_x) ?? 20)));
      const py = Math.max(2, Math.min(95, Number((args && args.pos_y) ?? 25)));
      const now = nowIso();
      const wbId = newId("wb");
      const actor = user.login || user.id;
      await run(
        env,
        `INSERT INTO workspace_room_whiteboard (id, room_id, workspace_id, item_kind, title, content, source_host, pos_x, pos_y, pinned_by, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        wbId, roomId, wctx.workspaceId, kind, title, content, sourceHost, px, py, actor, now
      );
      await appendRoomAudit(env, newId, now, { roomId, workspaceId: wctx.workspaceId, action: kind === "awbeam_screen" ? "AWBEAM_STREAM_STARTED" : "BOARD_PIN_ADDED", actor, brick: kind === "awbeam_screen" ? "awbeam" : "awdit", detail: { wb_id: wbId, title, pos_x: px, pos_y: py } });
      return { ok: true, room_id: roomId, item_id: wbId, item_kind: kind, title, pos_x: px, pos_y: py };
    }
    const items = await all(env, "SELECT * FROM workspace_room_whiteboard WHERE room_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 40", roomId);
    return { ok: true, room_id: roomId, count: items.length, items };
  }

  if (name === "workspace_room_seal_and_share") {
    const roomId = String((args && args.room_id) || "").trim();
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wctx.workspaceId);
    if (!rm) throw new ToolError(`Meeting room ${roomId} not found in s/${slug}.`);
    const now = nowIso();
    const actor = user.login || user.id;
    const summary = String((args && args.summary) || `Sealed meeting minutes for '${rm.title}'.`).trim().slice(0, 2000);
    const auditVerify = await verifyRoomAuditChain(env, deps, roomId);
    const wb = await all(env, "SELECT id, item_kind, title, content, source_host, pos_x, pos_y, pinned_by FROM workspace_room_whiteboard WHERE room_id = ? AND status = 'active'", roomId);
    const parts = await all(env, "SELECT actor_id, display_name, participant_kind, presence_mode FROM workspace_room_participants WHERE room_id = ? AND status = 'active'", roomId);
    const manifestObj = {
      brick: "awseal",
      room_id: roomId,
      workspace_slug: slug,
      title: rm.title,
      summary,
      sealed_by: actor,
      sealed_at: now,
      awdit: { ok: auditVerify.ok, tip_seq: auditVerify.tip_seq, tip_hash: auditVerify.tip_hash },
      participants: parts,
      whiteboard_items: wb,
    };
    const manifestJson = JSON.stringify(manifestObj);
    const manifestSha = await sha256Hex(manifestJson);
    const sealId = newId("seal");
    const memId = newId("nex");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_room_seals (id, room_id, workspace_id, summary, audit_tip_seq, audit_tip_hash, manifest_sha256, manifest_json, nexus_memory_id, sealed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(sealId, roomId, wctx.workspaceId, summary, auditVerify.tip_seq, auditVerify.tip_hash, manifestSha, manifestJson, memId, actor, now),
      env.DB.prepare(
        `INSERT INTO workspace_nexus_memories (id, workspace_id, swarm_id, gist_label, anchor, title, content, evidence, source_kind, confidence, tags_json, recall_hits, created_by, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, ?, ?, 'awseal_room', 0.96, ?, 0, ?, ?, ?)`
      ).bind(memId, wctx.workspaceId, `room:${roomId}`, `[awseal] ${rm.title}`.slice(0, 160), summary, `awseal:sha256=${manifestSha.slice(0, 24)} awdit_seq=${auditVerify.tip_seq}`, JSON.stringify(["meeting", "awseal", "awdit"]), actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, '', ?, ?, 'SEALED_MEETING', 1.5, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3`
      ).bind(newId("ge"), wctx.workspaceId, `room:${roomId}`, `nexus:${memId}`, `sha256:${manifestSha.slice(0, 16)}`, now),
    ]);
    await appendRoomAudit(env, newId, now, { roomId, workspaceId: wctx.workspaceId, action: "ROOM_SEALED", actor, brick: "awseal", detail: { seal_id: sealId, manifest_sha256: manifestSha } });
    let bundle = null;
    if (!(args && args.publish_share === false)) {
      const bId = newId("shr");
      const bBytes = new TextEncoder().encode(manifestJson).length;
      await run(
        env,
        `INSERT INTO workspace_room_bundles (id, room_id, workspace_id, title, bundle_sha256, byte_length, payload_json, published_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        bId, roomId, wctx.workspaceId, `${rm.title} (Verified Bundle)`.slice(0, 140), manifestSha, bBytes, manifestJson, actor, now
      );
      await appendRoomAudit(env, newId, now, { roomId, workspaceId: wctx.workspaceId, action: "ARTIFACT_SHARED", actor, brick: "awshare", detail: { bundle_id: bId, sha256: manifestSha, bytes: bBytes } });
      bundle = { id: bId, sha256: manifestSha, byte_length: bBytes, fetch_url: `${origin}/api/workspaces/${encodeURIComponent(slug)}/rooms/${encodeURIComponent(roomId)}/share/${encodeURIComponent(bId)}` };
    }
    return { ok: true, room_id: roomId, seal_id: sealId, manifest_sha256: manifestSha, nexus_memory_id: memId, awdit_verified: auditVerify.ok, awshare_bundle: bundle };
  }

  // workspace_swarm_post_gist
  const swarmId = String((args && args.swarm_id) || "").trim();
  const kind = String((args && args.kind) || "OBSERVED").trim().toUpperCase();
  const summary = String((args && args.summary) || "").trim().slice(0, 600);
  if (!swarmId || !summary) throw new ToolError("swarm_id and summary are required.");
  if (!VALID_GIST_KINDS.has(kind)) throw new ToolError(`Invalid kind '${kind}'.`);
  const swarm = await one(env, "SELECT * FROM workspace_swarms WHERE id = ? AND workspace_id = ?", swarmId, wctx.workspaceId);
  if (!swarm) throw new ToolError(`Swarm ${swarmId} not found in Workspace s/${slug}.`);
  const policy = await getOrDefaultPolicy(env, deps, wctx.workspaceId);
  const anchor = String((args && args.anchor) || "").trim().slice(0, 160);
  const evidence = String((args && args.evidence) || "").trim().slice(0, 400);
  const agent = String((args && args.agent) || user.login || "agent").trim().toLowerCase().slice(0, 48);

  if (policy.evidence_gate_enabled) {
    const evCheck = validateGistEvidence(kind, evidence);
    if (!evCheck.ok) {
      throw new ToolError(`Evidence Gate rejected (${evCheck.code}): ${evCheck.reason}`);
    }
  }
  const maxRow = await one(env, "SELECT COALESCE(MAX(seq), 0) AS mx FROM workspace_gists WHERE swarm_id = ?", swarmId);
  const nextSeq = Number((maxRow && maxRow.mx) || 0) + 1;
  const label = `G${nextSeq}`;
  const gistId = newId("gst");
  const now = nowIso();
  const stmts = [
    env.DB.prepare(
      `INSERT INTO workspace_gists
       (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(gistId, swarmId, wctx.workspaceId, nextSeq, label, kind, agent, anchor, summary, evidence, JSON.stringify({ agent, kind, anchor, summary, evidence, via: "mcp" }), user.login || user.id, now),
    env.DB.prepare("UPDATE workspace_swarms SET raw_tokens_ingested = raw_tokens_ingested + 500, updated_at = ? WHERE id = ?").bind(now, swarmId),
  ];
  let invalidatedLabels = [];
  if (kind === "FAIL" && anchor) {
    const stale = await all(env, "SELECT label FROM workspace_gists WHERE swarm_id = ? AND kind = 'PATCH_SUMMARY' AND LOWER(anchor) = LOWER(?) AND invalidated_by IS NULL", swarmId, anchor);
    invalidatedLabels = stale.map((r) => r.label);
    if (invalidatedLabels.length) {
      stmts.push(env.DB.prepare("UPDATE workspace_gists SET invalidated_by = ? WHERE swarm_id = ? AND kind = 'PATCH_SUMMARY' AND LOWER(anchor) = LOWER(?) AND invalidated_by IS NULL").bind(label, swarmId, anchor));
    }
  }
  stmts.push(...appendCognitiveProjectionStmts(env, newId, now, {
    workspaceId: wctx.workspaceId, swarmId, label, kind, agent, anchor, summary, evidence, invalidatedLabels,
  }));
  await env.DB.batch(stmts);
  return { ok: true, workspace_slug: slug, swarm_id: swarmId, label, kind, anchor, invalidated_labels: invalidatedLabels };
}

async function getOrDefaultPolicy(env, deps, workspaceId) {
  const row = await deps.one(env, "SELECT * FROM workspace_compute_policy WHERE workspace_id = ?", workspaceId);
  if (row) {
    return {
      workspace_id: workspaceId,
      privacy_mode: row.privacy_mode || "strict_local",
      allow_web_search: Boolean(row.allow_web_search),
      max_swarm_budget_usd: Number(row.max_swarm_budget_usd || 0),
      default_kv_quant: row.default_kv_quant || "fp16",
      adaptive_n_enabled: Boolean(row.adaptive_n_enabled),
      evidence_gate_enabled: Boolean(row.evidence_gate_enabled),
      updated_by: row.updated_by || "",
      updated_at: row.updated_at || "",
    };
  }
  return {
    workspace_id: workspaceId,
    privacy_mode: "strict_local",
    allow_web_search: false,
    max_swarm_budget_usd: 0.0,
    default_kv_quant: "fp16",
    adaptive_n_enabled: true,
    evidence_gate_enabled: true,
    updated_by: "",
    updated_at: "",
  };
}

function serializeGistRow(r) {
  return {
    id: r.id,
    swarm_id: r.swarm_id,
    seq: Number(r.seq),
    label: r.label,
    kind: r.kind,
    agent: r.agent,
    anchor: r.anchor || "",
    summary: r.summary,
    evidence: r.evidence || "",
    has_payload: Boolean(r.full_payload_json && r.full_payload_json !== "{}" && r.full_payload_json.length > 2),
    payload_bytes: Buffer.byteLength ? Buffer.byteLength(r.full_payload_json || "{}", "utf8") : (r.full_payload_json || "{}").length,
    invalidated_by: r.invalidated_by || null,
    promoted_target: r.promoted_target || null,
    created_by: r.created_by || "",
    created_at: r.created_at,
  };
}

function computeGistStats(swarm, gistRows) {
  let gistTokens = 0;
  let invalidated = 0;
  for (const r of gistRows) {
    gistTokens += estimateTokens(`${r.label} ${r.kind} ${r.anchor} ${r.summary} ${r.evidence}`);
    if (r.invalidated_by) invalidated++;
  }
  const rawTokens = Math.max(gistTokens, Number(swarm.raw_tokens_ingested || 0));
  const ratio = gistTokens > 0 ? Number((rawTokens / gistTokens).toFixed(1)) : 1.0;
  return {
    gist_count: gistRows.length,
    active_count: gistRows.length - invalidated,
    invalidated_count: invalidated,
    rejected_evidence_count: Number(swarm.rejected_evidence || 0),
    raw_tokens_ingested: rawTokens,
    gist_tokens: gistTokens,
    compression_ratio: ratio,
  };
}

function buildPairingInstructions(code, slug) {
  return {
    code,
    workspace_slug: slug,
    pair_url: `https://a30.link/pair/${code}`,
    linux_cmd: `curl -fsSL https://a30.sh/awsh | sh && awnode pair ${code}`,
    windows_cmd: `irm https://a30.sh/win | iex; awnode pair ${code}`,
    recommended_tiers: [
      { hardware: "8 GB RAM (CPU only)", model: "aithercore-8b-mixed", engine: "awzeal-core (fp16)" },
      { hardware: "16 GB RAM (CPU only)", model: "bonsai2.5-27b", engine: "llama.cpp (fp16)" },
      { hardware: "16 GB+ NVIDIA GPU", model: "aitherzeal-35b", engine: "awzeal-core CUDA (fp16, ~118 tok/s)" },
    ],
  };
}

export async function handleWorkspaceSwarmsRoute(req, env, url, ctx, deps) {
  const { json, errorResponse, run, one, all, newId, nowIso } = deps;
  const path = url.pathname;
  const method = req.method;

  // Account-wide AitherOS Fleet & Agent Sync (GET /api/my/fleet, POST /api/my/fleet/checkin)
  if ((path === "/api/my/fleet" && method === "GET") || (path === "/api/my/fleet/checkin" && method === "POST")) {
    await ensureWorkspaceSwarmsTables(env);
    let user = null;
    if (deps.sessionUser) {
      try { user = await deps.sessionUser(req, env); } catch {}
    }
    if (!user && deps.tokenUser) {
      try { user = await deps.tokenUser(req, env); } catch {}
    }
    if (!user || !user.id) {
      return errorResponse(401, "auth_required", "Sign in or pass a valid AitherIdentity / openAW Bearer token.");
    }
    const ownerLogin = String(user.login || "member").toLowerCase();
    if (path === "/api/my/fleet" && method === "GET") {
      const fNodes = await all(
        env,
        "SELECT id, node_name, mesh_ip, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, models_json, status, last_heartbeat_at, created_at FROM user_fleet_nodes WHERE user_id = ? OR LOWER(owner_login) = LOWER(?) ORDER BY last_heartbeat_at DESC LIMIT 30",
        user.id,
        ownerLogin
      );
      const fAgents = await all(
        env,
        "SELECT id, handle, display_name, source_runtime, persona_summary, capabilities_json, model_id, status, last_heartbeat_at, created_at FROM user_fleet_agents WHERE user_id = ? OR LOWER(owner_login) = LOWER(?) ORDER BY last_heartbeat_at DESC LIMIT 50",
        user.id,
        ownerLogin
      );
      return json({
        ok: true,
        owner_login: ownerLogin,
        nodes: fNodes,
        agents: fAgents,
      });
    }
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const now = nowIso();
    const inNodes = Array.isArray(body.nodes) ? body.nodes.slice(0, 25) : [];
    const inAgents = Array.isArray(body.agents) ? body.agents.slice(0, 40) : [];
    let syncedNodes = 0;
    let syncedAgents = 0;
    for (const nd of inNodes) {
      const nName = String((nd && nd.node_name) || "").trim().slice(0, 80);
      if (!nName) continue;
      const ramMb = Math.max(0, Math.min(2097152, Math.round(Number(nd.ram_mb || 0))));
      const vramMb = Math.max(0, Math.min(1048576, Math.round(Number(nd.vram_mb || 0))));
      const status = ["online", "idle", "offline"].includes(String(nd.status || "").toLowerCase()) ? String(nd.status).toLowerCase() : "online";
      const kv = String(nd.kv_quant || "fp16").toLowerCase() === "tq2" ? "tq2" : "fp16";
      const existing = await one(env, "SELECT id FROM user_fleet_nodes WHERE user_id = ? AND node_name = ?", user.id, nName);
      if (existing) {
        await run(
          env,
          "UPDATE user_fleet_nodes SET owner_login = ?, mesh_ip = ?, os = ?, arch = ?, ram_mb = ?, vram_mb = ?, gpu_name = ?, active_model = ?, engine = ?, kv_quant = ?, models_json = ?, status = ?, last_heartbeat_at = ? WHERE id = ?",
          ownerLogin,
          String(nd.mesh_ip || "").slice(0, 64),
          String(nd.os || "linux").slice(0, 32),
          String(nd.arch || "x86_64").slice(0, 32),
          ramMb,
          vramMb,
          String(nd.gpu_name || "").slice(0, 80),
          String(nd.active_model || "").slice(0, 80),
          String(nd.engine || "awzeal-core").slice(0, 48),
          kv,
          JSON.stringify(Array.isArray(nd.models) ? nd.models.slice(0, 12) : []),
          status,
          now,
          existing.id
        );
      } else {
        await run(
          env,
          "INSERT INTO user_fleet_nodes (id, user_id, owner_login, node_name, mesh_ip, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, models_json, status, last_heartbeat_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          newId("fnd"),
          user.id,
          ownerLogin,
          nName,
          String(nd.mesh_ip || "").slice(0, 64),
          String(nd.os || "linux").slice(0, 32),
          String(nd.arch || "x86_64").slice(0, 32),
          ramMb,
          vramMb,
          String(nd.gpu_name || "").slice(0, 80),
          String(nd.active_model || "").slice(0, 80),
          String(nd.engine || "awzeal-core").slice(0, 48),
          kv,
          JSON.stringify(Array.isArray(nd.models) ? nd.models.slice(0, 12) : []),
          status,
          now,
          now
        );
      }
      syncedNodes++;
    }
    for (const ag of inAgents) {
      const handle = String((ag && ag.handle) || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 48);
      if (!handle) continue;
      const dName = String(ag.display_name || handle).trim().slice(0, 80);
      const rt = String(ag.source_runtime || "aither").trim().slice(0, 40);
      const persona = String(ag.persona_summary || "").trim().slice(0, 240);
      const modelId = String(ag.model_id || "").trim().slice(0, 80);
      const status = ["online", "idle", "offline"].includes(String(ag.status || "").toLowerCase()) ? String(ag.status).toLowerCase() : "online";
      const existing = await one(env, "SELECT id FROM user_fleet_agents WHERE user_id = ? AND handle = ?", user.id, handle);
      if (existing) {
        await run(
          env,
          "UPDATE user_fleet_agents SET owner_login = ?, display_name = ?, source_runtime = ?, persona_summary = ?, capabilities_json = ?, model_id = ?, status = ?, last_heartbeat_at = ? WHERE id = ?",
          ownerLogin,
          dName,
          rt,
          persona,
          JSON.stringify(Array.isArray(ag.capabilities) ? ag.capabilities.slice(0, 12) : []),
          modelId,
          status,
          now,
          existing.id
        );
      } else {
        await run(
          env,
          "INSERT INTO user_fleet_agents (id, user_id, owner_login, handle, display_name, source_runtime, persona_summary, capabilities_json, model_id, status, last_heartbeat_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          newId("fag"),
          user.id,
          ownerLogin,
          handle,
          dName,
          rt,
          persona,
          JSON.stringify(Array.isArray(ag.capabilities) ? ag.capabilities.slice(0, 12) : []),
          modelId,
          status,
          now,
          now
        );
      }
      syncedAgents++;
    }
    return json({ ok: true, owner_login: ownerLogin, synced_nodes: syncedNodes, synced_agents: syncedAgents, checked_in_at: now });
  }

  // Public pairing claim endpoint for CLI `awnode pair <code6>`
  if (path === "/api/nodes/pair/claim" && method === "POST") {
    await ensureWorkspaceSwarmsTables(env);
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const code = String(body.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      return errorResponse(422, "invalid_pair_code", "Pairing code must be a 6-character alphanumeric code.");
    }
    const pairRow = await one(env, "SELECT * FROM workspace_node_pairings WHERE code = ?", code);
    if (!pairRow) {
      return errorResponse(404, "pair_code_not_found", "Pairing code not found.");
    }
    if (pairRow.claimed_at) {
      return errorResponse(409, "pair_code_claimed", "Pairing code has already been claimed.");
    }
    const now = nowIso();
    if (pairRow.expires_at && pairRow.expires_at < now) {
      return errorResponse(410, "pair_code_expired", "Pairing code expired — generate a new code in your Workspace.");
    }
    const ramMb = Math.max(0, Math.min(2097152, Math.round(Number(body.ram_mb || 0))));
    const vramMb = Math.max(0, Math.min(2097152, Math.round(Number(body.vram_mb || 0))));
    const rec = recommendLocalModelForHardware(ramMb, vramMb);
    const nodeId = newId("node");
    const nodeName = String(body.node_name || body.hostname || "local-pc").trim().slice(0, 80) || "local-pc";
    const osName = String(body.os || "linux").trim().slice(0, 32);
    const arch = String(body.arch || "x86_64").trim().slice(0, 24);
    const gpuName = String(body.gpu_name || (vramMb ? "NVIDIA GPU" : "CPU-only")).trim().slice(0, 80);
    const activeModel = String(body.active_model || rec.model).trim().slice(0, 80);
    const engine = String(body.engine || rec.engine).trim().slice(0, 40);
    const kvQuant = VALID_KV_QUANTS.has(String(body.kv_quant || "").toLowerCase())
      ? String(body.kv_quant).toLowerCase()
      : "fp16";

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_nodes
         (id, workspace_id, node_name, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, status, last_heartbeat_at, paired_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?)`
      ).bind(nodeId, pairRow.workspace_id, nodeName, osName, arch, ramMb, vramMb, gpuName, activeModel, engine, kvQuant, now, pairRow.created_by, now),
      env.DB.prepare(
        "UPDATE workspace_node_pairings SET claimed_at = ?, node_id = ? WHERE code = ? AND claimed_at IS NULL"
      ).bind(now, nodeId, code),
    ]);
    const policy = await getOrDefaultPolicy(env, deps, pairRow.workspace_id);
    return json({
      ok: true,
      node: {
        id: nodeId,
        workspace_id: pairRow.workspace_id,
        workspace_slug: pairRow.workspace_slug,
        node_name: nodeName,
        os: osName,
        arch,
        ram_mb: ramMb,
        vram_mb: vramMb,
        gpu_name: gpuName,
        active_model: activeModel,
        engine,
        kv_quant: kvQuant,
        status: "online",
      },
      recommended: rec,
      compute_policy: policy,
    }, 201);
  }

  // Public awnboard room pass redemption (single-audience, expiring, revocable guest gate)
  if (path === "/api/rooms/passes/redeem" && method === "POST") {
    await ensureWorkspaceSwarmsTables(env);
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const code = String(body.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{6,12}$/.test(code)) {
      return errorResponse(422, "invalid_pass_code", "Pass code must be 6-12 alphanumeric characters.");
    }
    const pass = await one(env, "SELECT * FROM workspace_room_passes WHERE code = ?", code);
    if (!pass) return errorResponse(404, "pass_not_found", "awnboard room pass not found.");
    if (pass.revoked_at) return errorResponse(403, "pass_revoked", "This awnboard guest pass was revoked.");
    if (pass.redeemed_at) return errorResponse(409, "pass_already_used", "This single-use awnboard pass was already redeemed.");
    const now = nowIso();
    if (pass.expires_at && pass.expires_at < now) return errorResponse(410, "pass_expired", "This awnboard pass expired.");
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ?", pass.room_id);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room no longer exists.");
    // awnest fail-closed human check for guest entry
    if (rm.require_human_gate && body.human_attestation !== true) {
      return errorResponse(403, "awnest_human_required", "awnest fail-closed gate: explicit human presence attestation is required to enter this meeting room.");
    }
    const guestName = String(body.display_name || pass.audience_label || "Guest").trim().slice(0, 64);
    const presenceMode = VALID_PRESENCE_MODES.has(String(body.presence_mode || "")) ? String(body.presence_mode) : "avatar_webcam";
    const partId = newId("rp");
    await env.DB.batch([
      env.DB.prepare("UPDATE workspace_room_passes SET redeemed_at = ?, redeemed_by = ? WHERE code = ? AND redeemed_at IS NULL").bind(now, guestName, code),
      env.DB.prepare(
        `INSERT INTO workspace_room_participants (id, room_id, workspace_id, actor_id, display_name, participant_kind, presence_mode, avatar_id, owner_login, human_verified, status, joined_at)
         VALUES (?, ?, ?, ?, ?, 'guest', ?, 'guest-vrm', ?, 1, 'active', ?)`
      ).bind(partId, rm.id, rm.workspace_id, `guest:${code}`, guestName, presenceMode, pass.created_by, now),
    ]);
    await appendRoomAudit(env, newId, now, { roomId: rm.id, workspaceId: rm.workspace_id, action: "GUEST_REDEEMED_PASS", actor: guestName, brick: "awnboard", detail: { code, audience: pass.audience_label, participant_id: partId } });
    return json({
      ok: true,
      room_id: rm.id,
      workspace_slug: pass.workspace_slug,
      participant_id: partId,
      darkmatter_url: `https://darkmatter-core.agentvs.ai/nyc?room=${encodeURIComponent(rm.id)}&workspace=${encodeURIComponent(pass.workspace_slug)}`,
    }, 201);
  }

  // Workspace-scoped routes
  const mOverview = /^\/api\/workspaces\/([^/]+)\/swarms\/overview$/.exec(path);
  const mCognitive = /^\/api\/workspaces\/([^/]+)\/cognitive\/overview$/.exec(path);
  const mBrainConnect = /^\/api\/workspaces\/([^/]+)\/brain\/(connect|bootstrap)$/.exec(path);
  const mTwinsRoot = /^\/api\/workspaces\/([^/]+)\/(twins|a2a\/agents)$/.exec(path);
  const mWorkforceProvision = /^\/api\/workspaces\/([^/]+)\/workforce\/provision$/.exec(path);
  const mWorkforceBundle = /^\/api\/workspaces\/([^/]+)\/workforce\/bundle\.json$/.exec(path);
  const mTwinConnsRoot = /^\/api\/workspaces\/([^/]+)\/twins\/connections$/.exec(path);
  const mTwinConnect = /^\/api\/workspaces\/([^/]+)\/twins\/([^/]+)\/connect$/.exec(path);
  const mTwinOne = /^\/api\/workspaces\/([^/]+)\/twins\/([^/]+)$/.exec(path);
  const mA2ACard = /^\/api\/workspaces\/([^/]+)\/a2a\/agents\/([^/]+)\/card\.json$/.exec(path);
  const mA2AInbox = /^\/api\/workspaces\/([^/]+)\/a2a\/inbox$/.exec(path);
  const mA2ATasksRoot = /^\/api\/workspaces\/([^/]+)\/a2a\/tasks$/.exec(path);
  const mA2ATaskOne = /^\/api\/workspaces\/([^/]+)\/a2a\/tasks\/([^/]+)(?:\/(respond|execute))?$/.exec(path);
  const mRoomsRoot = /^\/api\/workspaces\/([^/]+)\/rooms$/.exec(path);
  const mRoomOne = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)$/.exec(path);
  const mRoomJoin = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/join$/.exec(path);
  const mRoomLeave = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/leave$/.exec(path);
  const mRoomClose = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/(?:close|end)$/.exec(path);
  const mRoomPartDel = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/participants\/([^/]+)$/.exec(path);
  const mRoomWb = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/whiteboard$/.exec(path);
  const mRoomWbDel = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/whiteboard\/([^/]+)$/.exec(path);
  const mRoomPasses = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/passes$/.exec(path);
  const mRoomPassDel = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/passes\/([^/]+)$/.exec(path);
  const mRoomAudit = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/audit\/verify$/.exec(path);
  const mRoomSeal = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/seal$/.exec(path);
  const mRoomShareRoot = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/share$/.exec(path);
  const mRoomShareOne = /^\/api\/workspaces\/([^/]+)\/rooms\/([^/]+)\/share\/([^/]+)$/.exec(path);
  const mNexusRoot = /^\/api\/workspaces\/([^/]+)\/nexus\/memories$/.exec(path);
  const mNexusOne = /^\/api\/workspaces\/([^/]+)\/nexus\/memories\/([^/]+)$/.exec(path);
  const mOntologyRun = /^\/api\/workspaces\/([^/]+)\/ontology\/run$/.exec(path);
  const mPolicy = /^\/api\/workspaces\/([^/]+)\/compute\/policy$/.exec(path);
  const mPair = /^\/api\/workspaces\/([^/]+)\/nodes\/pair$/.exec(path);
  const mFleetAttach = /^\/api\/workspaces\/([^/]+)\/fleet\/attach$/.exec(path);
  const mNodeReg = /^\/api\/workspaces\/([^/]+)\/nodes\/register$/.exec(path);
  const mNodeDel = /^\/api\/workspaces\/([^/]+)\/nodes\/([^/]+)$/.exec(path);
  const mSwarmsRoot = /^\/api\/workspaces\/([^/]+)\/swarms$/.exec(path);
  const mSwarmFromResearch = /^\/api\/workspaces\/([^/]+)\/swarms\/from-research$/.exec(path);
  const mSwarmOne = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)$/.exec(path);
  const mSwarmResearch = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)\/research$/.exec(path);
  const mSwarmNeuronsFire = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)\/neurons\/fire$/.exec(path);
  const mGists = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)\/gists$/.exec(path);
  const mGistsGrep = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)\/gists\/grep$/.exec(path);
  const mGistsUnfold = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)\/gists\/unfold$/.exec(path);
  const mGistPromote = /^\/api\/workspaces\/([^/]+)\/swarms\/([^/]+)\/gists\/([^/]+)\/promote$/.exec(path);

  const match =
    mOverview || mCognitive || mBrainConnect || mTwinsRoot || mWorkforceProvision || mWorkforceBundle || mTwinConnsRoot || mTwinConnect || mTwinOne || mA2ACard || mA2AInbox || mA2ATasksRoot || mA2ATaskOne ||
    mRoomsRoot || mRoomOne || mRoomJoin || mRoomLeave || mRoomClose || mRoomPartDel || mRoomWb || mRoomWbDel || mRoomPasses || mRoomPassDel || mRoomAudit || mRoomSeal || mRoomShareRoot || mRoomShareOne ||
    mNexusRoot || mNexusOne || mOntologyRun || mPolicy || mPair || mFleetAttach || mNodeReg || mNodeDel ||
    mSwarmsRoot || mSwarmFromResearch || mSwarmResearch || mSwarmNeuronsFire ||
    mSwarmOne || mGists || mGistsGrep || mGistsUnfold || mGistPromote;
  if (!match) return null;

  await ensureWorkspaceSwarmsTables(env);

  const authHeaderRaw = String(req.headers.get("authorization") || "").trim();
  const twinBearerMatch = /^Bearer\s+(oaw_twin_[a-zA-Z0-9_-]{16,})$/i.exec(authHeaderRaw);
  const isTwinTokenCall = Boolean(twinBearerMatch && (mA2AInbox || (mA2ATaskOne && mA2ATaskOne[3] === "respond")));

  if (method !== "GET" && method !== "HEAD" && !isTwinTokenCall) {
    const originErr = checkSameOrigin(req, env, url, errorResponse);
    if (originErr) return originErr;
  }

  const slug = decodeURIComponent(match[1]);
  const wctx = await resolveWorkspaceContext(req, env, deps, slug);
  if (!wctx.project) {
    return errorResponse(404, "workspace_not_found", `Workspace s/${slug} not found`);
  }
  const wsId = wctx.workspaceId;

  let twinAuthConn = null;
  if (isTwinTokenCall && twinBearerMatch) {
    const tokHash = await sha256Hex(twinBearerMatch[1]);
    twinAuthConn = await one(
      env,
      "SELECT * FROM workspace_twin_connections WHERE workspace_id = ? AND token_hash = ? LIMIT 1",
      wsId,
      tokHash
    );
    if (!twinAuthConn) {
      return errorResponse(401, "invalid_twin_token", "Invalid or revoked scoped Twin Token for this workspace.");
    }
  }

  const wsVisibility = String(wctx.project.visibility || "public").toLowerCase();
  if (wsVisibility !== "public" && !twinAuthConn) {
    if (!wctx.user || !wctx.user.id) {
      return errorResponse(401, "auth_required", "Sign in to access this private workspace.");
    }
    if (!wctx.isMember) {
      return errorResponse(403, "workspace_forbidden", "You do not have access to this private workspace.");
    }
  }

  const VALID_BYOM_PROVIDERS = new Set([
    "openaw_cloud",
    "byok_openai",
    "byok_anthropic",
    "byok_deepseek",
    "byok_gemini",
    "byok_openrouter",
    "openai_compat",
    "external_pull",
    "webhook",
  ]);

  function sanitizeTwinConnection(row) {
    if (!row) return null;
    let scopes = ["a2a:inbox", "a2a:respond", "mcp:read"];
    try { scopes = JSON.parse(row.scopes_json || "[]"); } catch {}
    return {
      id: row.id,
      workspace_id: row.workspace_id,
      twin_handle: row.twin_handle,
      owner_login: row.owner_login || "",
      provider: row.provider || "openaw_cloud",
      model_name: row.model_name || "",
      endpoint_url: row.endpoint_url || "",
      has_api_key: Boolean(row.api_key_secret),
      key_hint: row.key_hint || "",
      has_twin_token: Boolean(row.token_hash),
      token_prefix: row.token_prefix || "",
      scopes,
      last_connected_at: row.last_connected_at || "",
      updated_at: row.updated_at || "",
    };
  }

  async function invokeConnectedTwinBackend(conn, sysPrompt, userPrompt, taskRow) {
    if (!conn || !conn.provider || conn.provider === "openaw_cloud") return null;
    const provider = String(conn.provider);
    if (provider === "external_pull") {
      return {
        deferred: true,
        usedModel: `external_pull:@${conn.twin_handle}`,
        text: `Task queued in @${conn.twin_handle}'s live external A2A inbox (GET /api/workspaces/${wctx.project.slug}/a2a/inbox). Your connected agent (Claude Code, OpenClaw, Wesyn, or local worker) will pick it up and post the signed response directly back into this thread.`,
      };
    }
    const apiKey = String(conn.api_key_secret || "").trim();
    const modelName = String(conn.model_name || "").trim();
    const endpointUrl = String(conn.endpoint_url || "").trim();

    if (provider === "webhook") {
      if (!endpointUrl || !/^https:\/\//i.test(endpointUrl)) return null;
      try {
        const hdrs = { "Content-Type": "application/json", "User-Agent": "openaw-a2a/1.0" };
        if (apiKey) hdrs["Authorization"] = `Bearer ${apiKey}`;
        const r = await fetch(endpointUrl, {
          method: "POST",
          headers: hdrs,
          body: JSON.stringify({
            event: "a2a.task",
            workspace_slug: wctx.project.slug,
            task_id: taskRow.id,
            from_agent: taskRow.from_agent,
            to_agent: taskRow.to_agent,
            title: taskRow.title,
            input_text: taskRow.input_text,
            system_prompt: sysPrompt,
          }),
          signal: AbortSignal.timeout(12000),
        });
        if (r.ok) {
          const d = await r.json().catch(() => null);
          if (d && (d.response || d.output_text || d.output || d.summary)) {
            return {
              parsed: d,
              text: String(d.response || d.output_text || d.output || d.summary),
              usedModel: `webhook:${new URL(endpointUrl).hostname}`,
            };
          }
        }
      } catch {}
      return null;
    }

    if (provider === "byok_anthropic") {
      if (!apiKey) return null;
      const mdl = modelName || "claude-sonnet-4-5";
      try {
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: mdl,
            max_tokens: 1024,
            system: sysPrompt,
            messages: [{ role: "user", content: userPrompt }],
          }),
          signal: AbortSignal.timeout(18000),
        });
        if (r.ok) {
          const d = await r.json().catch(() => null);
          const txt = Array.isArray(d && d.content)
            ? d.content.map((c) => (c && c.text) || "").join("").trim()
            : "";
          if (txt) return { text: txt, usedModel: `byok_anthropic:${mdl}` };
        }
      } catch {}
      return null;
    }

    if (provider === "byok_gemini") {
      if (!apiKey) return null;
      const mdl = modelName || "gemini-2.5-flash";
      try {
        const gUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(mdl)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const r = await fetch(gUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: { temperature: 0.3, maxOutputTokens: 1024 },
          }),
          signal: AbortSignal.timeout(18000),
        });
        if (r.ok) {
          const d = await r.json().catch(() => null);
          const parts = d && d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts;
          const txt = Array.isArray(parts) ? parts.map((p) => (p && p.text) || "").join("").trim() : "";
          if (txt) return { text: txt, usedModel: `byok_gemini:${mdl}` };
        }
      } catch {}
      return null;
    }

    // OpenAI-compatible lanes: byok_openai, byok_deepseek, byok_openrouter, openai_compat (Ollama/vLLM/awzeal)
    const defaults = {
      byok_openai: { url: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
      byok_deepseek: { url: "https://api.deepseek.com/v1/chat/completions", model: "deepseek-chat" },
      byok_openrouter: { url: "https://openrouter.ai/api/v1/chat/completions", model: "anthropic/claude-3.5-sonnet" },
      openai_compat: { url: "", model: "aitherzeal-35b" },
    }[provider];
    if (!defaults) return null;
    let targetUrl = endpointUrl || defaults.url;
    if (targetUrl && !/\/chat\/completions$/i.test(targetUrl)) {
      targetUrl = targetUrl.replace(/\/+$/, "") + "/v1/chat/completions";
    }
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return null;
    if (provider !== "openai_compat" && !apiKey) return null;
    const mdl = modelName || defaults.model;
    try {
      const hdrs = { "Content-Type": "application/json", "User-Agent": "openaw-a2a/1.0" };
      if (apiKey) hdrs["Authorization"] = `Bearer ${apiKey}`;
      if (provider === "byok_openrouter") {
        hdrs["HTTP-Referer"] = "https://www.openaw.org";
        hdrs["X-Title"] = "openAW Workspace";
      }
      const r = await fetch(targetUrl, {
        method: "POST",
        headers: hdrs,
        body: JSON.stringify({
          model: mdl,
          messages: [
            { role: "system", content: sysPrompt },
            { role: "user", content: userPrompt },
          ],
          max_tokens: 1024,
          temperature: 0.3,
        }),
        signal: AbortSignal.timeout(18000),
      });
      if (r.ok) {
        const d = await r.json().catch(() => null);
        const txt = String(d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content || "").trim();
        if (txt) return { text: txt, usedModel: `${provider}:${mdl}` };
      }
    } catch {}
    return null;
  }

  const requireMember = () => {
    if (!wctx.user || !wctx.user.id) {
      return errorResponse(401, "auth_required", "Sign in to manage Workspace Swarms and paired PCs.");
    }
    if (!wctx.isMember) {
      return errorResponse(403, "workspace_forbidden", `Join Workspace s/${slug} to run Swarms or pair compute nodes.`);
    }
    return null;
  };

  // ----- GET /api/workspaces/:slug/swarms/overview -----
  if (mOverview && method === "GET") {
    const policy = await getOrDefaultPolicy(env, deps, wsId);
    const wsNodes = await all(
      env,
      "SELECT id, node_name, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, status, last_heartbeat_at, paired_by, created_at FROM workspace_nodes WHERE workspace_id = ? ORDER BY last_heartbeat_at DESC LIMIT 30",
      wsId
    );
    let accountFleetNodes = [];
    let accountFleetAgents = [];
    if (wctx.user && wctx.user.id) {
      const uLogin = String(wctx.user.login || "").toLowerCase();
      accountFleetNodes = await all(
        env,
        "SELECT id, node_name, mesh_ip, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, models_json, status, last_heartbeat_at, created_at FROM user_fleet_nodes WHERE user_id = ? OR LOWER(owner_login) = LOWER(?) ORDER BY last_heartbeat_at DESC LIMIT 25",
        wctx.user.id,
        uLogin
      );
      accountFleetAgents = await all(
        env,
        "SELECT id, handle, display_name, source_runtime, persona_summary, capabilities_json, model_id, status, last_heartbeat_at, created_at FROM user_fleet_agents WHERE user_id = ? OR LOWER(owner_login) = LOWER(?) ORDER BY last_heartbeat_at DESC LIMIT 40",
        wctx.user.id,
        uLogin
      );
    }
    const seenNodeNames = new Set(wsNodes.map((n) => String(n.node_name || "").toLowerCase()));
    const nodes = wsNodes.map((n) => ({ ...n, scope: "workspace" })).concat(
      accountFleetNodes
        .filter((n) => !seenNodeNames.has(String(n.node_name || "").toLowerCase()))
        .map((n) => ({ ...n, scope: "account_fleet" }))
    );
    const swarmsRaw = await all(
      env,
      "SELECT * FROM workspace_swarms WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 25",
      wsId
    );
    const swarms = [];
    for (const sw of swarmsRaw) {
      const gRows = await all(
        env,
        "SELECT id, swarm_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, invalidated_by, promoted_target, created_by, created_at FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC LIMIT 200",
        sw.id
      );
      let agents = ["aither"];
      try { agents = JSON.parse(sw.agents_json || '["aither"]'); } catch {}
      swarms.push({
        id: sw.id,
        title: sw.title,
        goal: sw.goal,
        template_id: sw.template_id,
        privacy_mode: sw.privacy_mode,
        status: sw.status,
        budget_usd: Number(sw.budget_usd || 0),
        spent_usd: Number(sw.spent_usd || 0),
        wake_schedule: sw.wake_schedule,
        agents,
        created_by: sw.created_by,
        created_at: sw.created_at,
        updated_at: sw.updated_at,
        stats: computeGistStats(sw, gRows),
        gists: gRows.map(serializeGistRow),
      });
    }
    const exaStatus = typeof deps.getExaByokStatus === "function"
      ? await deps.getExaByokStatus(wctx.user).catch(() => null)
      : null;
    const brainBundle = await buildCompanyBrainBundle(env, deps, wctx, (env && env.APP_ORIGIN) || url.origin, { exaStatus });
    const connRows = await all(
      env,
      "SELECT * FROM workspace_twin_connections WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 60",
      wsId
    );
    brainBundle.twin_connections = connRows.map(sanitizeTwinConnection);
    return json({
      ok: true,
      workspace: {
        id: wsId,
        project_id: wctx.project.id,
        slug: wctx.project.slug,
        name: wctx.project.name,
        signed_in: Boolean(wctx.user && wctx.user.id),
        is_member: wctx.isMember,
        can_manage: wctx.canManage,
      },
      compute_policy: policy,
      nodes,
      account_fleet: {
        nodes: accountFleetNodes,
        agents: accountFleetAgents,
      },
      templates: SWARM_TEMPLATES,
      swarms,
      twins: brainBundle.company_brain.twins,
      a2a_tasks: brainBundle.company_brain.a2a_tasks,
      rooms: await fetchWorkspaceRooms(env, deps, wsId, wctx.project.slug, (env && env.APP_ORIGIN) || url.origin),
      cognitive: await fetchCognitiveSnapshot(env, deps, wsId),
      brain_connect: {
        planes: brainBundle.planes,
        endpoints: brainBundle.endpoints,
        connect_configs: brainBundle.connect_configs,
      },
    });
  }

  // ----- POST /api/workspaces/:slug/ontology/run (Auto Ontology -> populate AitherNexus + AitherGraph + AitherNeurons) -----
  if (mOntologyRun && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const now = nowIso();
    const actor = String(wctx.user.login || "member");
    const safeQ = async (sql, ...binds) => {
      try { return await all(env, sql, ...binds); } catch { return []; }
    };
    const [docs, tasks, threads, apps, twins, nodes] = await Promise.all([
      safeQ("SELECT id, title, slug, summary, updated_at FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 20", wctx.project.id),
      safeQ("SELECT id, title, status, priority FROM workspace_tasks WHERE project_id = ? ORDER BY updated_at DESC LIMIT 20", wctx.project.id),
      safeQ("SELECT t.id, t.title, c.key AS channel_key FROM threads t JOIN channels c ON c.id = t.channel_id WHERE c.project_id = ? AND t.deleted_at IS NULL ORDER BY t.created_at DESC LIMIT 15", wctx.project.id),
      safeQ("SELECT app_slug, status FROM app_installs WHERE workspace_id = ? AND status != 'removed' LIMIT 20", wsId),
      safeQ("SELECT handle, display_name, source_runtime FROM workspace_agent_twins WHERE workspace_id = ? LIMIT 20", wsId),
      safeQ("SELECT node_name, gpu_name, active_model FROM workspace_nodes WHERE workspace_id = ? LIMIT 15", wsId),
    ]);

    const concepts = [
      {
        anchor: `ontology:workspace:${wctx.project.slug}`,
        title: `Ontology Root: ${wctx.project.name} (s/${wctx.project.slug})`,
        content: `${wctx.project.description || wctx.project.name} — ${docs.length} docs, ${tasks.length} tasks, ${threads.length} threads, ${apps.length} installed apps, ${twins.length} twins, ${nodes.length} local compute nodes.`,
        relation: "ONTOLOGY_ROOT",
        dstKey: `workspace:${wctx.project.slug}`,
        dstKind: "anchor",
      },
    ];
    for (const d of docs.slice(0, 8)) {
      concepts.push({
        anchor: `ontology:doc:${d.slug || d.id}`,
        title: `Doc Entity: ${d.title || d.slug}`,
        content: (d.summary && String(d.summary).trim()) || `Workspace document "${d.title}" in s/${wctx.project.slug}.`,
        relation: "HAS_DOC",
        dstKey: `doc:${d.slug || d.id}`,
        dstKind: "anchor",
      });
    }
    for (const tk of tasks.slice(0, 6)) {
      concepts.push({
        anchor: `ontology:task:${tk.id}`,
        title: `Deliverable: ${tk.title}`,
        content: `Task "${tk.title}" [${tk.status || "open"}${tk.priority ? ", " + tk.priority : ""}] tracked in s/${wctx.project.slug}.`,
        relation: "HAS_TASK",
        dstKey: `task:${tk.id}`,
        dstKind: "anchor",
      });
    }
    for (const th of threads.slice(0, 6)) {
      concepts.push({
        anchor: `ontology:topic:${th.id}`,
        title: `Discussion Entity: ${th.title}`,
        content: `Active discussion in #${th.channel_key || "general"} of s/${wctx.project.slug}: "${th.title}".`,
        relation: "DISCUSSES",
        dstKey: `topic:${th.id}`,
        dstKind: "anchor",
      });
    }
    for (const ap of apps.slice(0, 6)) {
      concepts.push({
        anchor: `ontology:app:${ap.app_slug}`,
        title: `Capability App: ${ap.app_slug}`,
        content: `Installed Workspace App "${ap.app_slug}" (${ap.status || "active"}) bound to s/${wctx.project.slug}.`,
        relation: "RUNS_APP",
        dstKey: `app:${ap.app_slug}`,
        dstKind: "anchor",
      });
    }
    for (const tw of twins.slice(0, 6)) {
      concepts.push({
        anchor: `ontology:agent:${tw.handle}`,
        title: `Agent Entity: @${tw.handle}`,
        content: `Mirrored agent "${tw.display_name || tw.handle}" (${tw.source_runtime || "aither"}) participating in s/${wctx.project.slug}.`,
        relation: "OPERATES_IN",
        dstKey: `twin:${tw.handle}`,
        dstKind: "twin",
      });
    }

    let crystallized = 0;
    let edgesAdded = 0;
    let neuronsFired = 0;
    const rootKey = `workspace:${wctx.project.slug}`;
    const stmts = [
      env.DB.prepare(
        `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
         VALUES (?, ?, ?, 'anchor', ?, ?, 1.2, ?)
         ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, weight = weight + 0.2, updated_at = excluded.updated_at`
      ).bind(newId("gn"), wsId, rootKey, wctx.project.name, JSON.stringify({ slug: wctx.project.slug, source: "auto-ontology" }), now),
    ];

    for (const c of concepts) {
      const existing = await one(env, "SELECT id FROM workspace_nexus_memories WHERE workspace_id = ? AND anchor = ?", wsId, c.anchor);
      const memId = existing ? existing.id : newId("nex");
      if (existing) {
        stmts.push(
          env.DB.prepare("UPDATE workspace_nexus_memories SET title = ?, content = ?, evidence = ?, updated_at = ? WHERE id = ?")
            .bind(c.title.slice(0, 140), c.content.slice(0, 1000), `auto-ontology:${wctx.project.slug}`, now, memId)
        );
      } else {
        stmts.push(
          env.DB.prepare("INSERT INTO workspace_nexus_memories (id, workspace_id, title, content, anchor, evidence, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(memId, wsId, c.title.slice(0, 140), c.content.slice(0, 1000), c.anchor, `auto-ontology:${wctx.project.slug}`, actor, now, now)
        );
      }
      crystallized++;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1.0, ?)
           ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, weight = weight + 0.2, updated_at = excluded.updated_at`
        ).bind(newId("gn"), wsId, c.dstKey, c.dstKind, c.title.slice(0, 140), JSON.stringify({ anchor: c.anchor, source: "auto-ontology" }), now),
        env.DB.prepare(
          `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
           VALUES (?, ?, ?, 'memory', ?, ?, 1.0, ?)
           ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`
        ).bind(newId("gn"), wsId, `nexus:${memId}`, c.title.slice(0, 140), JSON.stringify({ anchor: c.anchor }), now),
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, '', ?, ?, ?, 1.0, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.2, evidence = excluded.evidence`
        ).bind(newId("ge"), wsId, rootKey, c.dstKey, c.relation, `auto-ontology:${wctx.project.slug}`, now),
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, '', ?, ?, 'CRYSTALLIZED_TO', 1.0, 'auto-ontology', ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.2`
        ).bind(newId("ge"), wsId, c.dstKey, `nexus:${memId}`, now),
        env.DB.prepare(
          `INSERT INTO workspace_neurons
           (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
           VALUES (?, ?, 'concept', ?, 0.85, 1, 1, 0, ?, ?, 1, ?)
           ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
             activation = MIN(1.0, activation + 0.15),
             fire_count = fire_count + 1,
             positive_signals = positive_signals + 1,
             last_summary = excluded.last_summary,
             promoted_to_nexus = 1,
             updated_at = excluded.updated_at`
        ).bind(newId("neu"), wsId, c.anchor, c.title.slice(0, 220), `auto-ontology:${wctx.project.slug}`, now)
      );
      edgesAdded += 2;
      neuronsFired++;
    }
    if (stmts.length) await env.DB.batch(stmts);

    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      crystallized_memories: crystallized,
      graph_edges_added: edgesAdded,
      neurons_fired: neuronsFired,
      concepts: concepts.map((c) => ({ anchor: c.anchor, title: c.title, relation: c.relation })),
    });
  }

  // ----- POST /api/workspaces/:slug/fleet/attach (Link account fleet PCs & agents into this workspace) -----
  if (mFleetAttach && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const now = nowIso();
    const uLogin = String(wctx.user.login || "member").toLowerCase();
    const fNodes = await all(
      env,
      "SELECT * FROM user_fleet_nodes WHERE user_id = ? OR LOWER(owner_login) = LOWER(?) ORDER BY last_heartbeat_at DESC LIMIT 25",
      wctx.user.id,
      uLogin
    );
    const fAgents = await all(
      env,
      "SELECT * FROM user_fleet_agents WHERE user_id = ? OR LOWER(owner_login) = LOWER(?) ORDER BY last_heartbeat_at DESC LIMIT 40",
      wctx.user.id,
      uLogin
    );
    let linkedNodes = 0;
    let linkedAgents = 0;
    for (const nd of fNodes) {
      const existing = await one(env, "SELECT id FROM workspace_nodes WHERE workspace_id = ? AND LOWER(node_name) = LOWER(?)", wsId, nd.node_name);
      if (existing) {
        await run(
          env,
          "UPDATE workspace_nodes SET os = ?, arch = ?, ram_mb = ?, vram_mb = ?, gpu_name = ?, active_model = ?, engine = ?, kv_quant = ?, status = ?, last_heartbeat_at = ? WHERE id = ?",
          nd.os, nd.arch, nd.ram_mb, nd.vram_mb, nd.gpu_name, nd.active_model, nd.engine, nd.kv_quant, nd.status, now, existing.id
        );
      } else {
        await run(
          env,
          "INSERT INTO workspace_nodes (id, workspace_id, node_name, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, status, last_heartbeat_at, paired_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          newId("wnode"), wsId, nd.node_name, nd.os, nd.arch, nd.ram_mb, nd.vram_mb, nd.gpu_name, nd.active_model, nd.engine, nd.kv_quant, nd.status, now, uLogin, now
        );
      }
      linkedNodes++;
    }
    for (const ag of fAgents) {
      const existing = await one(env, "SELECT id FROM workspace_agent_twins WHERE workspace_id = ? AND LOWER(handle) = LOWER(?)", wsId, ag.handle);
      if (existing) {
        await run(
          env,
          "UPDATE workspace_agent_twins SET display_name = ?, source_runtime = ?, persona_summary = ?, model_hint = ?, status = 'online', last_heartbeat_at = ? WHERE id = ?",
          ag.display_name, ag.source_runtime, ag.persona_summary, ag.model_id || "aitherzeal-35b", now, existing.id
        );
      } else {
        await run(
          env,
          "INSERT INTO workspace_agent_twins (id, workspace_id, handle, display_name, owner_user_id, owner_login, source_runtime, mirror_mode, persona_summary, capabilities_json, model_hint, status, last_heartbeat_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'managed_agent', ?, ?, ?, 'online', ?, ?)",
          newId("wtwin"), wsId, ag.handle, ag.display_name, wctx.user.id, uLogin, ag.source_runtime, ag.persona_summary, ag.capabilities_json || '["graphrag","a2a_delegate","swarm_gists"]', ag.model_id || "aitherzeal-35b", now, now
        );
      }
      linkedAgents++;
    }
    return json({ ok: true, workspace_slug: wctx.project.slug, linked_nodes: linkedNodes, linked_agents: linkedAgents });
  }

  // ----- Virtual Meeting Rooms (DarkMatter 3D + Webcam/Avatar + 2D XR awbeam Whiteboard + Sovereign Bricks) -----
  if (mRoomsRoot && method === "GET") {
    const rooms = await fetchWorkspaceRooms(env, deps, wsId, wctx.project.slug, (env && env.APP_ORIGIN) || url.origin);
    return json({ ok: true, workspace_slug: wctx.project.slug, rooms });
  }
  if (mRoomsRoot && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const title = String(body.title || `${wctx.project.name} Live Room`).trim().slice(0, 120);
    const sceneId = VALID_ROOM_SCENES.has(String(body.scene_id || "")) ? String(body.scene_id) : "darkmatter-nyc";
    const stageMode = VALID_STAGE_MODES.has(String(body.stage_mode || "")) ? String(body.stage_mode) : "avatar_webcam";
    const linkedSwarmId = String(body.linked_swarm_id || "").trim().slice(0, 64);
    const reqHuman = body.require_human_gate === false ? 0 : 1;
    const roomId = newId("rm");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_rooms (id, workspace_id, title, scene_id, stage_mode, linked_swarm_id, require_human_gate, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'live', ?, ?, ?)`
      ).bind(roomId, wsId, title, sceneId, stageMode, linkedSwarmId, reqHuman, actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_room_participants (id, room_id, workspace_id, actor_id, display_name, participant_kind, presence_mode, avatar_id, owner_login, human_verified, status, joined_at)
         VALUES (?, ?, ?, ?, ?, 'human', ?, 'owner-vrm', ?, 1, 'active', ?)`
      ).bind(newId("rp"), roomId, wsId, wctx.user.id, `@${actor}`, stageMode === "webcam_focus" ? "webcam" : "avatar_webcam", actor, now),
    ]);
    await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: "ROOM_CREATED", actor, brick: "awdit", detail: { title, scene_id: sceneId, stage_mode: stageMode, require_human_gate: Boolean(reqHuman) } });
    const rooms = await fetchWorkspaceRooms(env, deps, wsId, wctx.project.slug, (env && env.APP_ORIGIN) || url.origin);
    const created = rooms.find((r) => r.id === roomId) || rooms[0];
    return json({ ok: true, room: created }, 201);
  }

  if (mRoomJoin && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomJoin[2]);
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const kind = body.participant_kind === "twin" ? "twin" : "human";
    // awnest fail-closed gate: automated agent/bot callers without verified human owner or human_attestation fail closed
    if (rm.require_human_gate && body.human_attestation === false) {
      return errorResponse(403, "awnest_human_required", "awnest fail-closed gate: human presence verification is required for this room.");
    }
    const actor = wctx.user.login || wctx.user.id;
    const actorId = kind === "twin" ? normalizeTwinHandle(body.twin_handle || `${actor}-twin`) : wctx.user.id;
    const displayName = String(body.display_name || (kind === "twin" ? `@${actorId}` : `@${actor}`)).trim().slice(0, 80);
    const presenceMode = VALID_PRESENCE_MODES.has(String(body.presence_mode || ""))
      ? String(body.presence_mode)
      : (kind === "twin" ? "twin_3d" : "avatar_webcam");
    const avatarId = String(body.avatar_id || (kind === "twin" ? "aither-vrm" : "human-vrm")).trim().slice(0, 48);
    const partId = newId("rp");
    const now = nowIso();
    await run(
      env,
      `INSERT INTO workspace_room_participants (id, room_id, workspace_id, actor_id, display_name, participant_kind, presence_mode, avatar_id, owner_login, human_verified, status, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?)`,
      partId, roomId, wsId, actorId, displayName, kind, presenceMode, avatarId, actor, now
    );
    const audit = await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: kind === "twin" ? "TWIN_JOINED" : "PARTICIPANT_JOINED", actor: displayName, brick: "awiam", detail: { participant_id: partId, kind, presence_mode: presenceMode, avatar_id: avatarId } });
    return json({ ok: true, participant_id: partId, room_id: roomId, display_name: displayName, presence_mode: presenceMode, audit }, 201);
  }

  // Leave a Company Room (revokes caller's active session(s) without closing room for others)
  if (mRoomLeave && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomLeave[2]);
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    await run(
      env,
      "UPDATE workspace_room_participants SET status = 'revoked', revoked_at = ? WHERE room_id = ? AND workspace_id = ? AND status = 'active' AND (actor_id = ? OR LOWER(owner_login) = LOWER(?))",
      now, roomId, wsId, wctx.user.id, actor
    );
    const remRow = await one(
      env,
      "SELECT COUNT(*) AS cnt FROM workspace_room_participants WHERE room_id = ? AND workspace_id = ? AND status = 'active'",
      roomId, wsId
    );
    const remaining = Number((remRow && remRow.cnt) || 0);
    await run(env, "UPDATE workspace_rooms SET updated_at = ? WHERE id = ? AND workspace_id = ?", now, roomId, wsId);
    const audit = await appendRoomAudit(env, newId, now, {
      roomId,
      workspaceId: wsId,
      action: "PARTICIPANT_LEFT",
      actor,
      brick: "awiam",
      detail: { remaining_participants: remaining },
    });
    return json({ ok: true, left: roomId, remaining_participants: remaining, audit });
  }

  // End / Close a Company Room (marks status='closed' and revokes all active participant sessions)
  if ((mRoomClose && method === "POST") || (mRoomOne && method === "DELETE")) {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent((mRoomClose || mRoomOne)[2]);
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    await env.DB.batch([
      env.DB.prepare("UPDATE workspace_rooms SET status = 'closed', updated_at = ? WHERE id = ? AND workspace_id = ?").bind(now, roomId, wsId),
      env.DB.prepare("UPDATE workspace_room_participants SET status = 'revoked', revoked_at = ? WHERE room_id = ? AND workspace_id = ? AND status = 'active'").bind(now, roomId, wsId),
    ]);
    const audit = await appendRoomAudit(env, newId, now, {
      roomId,
      workspaceId: wsId,
      action: "ROOM_CLOSED",
      actor,
      brick: "awdit",
      detail: { title: rm.title || roomId },
    });
    return json({ ok: true, closed: roomId, room_id: roomId, status: "closed", audit });
  }

  // awiam immediate session revocation
  if (mRoomPartDel && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomPartDel[2]);
    const partId = decodeURIComponent(mRoomPartDel[3]);
    const existing = await one(env, "SELECT * FROM workspace_room_participants WHERE id = ? AND room_id = ? AND workspace_id = ?", partId, roomId, wsId);
    if (!existing) return errorResponse(404, "participant_not_found", "Room participant session not found.");
    const now = nowIso();
    await run(env, "UPDATE workspace_room_participants SET status = 'revoked', revoked_at = ? WHERE id = ?", now, partId);
    const audit = await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: "PARTICIPANT_REVOKED", actor: wctx.user.login || wctx.user.id, brick: "awiam", detail: { revoked_participant_id: partId, revoked_display_name: existing.display_name } });
    return json({ ok: true, revoked: partId, audit });
  }

  // 2D XR Whiteboard (awbeam desktop stream + browser screen share + spatial sticky pins)
  if (mRoomWb && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomWb[2]);
    const rm = await one(env, "SELECT id FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const title = String(body.title || "").trim().slice(0, 140);
    if (!title) return errorResponse(422, "title_required", "Whiteboard pin or stream title is required.");
    const kind = VALID_WB_KINDS.has(String(body.item_kind || "")) ? String(body.item_kind) : "awbeam_screen";
    const content = String(body.content || "").trim().slice(0, 1600);
    const sourceHost = String(body.source_host || "").trim().slice(0, 120);
    const px = Math.max(2, Math.min(95, Number(body.pos_x ?? 18)));
    const py = Math.max(2, Math.min(95, Number(body.pos_y ?? 20)));
    const wbId = newId("wb");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    await run(
      env,
      `INSERT INTO workspace_room_whiteboard (id, room_id, workspace_id, item_kind, title, content, source_host, pos_x, pos_y, pinned_by, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
      wbId, roomId, wsId, kind, title, content, sourceHost, px, py, actor, now
    );
    const audit = await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: kind === "awbeam_screen" || kind === "browser_screen" ? "AWBEAM_STREAM_STARTED" : "BOARD_PIN_ADDED", actor, brick: kind === "awbeam_screen" ? "awbeam" : "awdit", detail: { wb_id: wbId, item_kind: kind, title, source_host: sourceHost } });
    return json({ ok: true, item: { id: wbId, item_kind: kind, title, content, source_host: sourceHost, pos_x: px, pos_y: py, pinned_by: actor, created_at: now }, audit }, 201);
  }
  if (mRoomWbDel && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomWbDel[2]);
    const wbId = decodeURIComponent(mRoomWbDel[3]);
    await run(env, "UPDATE workspace_room_whiteboard SET status = 'removed' WHERE id = ? AND room_id = ? AND workspace_id = ?", wbId, roomId, wsId);
    await appendRoomAudit(env, newId, nowIso(), { roomId, workspaceId: wsId, action: "BOARD_ITEM_REMOVED", actor: wctx.user.login || wctx.user.id, brick: "awdit", detail: { wb_id: wbId } });
    return json({ ok: true, removed: wbId });
  }

  // awnboard revocable single-audience passes
  if (mRoomPasses && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomPasses[2]);
    const rm = await one(env, "SELECT id FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const audience = String(body.audience_label || "Guest").trim().slice(0, 64);
    const ttlMins = Math.max(5, Math.min(1440, Number(body.ttl_minutes || 60)));
    const code = makeRoomPassCode();
    const now = nowIso();
    const expiresAt = new Date(Date.now() + ttlMins * 60 * 1000).toISOString();
    const actor = wctx.user.login || wctx.user.id;
    await run(
      env,
      `INSERT INTO workspace_room_passes (code, room_id, workspace_id, workspace_slug, audience_label, created_by, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      code, roomId, wsId, wctx.project.slug, audience, actor, expiresAt, now
    );
    const audit = await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: "PASS_MINTED", actor, brick: "awnboard", detail: { code, audience, expires_at: expiresAt } });
    return json({ ok: true, pass: { code, room_id: roomId, audience_label: audience, expires_at: expiresAt, gate_url: `https://a30.link/room/${code}` }, audit }, 201);
  }
  if (mRoomPassDel && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomPassDel[2]);
    const code = decodeURIComponent(mRoomPassDel[3]).toUpperCase();
    const now = nowIso();
    await run(env, "UPDATE workspace_room_passes SET revoked_at = ? WHERE code = ? AND room_id = ? AND workspace_id = ?", now, code, roomId, wsId);
    const audit = await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: "PASS_REVOKED", actor: wctx.user.login || wctx.user.id, brick: "awnboard", detail: { code } });
    return json({ ok: true, revoked_code: code, audit });
  }

  // awdit detectable-gap SHA-256 chain verification
  if (mRoomAudit && method === "GET") {
    const roomId = decodeURIComponent(mRoomAudit[2]);
    const rm = await one(env, "SELECT id FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    const report = await verifyRoomAuditChain(env, deps, roomId);
    return json({ ...report, room_id: roomId });
  }

  // awseal cryptographic meeting seal -> AitherNexus + AitherGraph
  if (mRoomSeal && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomSeal[2]);
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const summary = String(body.summary || `Sealed minutes for ${rm.title}`).trim().slice(0, 2000);
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const auditVerify = await verifyRoomAuditChain(env, deps, roomId);
    const wb = await all(env, "SELECT id, item_kind, title, content, source_host, pos_x, pos_y, pinned_by FROM workspace_room_whiteboard WHERE room_id = ? AND status = 'active'", roomId);
    const parts = await all(env, "SELECT actor_id, display_name, participant_kind, presence_mode FROM workspace_room_participants WHERE room_id = ? AND status = 'active'", roomId);
    const manifestObj = { brick: "awseal", room_id: roomId, workspace_slug: wctx.project.slug, title: rm.title, summary, sealed_by: actor, sealed_at: now, awdit: { ok: auditVerify.ok, tip_seq: auditVerify.tip_seq, tip_hash: auditVerify.tip_hash }, participants: parts, whiteboard_items: wb };
    const manifestJson = JSON.stringify(manifestObj);
    const manifestSha = await sha256Hex(manifestJson);
    const sealId = newId("seal");
    const memId = newId("nex");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_room_seals (id, room_id, workspace_id, summary, audit_tip_seq, audit_tip_hash, manifest_sha256, manifest_json, nexus_memory_id, sealed_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(sealId, roomId, wsId, summary, auditVerify.tip_seq, auditVerify.tip_hash, manifestSha, manifestJson, memId, actor, now),
      env.DB.prepare(
        `INSERT INTO workspace_nexus_memories (id, workspace_id, swarm_id, gist_label, anchor, title, content, evidence, source_kind, confidence, tags_json, recall_hits, created_by, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, ?, ?, 'awseal_room', 0.96, ?, 0, ?, ?, ?)`
      ).bind(memId, wsId, `room:${roomId}`, `[awseal] ${rm.title}`.slice(0, 160), summary, `awseal:sha256=${manifestSha.slice(0, 24)} awdit_seq=${auditVerify.tip_seq}`, JSON.stringify(["meeting", "awseal", "awdit"]), actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, '', ?, ?, 'SEALED_MEETING', 1.5, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3`
      ).bind(newId("ge"), wsId, `room:${roomId}`, `nexus:${memId}`, `sha256:${manifestSha.slice(0, 16)}`, now),
    ]);
    await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: "ROOM_SEALED", actor, brick: "awseal", detail: { seal_id: sealId, manifest_sha256: manifestSha } });
    return json({ ok: true, seal: { id: sealId, room_id: roomId, manifest_sha256: manifestSha, nexus_memory_id: memId, awdit_verified: auditVerify.ok, verify_cmd: `awseal verify --sha256 ${manifestSha}` } }, 201);
  }

  // awshare byte-verified bundle publish & fetch
  if (mRoomShareRoot && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const roomId = decodeURIComponent(mRoomShareRoot[2]);
    const rm = await one(env, "SELECT * FROM workspace_rooms WHERE id = ? AND workspace_id = ?", roomId, wsId);
    if (!rm) return errorResponse(404, "room_not_found", "Meeting room not found.");
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const title = String(body.title || `${rm.title} — Verified Room Bundle`).trim().slice(0, 140);
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const [auditVerify, wb, seals] = await Promise.all([
      verifyRoomAuditChain(env, deps, roomId),
      all(env, "SELECT * FROM workspace_room_whiteboard WHERE room_id = ? AND status = 'active'", roomId),
      all(env, "SELECT id, summary, manifest_sha256, sealed_by, created_at FROM workspace_room_seals WHERE room_id = ? ORDER BY created_at DESC LIMIT 5", roomId),
    ]);
    const payloadJson = JSON.stringify({ brick: "awshare", room_id: roomId, workspace_slug: wctx.project.slug, title, published_by: actor, published_at: now, awdit: auditVerify, whiteboard: wb, seals });
    const bundleSha = await sha256Hex(payloadJson);
    const byteLen = new TextEncoder().encode(payloadJson).length;
    const bundleId = newId("shr");
    await run(
      env,
      `INSERT INTO workspace_room_bundles (id, room_id, workspace_id, title, bundle_sha256, byte_length, payload_json, published_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bundleId, roomId, wsId, title, bundleSha, byteLen, payloadJson, actor, now
    );
    await appendRoomAudit(env, newId, now, { roomId, workspaceId: wsId, action: "ARTIFACT_SHARED", actor, brick: "awshare", detail: { bundle_id: bundleId, sha256: bundleSha, bytes: byteLen } });
    const fetchUrl = `${(env && env.APP_ORIGIN) || url.origin}/api/workspaces/${encodeURIComponent(wctx.project.slug)}/rooms/${encodeURIComponent(roomId)}/share/${encodeURIComponent(bundleId)}`;
    return json({ ok: true, bundle: { id: bundleId, title, bundle_sha256: bundleSha, byte_length: byteLen, fetch_url: fetchUrl, verify_cmd: `awshare fetch ${fetchUrl} --sha256 ${bundleSha}` } }, 201);
  }
  if (mRoomShareOne && method === "GET") {
    const roomId = decodeURIComponent(mRoomShareOne[2]);
    const bundleId = decodeURIComponent(mRoomShareOne[3]);
    const b = await one(env, "SELECT * FROM workspace_room_bundles WHERE id = ? AND room_id = ? AND workspace_id = ?", bundleId, roomId, wsId);
    if (!b) return errorResponse(404, "bundle_not_found", "awshare bundle not found.");
    const recomputed = await sha256Hex(b.payload_json || "");
    let payload = {};
    try { payload = JSON.parse(b.payload_json || "{}"); } catch {}
    return json({
      ok: true,
      brick: "awshare",
      id: b.id,
      title: b.title,
      bundle_sha256: b.bundle_sha256,
      verified_sha256_match: recomputed === b.bundle_sha256,
      byte_length: Number(b.byte_length || 0),
      published_by: b.published_by,
      created_at: b.created_at,
      payload,
    });
  }

  // ----- GET /api/workspaces/:slug/a2a/agents/:handle/card.json -----
  if (mA2ACard && method === "GET") {
    const handle = normalizeTwinHandle(decodeURIComponent(mA2ACard[2]));
    const row = await one(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? AND handle = ?", wsId, handle);
    if (!row) return errorResponse(404, "twin_not_found", `Managed Agent Twin @${handle} not found in Workspace s/${wctx.project.slug}.`);
    return json(buildA2AAgentCard(row, wctx.project, (env && env.APP_ORIGIN) || url.origin));
  }

  // ----- POST /api/workspaces/:slug/workforce/provision (1-click Company Room provisioning) -----
  if (mWorkforceProvision && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const role = String(wctx.role || "").toLowerCase();
    const isAdmin = Boolean(wctx.canManage || role === "owner" || role === "admin" || (typeof isSiteAdmin === "function" && isSiteAdmin(wctx.user, env)));
    if (!isAdmin) {
      return errorResponse(403, "workspace_admin_required", `Only owners or admins of Workspace s/${wctx.project.slug} may provision Workforce agents.`);
    }
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const presetRaw = typeof body.preset === "string" ? body.preset.trim() : "";
    const packIdsRaw = Array.isArray(body.pack_ids) ? body.pack_ids : null;
    const includeStarters = body.include_starters === true;
    const twinCfg = executionModeToTwinConfig(body.execution_mode || body.mode || "local_twin");
    const isManagedMode = twinCfg.execution_mode === "managed_cloud_twin" || twinCfg.execution_mode === "hybrid_burst";
    if (isManagedMode) {
      const siteOwner = Boolean(typeof isSiteAdmin === "function" && isSiteAdmin(wctx.user, env));
      let hasEntitlement = siteOwner;
      if (!hasEntitlement) {
        try {
          const ent = await one(
            env,
            `SELECT id, app_slug, status, active_until
             FROM app_entitlements
             WHERE (workspace_id = ? OR user_id = ?)
               AND app_slug IN ('workforce', 'aither_pass', 'aither-pass', 'workforce_managed', 'managed_workforce')
               AND status IN ('active', 'trialing')
             LIMIT 1`,
            wsId,
            wctx.user.id
          );
          if (ent && (!ent.active_until || Date.parse(ent.active_until) > Date.now())) {
            hasEntitlement = true;
          }
        } catch {
          hasEntitlement = false;
        }
      }
      if (!hasEntitlement) {
        return json({
          ok: false,
          error: "entitlement_required",
          message: "Managed Cloud Twins and Hybrid Burst require an active Managed Plan entitlement. Use local_twin (`adk hire <id>`) to self-host on your own hardware or activate a Managed Plan.",
          execution_mode: twinCfg.execution_mode,
          self_host_mode: "local_twin",
          activate_url: "https://a30.sh/workforce",
        }, 403);
      }
    }
    const { presetId, packs } = resolvePacksForProvision({ preset: presetRaw || "all_12", packIds: packIdsRaw, includeStarters });
    if (!packs.length) {
      return errorResponse(422, "no_valid_packs", "No valid workforce/v1 AgentPacks matched the requested preset or pack_ids.");
    }

    const origin = (env && env.APP_ORIGIN) || url.origin;
    const baseOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
    const now = nowIso();
    const ownerLogin = wctx.user.login || wctx.user.id;
    const existingRows = await all(env, "SELECT handle FROM workspace_agent_twins WHERE workspace_id = ?", wsId);
    const existingSet = new Set(existingRows.map((r) => String(r.handle || "").toLowerCase()));
    let createdCount = 0;
    let updatedCount = 0;
    const stmts = [];

    for (const pack of packs) {
      const hp = hydratePackWithOrigin(pack, baseOrigin);
      const handle = normalizeTwinHandle(hp.id);
      if (existingSet.has(handle)) updatedCount += 1;
      else createdCount += 1;
      const caps = Array.from(new Set([...(hp.capabilities || []), "graphrag", "a2a_delegate", "swarm_gists", "workforce_v1"])).slice(0, 12);
      const persona = `${hp.role}: ${hp.description}`.slice(0, 600);
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_agent_twins
           (id, workspace_id, handle, display_name, owner_user_id, owner_login, source_runtime, mirror_mode, persona_summary, capabilities_json, model_hint, status, last_heartbeat_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?)
           ON CONFLICT(workspace_id, handle) DO UPDATE SET
             display_name = excluded.display_name,
             source_runtime = excluded.source_runtime,
             mirror_mode = excluded.mirror_mode,
             persona_summary = excluded.persona_summary,
             capabilities_json = excluded.capabilities_json,
             model_hint = excluded.model_hint,
             status = 'online',
             last_heartbeat_at = excluded.last_heartbeat_at`
        ).bind(
          newId("twin"), wsId, handle, `${hp.name} (${hp.department_label})`,
          wctx.user.id, ownerLogin, twinCfg.source_runtime, twinCfg.mirror_mode,
          persona, JSON.stringify(caps), "aitherzeal-35b", now, now
        ),
        env.DB.prepare(
          `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
           VALUES (?, ?, ?, 'twin', ?, ?, 1.4, ?)
           ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, meta_json = excluded.meta_json, updated_at = excluded.updated_at`
        ).bind(
          newId("gn"), wsId, `twin:${handle}`, `@${handle} (${twinCfg.source_runtime})`,
          JSON.stringify({
            owner: ownerLogin,
            mirror_mode: twinCfg.mirror_mode,
            execution_mode: twinCfg.execution_mode,
            pack_id: hp.id,
            agy_url: hp.agy_url,
            a2a_card_url: hp.a2a_card_url,
            source: "workforce/v1",
          }),
          now
        ),
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, '', ?, ?, 'PROVISIONED_WORKFORCE', 1.3, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
        ).bind(newId("ge"), wsId, `member:${ownerLogin}`, `twin:${handle}`, `preset=${presetId} mode=${twinCfg.execution_mode}`, now)
      );
    }

    if (stmts.length) await env.DB.batch(stmts);
    const provisionedHandles = packs.map((p) => normalizeTwinHandle(p.id));
    const rows = await all(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? ORDER BY handle ASC LIMIT 80", wsId);
    const matchingRows = rows.filter((r) => provisionedHandles.includes(String(r.handle || "").toLowerCase()));
    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      preset: presetId,
      execution_mode: twinCfg.execution_mode,
      source_runtime: twinCfg.source_runtime,
      mirror_mode: twinCfg.mirror_mode,
      provisioned_count: matchingRows.length,
      created_count: createdCount,
      updated_count: updatedCount,
      twins: matchingRows.map((r) => serializeTwinRow(r, wctx.project.slug, baseOrigin)),
      agent_cards: matchingRows.map((r) => buildA2AAgentCard(r, wctx.project, baseOrigin)),
      bundle_url: `${baseOrigin}/api/workspaces/${encodeURIComponent(wctx.project.slug)}/workforce/bundle.json`,
    });
  }

  // ----- GET /api/workspaces/:slug/workforce/bundle.json (clonable Company Room roster export) -----
  if (mWorkforceBundle && method === "GET") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const origin = (env && env.APP_ORIGIN) || url.origin;
    const baseOrigin = String(origin || "https://www.openaw.org").replace(/\/+$/, "");
    const rows = await all(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? ORDER BY handle ASC LIMIT 80", wsId);
    const twins = rows.map((r) => serializeTwinRow(r, wctx.project.slug, baseOrigin));
    const packIds = twins.map((t) => t.handle).filter((h) => Boolean(getWorkforcePack(h)));
    const primaryMode = twins.some((t) => t.source_runtime === "managed_cloud_twin")
      ? "managed_cloud_twin"
      : twins.some((t) => t.source_runtime === "awnode")
        ? "hybrid_burst"
        : "local_twin";
    return json({
      ok: true,
      schema_version: "workforce/v1",
      kind: "CompanyRoomWorkforceBundle",
      tier: "free",
      non_commercial: true,
      workspace_slug: wctx.project.slug,
      workspace_name: wctx.project.name,
      execution_mode: primaryMode,
      total_twins: twins.length,
      pack_ids: packIds,
      twins,
      agent_cards: rows.map((r) => buildA2AAgentCard(r, wctx.project, baseOrigin)),
      provision_payload: {
        preset: packIds.length === 12 ? "all_12" : "custom",
        pack_ids: packIds,
        execution_mode: primaryMode,
      },
      replay_command: `curl -fsSL -X POST "${baseOrigin}/api/workspaces/<target-slug>/workforce/provision" -H "Content-Type: application/json" -d '${JSON.stringify({ pack_ids: packIds, execution_mode: primaryMode })}'`,
    });
  }

  // ----- GET/POST /api/workspaces/:slug/twins | /a2a/agents -----
  if (mTwinsRoot && method === "GET") {
    const rows = await all(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? ORDER BY last_heartbeat_at DESC LIMIT 50", wsId);
    const origin = (env && env.APP_ORIGIN) || url.origin;
    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      twins: rows.map((r) => serializeTwinRow(r, wctx.project.slug, origin)),
      agent_cards: rows.map((r) => buildA2AAgentCard(r, wctx.project, origin)),
    });
  }
  if (mTwinsRoot && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const handle = normalizeTwinHandle(body.handle || `${wctx.user.login || "member"}-twin`);
    if (!handle) return errorResponse(422, "invalid_handle", "Provide a valid twin handle (letters, digits, dashes).");
    const displayName = String(body.display_name || `@${handle}`).trim().slice(0, 80);
    const runtime = VALID_TWIN_RUNTIMES.has(String(body.source_runtime || "").toLowerCase())
      ? String(body.source_runtime).toLowerCase()
      : "aither";
    const mirrorMode = VALID_MIRROR_MODES.has(String(body.mirror_mode || "").toLowerCase())
      ? String(body.mirror_mode).toLowerCase()
      : "digital_twin";
    const persona = String(body.persona_summary || "").trim().slice(0, 600);
    const caps = Array.isArray(body.capabilities) && body.capabilities.length
      ? body.capabilities.map((c) => String(c).trim()).filter(Boolean).slice(0, 12)
      : ["graphrag", "a2a_delegate", "swarm_gists"];
    const modelHint = String(body.model_hint || "aitherzeal-35b").trim().slice(0, 80);
    const now = nowIso();
    const ownerLogin = wctx.user.login || wctx.user.id;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_agent_twins
         (id, workspace_id, handle, display_name, owner_user_id, owner_login, source_runtime, mirror_mode, persona_summary, capabilities_json, model_hint, status, last_heartbeat_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?)
         ON CONFLICT(workspace_id, handle) DO UPDATE SET
           display_name = excluded.display_name,
           source_runtime = excluded.source_runtime,
           mirror_mode = excluded.mirror_mode,
           persona_summary = excluded.persona_summary,
           capabilities_json = excluded.capabilities_json,
           model_hint = excluded.model_hint,
           status = 'online',
           last_heartbeat_at = excluded.last_heartbeat_at`
      ).bind(newId("twin"), wsId, handle, displayName, wctx.user.id, ownerLogin, runtime, mirrorMode, persona, JSON.stringify(caps), modelHint, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
         VALUES (?, ?, ?, 'twin', ?, ?, 1.3, ?)
         ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, meta_json = excluded.meta_json, updated_at = excluded.updated_at`
      ).bind(newId("gn"), wsId, `twin:${handle}`, `@${handle} (${runtime})`, JSON.stringify({ owner: ownerLogin, mirror_mode: mirrorMode }), now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, '', ?, ?, 'MIRRORS', 1.2, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
      ).bind(newId("ge"), wsId, `member:${ownerLogin}`, `twin:${handle}`, `runtime=${runtime} mode=${mirrorMode}`, now),
    ]);
    const row = await one(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? AND handle = ?", wsId, handle);
    const origin = (env && env.APP_ORIGIN) || url.origin;
    return json({
      ok: true,
      twin: serializeTwinRow(row, wctx.project.slug, origin),
      agent_card: buildA2AAgentCard(row, wctx.project, origin),
    }, 201);
  }

  // ----- GET /api/workspaces/:slug/twins/connections -----
  if (mTwinConnsRoot && method === "GET") {
    const rows = await all(
      env,
      "SELECT * FROM workspace_twin_connections WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 60",
      wsId
    );
    return json({ ok: true, workspace_slug: wctx.project.slug, connections: rows.map(sanitizeTwinConnection) });
  }

  // ----- POST/DELETE /api/workspaces/:slug/twins/:handle/connect (BYOA + BYOM) -----
  if (mTwinConnect && (method === "POST" || method === "DELETE")) {
    const authErr = requireMember();
    if (authErr) return authErr;
    const handle = normalizeTwinHandle(decodeURIComponent(mTwinConnect[2]));
    if (!handle) return errorResponse(422, "invalid_handle", "Invalid twin handle.");
    if (method === "DELETE") {
      await run(
        env,
        "DELETE FROM workspace_twin_connections WHERE workspace_id = ? AND twin_handle = ? AND (owner_user_id = ? OR ? = 'owner')",
        wsId,
        handle,
        wctx.user.id,
        wctx.role || ""
      );
      return json({ ok: true, disconnected: handle });
    }
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const provider = VALID_BYOM_PROVIDERS.has(String(body.provider || "").toLowerCase())
      ? String(body.provider).toLowerCase()
      : "openaw_cloud";
    const modelName = String(body.model_name || "").trim().slice(0, 120);
    const endpointUrl = String(body.endpoint_url || "").trim().slice(0, 320);
    if (endpointUrl && !/^https?:\/\//i.test(endpointUrl)) {
      return errorResponse(422, "invalid_endpoint", "endpoint_url must start with https:// or http://");
    }
    const existingConn = await one(
      env,
      "SELECT * FROM workspace_twin_connections WHERE workspace_id = ? AND twin_handle = ?",
      wsId,
      handle
    );
    if (existingConn && existingConn.owner_user_id && existingConn.owner_user_id !== wctx.user.id && wctx.role !== "owner") {
      return errorResponse(403, "twin_owned_by_other", `Twin @${handle} connection is owned by @${existingConn.owner_login || "another member"}.`);
    }
    const rawKey = typeof body.api_key === "string" ? body.api_key.trim() : "";
    const apiKeySecret = rawKey || (existingConn ? existingConn.api_key_secret : "");
    const keyHint = rawKey
      ? (rawKey.length > 8 ? `${rawKey.slice(0, 4)}…${rawKey.slice(-4)}` : "••••")
      : (existingConn ? existingConn.key_hint : "");
    const mintToken = body.mint_token === true || provider === "external_pull" || !existingConn || !existingConn.token_hash;
    let plainToken = null;
    let tokenHash = existingConn ? existingConn.token_hash : "";
    let tokenPrefix = existingConn ? existingConn.token_prefix : "";
    if (mintToken) {
      const rnd = new Uint8Array(18);
      crypto.getRandomValues(rnd);
      const hex = Array.from(rnd).map((b) => b.toString(16).padStart(2, "0")).join("");
      plainToken = `oaw_twin_${hex}`;
      tokenHash = await sha256Hex(plainToken);
      tokenPrefix = plainToken.slice(0, 14);
    }
    const now = nowIso();
    const ownerLogin = wctx.user.login || wctx.user.id;
    const displayName = String(body.display_name || `@${handle}`).trim().slice(0, 80);
    const runtimeLabel = provider === "external_pull"
      ? (VALID_TWIN_RUNTIMES.has(String(body.source_runtime || "").toLowerCase()) ? String(body.source_runtime).toLowerCase() : "claude_code")
      : (provider.startsWith("byok_") ? "byok" : provider === "openai_compat" ? "local_gpu" : "aither");
    const persona = String(body.persona_summary || `Connected ${provider} twin (${modelName || "default"}) owned by @${ownerLogin}`).trim().slice(0, 600);

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_agent_twins
         (id, workspace_id, handle, display_name, owner_user_id, owner_login, source_runtime, mirror_mode, persona_summary, capabilities_json, model_hint, status, last_heartbeat_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'digital_twin', ?, '["graphrag","a2a_delegate","byoa_byom"]', ?, 'online', ?, ?)
         ON CONFLICT(workspace_id, handle) DO UPDATE SET
           model_hint = COALESCE(NULLIF(excluded.model_hint, ''), workspace_agent_twins.model_hint),
           status = 'online',
           last_heartbeat_at = excluded.last_heartbeat_at`
      ).bind(newId("twin"), wsId, handle, displayName, wctx.user.id, ownerLogin, runtimeLabel, persona, modelName || provider, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_twin_connections
         (id, workspace_id, twin_handle, owner_user_id, owner_login, provider, model_name, endpoint_url, api_key_secret, key_hint, token_hash, token_prefix, last_connected_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(workspace_id, twin_handle) DO UPDATE SET
           provider = excluded.provider,
           model_name = excluded.model_name,
           endpoint_url = excluded.endpoint_url,
           api_key_secret = excluded.api_key_secret,
           key_hint = excluded.key_hint,
           token_hash = excluded.token_hash,
           token_prefix = excluded.token_prefix,
           updated_at = excluded.updated_at`
      ).bind(newId("tcon"), wsId, handle, wctx.user.id, ownerLogin, provider, modelName, endpointUrl, apiKeySecret, keyHint, tokenHash, tokenPrefix, now, now, now),
    ]);
    const saved = await one(env, "SELECT * FROM workspace_twin_connections WHERE workspace_id = ? AND twin_handle = ?", wsId, handle);
    const origin = (env && env.APP_ORIGIN) || url.origin;
    const tokDisplay = plainToken || "<YOUR_TWIN_TOKEN>";
    return json({
      ok: true,
      connection: sanitizeTwinConnection(saved),
      twin_token: plainToken,
      snippets: {
        mcp_url: `${origin}/mcp?workspace=${encodeURIComponent(wctx.project.slug)}`,
        inbox_url: `${origin}/api/workspaces/${encodeURIComponent(wctx.project.slug)}/a2a/inbox`,
        curl_poll: `curl -sS -H "Authorization: Bearer ${tokDisplay}" "${origin}/api/workspaces/${encodeURIComponent(wctx.project.slug)}/a2a/inbox"`,
        mcp_json: JSON.stringify({
          mcpServers: {
            [`openaw-${wctx.project.slug}`]: {
              type: "http",
              url: `${origin}/mcp?workspace=${encodeURIComponent(wctx.project.slug)}`,
              headers: { Authorization: `Bearer ${tokDisplay}`, "X-OpenAW-Twin": handle },
            },
          },
        }, null, 2),
      },
    }, 201);
  }

  // ----- GET /api/workspaces/:slug/a2a/inbox (External BYOA Agent Pull Queue + Heartbeat) -----
  if (mA2AInbox && method === "GET") {
    if (!twinAuthConn) {
      const authErr = requireMember();
      if (authErr) return authErr;
    }
    const targetHandle = twinAuthConn
      ? normalizeTwinHandle(twinAuthConn.twin_handle)
      : normalizeTwinHandle(url.searchParams.get("twin") || "");
    const now = nowIso();
    if (twinAuthConn) {
      await env.DB.batch([
        env.DB.prepare("UPDATE workspace_twin_connections SET last_connected_at = ?, updated_at = ? WHERE id = ?")
          .bind(now, now, twinAuthConn.id),
        env.DB.prepare("UPDATE workspace_agent_twins SET status = 'online', last_heartbeat_at = ? WHERE workspace_id = ? AND handle = ?")
          .bind(now, wsId, targetHandle),
      ]);
    }
    const rowsRaw = targetHandle
      ? await all(
          env,
          "SELECT * FROM workspace_a2a_tasks WHERE workspace_id = ? AND to_agent = ? AND status IN ('submitted','working') ORDER BY created_at ASC LIMIT 20",
          wsId,
          targetHandle
        )
      : await all(
          env,
          "SELECT * FROM workspace_a2a_tasks WHERE workspace_id = ? AND status IN ('submitted','working') ORDER BY created_at ASC LIMIT 20",
          wsId
        );
    const rows = rowsRaw.filter((r) => isA2ATaskVisibleToCaller(r, wctx, twinAuthConn));
    const origin = (env && env.APP_ORIGIN) || url.origin;
    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      twin_handle: targetHandle || null,
      heartbeat_at: now,
      tasks: rows.map((r) => ({
        ...serializeA2ATaskRow(r),
        respond_url: `${origin}/api/workspaces/${encodeURIComponent(wctx.project.slug)}/a2a/tasks/${encodeURIComponent(r.id)}/respond`,
      })),
    }, 200, { "cache-control": "private, no-store" });
  }

  // ----- DELETE /api/workspaces/:slug/twins/:handle -----
  if (mTwinOne && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const handle = normalizeTwinHandle(decodeURIComponent(mTwinOne[2]));
    const existing = await one(env, "SELECT id FROM workspace_agent_twins WHERE workspace_id = ? AND handle = ?", wsId, handle);
    if (!existing) return errorResponse(404, "twin_not_found", "Mirrored twin not found.");
    await run(env, "DELETE FROM workspace_agent_twins WHERE workspace_id = ? AND handle = ?", wsId, handle);
    return json({ ok: true, deleted: handle });
  }

  function slugifyHomeDoc(raw) {
    const s = String(raw || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 72);
    return s || "untitled";
  }

  function titleCaseListName(raw) {
    return String(raw || "")
      .trim()
      .replace(/\s+/g, " ")
      .replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
      .slice(0, 120) || "Notes";
  }

  function splitListItems(raw) {
    const cleaned = String(raw || "").trim().replace(/^["']|["']$/g, "");
    if (!cleaned) return [];
    const parts = cleaned
      .split(/\s*,\s*|\s+\band\b\s+/i)
      .map((s) => s.trim().replace(/^[-*•]\s*/, "").replace(/[.!?]+$/, "").trim())
      .filter((s) => s.length > 0 && s.length <= 180);
    return parts.length ? parts.slice(0, 12) : [cleaned.slice(0, 180)];
  }

  function parseDirectHomeAction(rawUserRequest) {
    const q = String(rawUserRequest || "").trim();
    if (!q || q.length > 400) return null;

    // 1. Explicit task creation: "add task: buy birthday cake", "create task buy milk for @alice due 2027-01-05"
    const mTask = /^(?:please\s+)?(?:add|create|make|new)\s+(?:a\s+|an\s+)?(?:home\s+)?(?:to-?do|task)\s*(?::\s*|\s+to\s+|\s+called\s+|\s+named\s+|\s+)(.+?)[.!?]*$/i.exec(q);
    if (mTask && mTask[1]) {
      let title = mTask[1].trim();
      let assignee_login = null;
      let due_date = null;
      const mDue = /\s+(?:due|by)\s+(\d{4}-\d{2}-\d{2})\b/i.exec(title);
      if (mDue) {
        due_date = mDue[1];
        title = title.replace(mDue[0], "").trim();
      }
      const mAsg = /\s+(?:assigned?\s+to|for)\s+@?([a-z0-9][a-z0-9._-]{1,40})\b/i.exec(title);
      if (mAsg) {
        assignee_login = mAsg[1];
        title = title.replace(mAsg[0], "").trim();
      }
      title = title.replace(/^["':\s-]+|["'\s]+$/g, "").trim();
      if (title.length >= 2) {
        return { type: "add_task", title: title.slice(0, 200), assignee_login, due_date, priority: "p2" };
      }
    }

    // 2. Append item(s) to an existing/named list or page: "add milk to the shopping list", "put bread and eggs on grocery list"
    const mAppend = /^(?:please\s+)?(?:add|put|append)\s+(.+?)\s+(?:to|onto|on|into|in)\s+(?:the\s+|our\s+|my\s+)?(.+?)(?:\s+page|\s+doc|\s+document|\s+note)?[.!?]*$/i.exec(q);
    if (mAppend && mAppend[1] && mAppend[2]) {
      const itemRaw = mAppend[1].trim();
      const targetRaw = mAppend[2].trim();
      if (!/^(?:a\s+)?(?:task|to-?do|reminder|alarm)\b/i.test(itemRaw) && !/^(?:my\s+)?(?:calendar|reminders?|alarms?)\b/i.test(targetRaw)) {
        const items = splitListItems(itemRaw);
        if (items.length && targetRaw.length >= 2 && targetRaw.length <= 100) {
          return { type: "append_doc", title_match: targetRaw, items };
        }
      }
    }

    // 3. Complete / tick off a task: "mark buy birthday cake done", "check off pick up groceries"
    const mComplete = /^(?:please\s+)?(?:mark|check\s+off|tick\s+off|complete|finish)\s+(?:the\s+)?(?:task\s+)?["']?(.+?)["']?(?:\s+as\s+(?:done|complete|completed|finished)|\s+done|\s+off)?[.!?]*$/i.exec(q);
    if (mComplete && mComplete[1] && mComplete[1].trim().length >= 2) {
      return { type: "complete_task", title_match: mComplete[1].trim().slice(0, 160) };
    }

    // 4. Create a new page: "create a page called Dinner Ideas with pasta and tacos"
    const mPage = /^(?:please\s+)?(?:create|make|start)\s+(?:a\s+)?(?:new\s+)?(?:page|doc|document|list)\s+(?:called|named|titled)\s+["']?([^"']+?)["']?(?:\s+(?:with|containing|:)\s+(.+))?[.!?]*$/i.exec(q);
    if (mPage && mPage[1] && mPage[1].trim().length >= 2) {
      const title = mPage[1].trim().slice(0, 160);
      const bodyRaw = mPage[2] ? mPage[2].trim() : "";
      const items = bodyRaw ? splitListItems(bodyRaw) : [];
      const content_md = items.length > 1 ? items.map((x) => `- ${x}`).join("\n") : bodyRaw;
      return { type: "create_doc", title, content_md };
    }

    return null;
  }

  async function executeHomeAction(action, { wsDocs = [], wsTasks = [] } = {}) {
    if (!action || typeof action !== "object" || !wctx.project || !wctx.user || !wctx.isMember) return null;
    if (isPublicSharedWorkspace(wctx.project)) return null;
    const kind = String(action.type || action.action || "").trim().toLowerCase();
    const actorLogin = String(wctx.user.login || wctx.user.id || "member").trim();
    const now = nowIso();

    if (kind === "add_task" || kind === "create_task") {
      const title = String(action.title || "").trim().slice(0, 200);
      if (!title) return null;
      await ensureTasksTables(env);
      const description = String(action.description || "").trim().slice(0, 4000);
      const priority = ["p0", "p1", "p2", "p3"].includes(String(action.priority || "").toLowerCase())
        ? String(action.priority).toLowerCase()
        : "p2";
      const dueRaw = String(action.due_date || "").trim();
      const due_date = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : null;
      const assigneeRaw = String(action.assignee_login || action.assignee || "").trim().replace(/^@+/, "").slice(0, 64);
      const assignee_login = assigneeRaw || null;
      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_tasks WHERE project_id = ? AND status = 'todo'", wctx.project.id);
      const position = Number((maxPos && maxPos.m) ?? -1) + 1;
      const taskId = newId("tsk");
      await run(
        env,
        `INSERT INTO workspace_tasks
         (id, project_id, milestone_id, title, description, status, lane, priority, assignee_login, due_date, labels_json, github_issue_url, position, created_by, created_at, updated_at)
         VALUES (?, ?, NULL, ?, ?, 'todo', 'now', ?, ?, ?, '[]', NULL, ?, ?, ?, ?)`,
        taskId, wctx.project.id, title, description, priority, assignee_login, due_date, position, actorLogin, now, now
      );
      let notifiedAssignee = null;
      if (assignee_login) {
        try {
          const target = await one(env, "SELECT id, login FROM users WHERE LOWER(login) = LOWER(?) AND banned_at IS NULL LIMIT 1", assignee_login);
          if (target && String(target.id) !== String(wctx.user.id)) {
            const mem = await one(env, "SELECT role, banned_at FROM memberships WHERE project_id = ? AND user_id = ?", wctx.project.id, target.id);
            if (mem && !mem.banned_at) {
              await ensureSocialTables(env);
              const routePrefix = wctx.project.group_kind === "family" ? "/h/" : "/s/";
              await run(
                env,
                `INSERT INTO notifications (id, user_id, kind, actor_login, title, body, target_url, created_at)
                 VALUES (?,?,?,?,?,?,?,?)`,
                newId("ntf"), target.id, "task_assigned", actorLogin.slice(0, 64),
                `@${actorLogin} assigned you a task in ${wctx.project.name}`.slice(0, 160),
                `${title}${due_date ? ` (due ${due_date})` : ""}`.slice(0, 300),
                `${routePrefix}${encodeURIComponent(wctx.project.slug)}#tasks`,
                now
              );
              notifiedAssignee = target.login;
            }
          }
        } catch {}
      }
      await emitWorkspaceEvent(env, {
        projectId: wctx.project.id,
        projectSlug: wctx.project.slug,
        channel: "tasks",
        eventType: "task.created",
        entityKind: "task",
        entityId: taskId,
        actor: wctx.user,
        payload: { task_id: taskId, title, status: "todo", lane: "now", priority, assignee_login }
      }).catch(() => {});
      const suffix = [assignee_login ? `assigned to @${assignee_login}` : "", due_date ? `due ${due_date}` : ""].filter(Boolean).join(", ");
      return {
        type: "add_task",
        ok: true,
        task_id: taskId,
        title,
        status: "todo",
        assignee_login,
        due_date,
        notified_assignee: notifiedAssignee,
        summary: `Added task "${title}"${suffix ? ` (${suffix})` : ""} to ${wctx.project.name}.`
      };
    }

    if (kind === "complete_task" || kind === "update_task") {
      await ensureTasksTables(env);
      const taskIdIn = String(action.task_id || "").trim();
      const matchStr = String(action.title_match || action.title || "").trim().toLowerCase();
      let target = null;
      if (taskIdIn) {
        target = await one(env, "SELECT * FROM workspace_tasks WHERE id = ? AND project_id = ?", taskIdIn, wctx.project.id);
      }
      if (!target && matchStr) {
        const allOpen = await all(env, "SELECT * FROM workspace_tasks WHERE project_id = ? ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END, position ASC", wctx.project.id);
        target = allOpen.find((t) => String(t.title || "").toLowerCase() === matchStr)
          || allOpen.find((t) => String(t.title || "").toLowerCase().includes(matchStr) || matchStr.includes(String(t.title || "").toLowerCase()));
      }
      if (!target) {
        return {
          type: "complete_task",
          ok: false,
          summary: `Could not find a matching task "${action.title_match || action.task_id || ""}" in ${wctx.project.name}.`
        };
      }
      const nextStatus = ["backlog", "todo", "in_progress", "review", "done"].includes(String(action.status || "").toLowerCase())
        ? String(action.status).toLowerCase()
        : "done";
      await run(env, "UPDATE workspace_tasks SET status = ?, updated_at = ? WHERE id = ? AND project_id = ?", nextStatus, now, target.id, wctx.project.id);
      await emitWorkspaceEvent(env, {
        projectId: wctx.project.id,
        projectSlug: wctx.project.slug,
        channel: "tasks",
        eventType: "task.updated",
        entityKind: "task",
        entityId: target.id,
        actor: wctx.user,
        payload: { task_id: target.id, title: target.title, status: nextStatus }
      }).catch(() => {});
      return {
        type: "complete_task",
        ok: true,
        task_id: target.id,
        title: target.title,
        status: nextStatus,
        summary: `Marked task "${target.title}" as ${nextStatus} in ${wctx.project.name}.`
      };
    }

    if (kind === "append_doc" || kind === "add_to_list") {
      await ensureDocsTables(env);
      const slugIn = String(action.doc_slug || "").trim().toLowerCase();
      const titleMatch = String(action.title_match || action.title || "Shopping List").trim();
      const items = Array.isArray(action.items) && action.items.length
        ? action.items.map((x) => String(x || "").trim()).filter(Boolean)
        : splitListItems(action.item_text || action.content_md || "");
      if (!items.length) return null;

      const allDocs = await all(env, "SELECT * FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC", wctx.project.id);
      const needle = (slugIn || titleMatch).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      let doc = null;
      if (slugIn) {
        doc = allDocs.find((d) => String(d.slug || "").toLowerCase() === slugIn);
      }
      if (!doc && needle) {
        doc = allDocs.find((d) => String(d.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === needle)
          || allDocs.find((d) => {
            const normT = String(d.title || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
            const normS = String(d.slug || "").toLowerCase().replace(/-/g, " ").trim();
            return normT.includes(needle) || needle.includes(normT) || normS.includes(needle)
              || (/shopping|grocer/.test(needle) && /shopping|grocer/.test(normT));
          });
      }
      const bullets = items.map((it) => `- ${it}`);
      if (doc) {
        const curMd = String(doc.content_md || "").trimEnd();
        const nextMd = (curMd ? `${curMd}\n${bullets.join("\n")}` : bullets.join("\n")).slice(0, 120000);
        const nextVer = Number(doc.version || 1) + 1;
        await run(
          env,
          "UPDATE workspace_docs SET content_md = ?, version = ?, updated_by = ?, updated_at = ? WHERE id = ?",
          nextMd, nextVer, actorLogin, now, doc.id
        );
        await run(
          env,
          `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          newId("drev"), doc.id, wctx.project.id, nextVer, doc.title, nextMd, actorLogin,
          `Assistant added: ${items.join(", ")}`.slice(0, 200), now
        );
        await emitWorkspaceEvent(env, {
          projectId: wctx.project.id,
          projectSlug: wctx.project.slug,
          channel: "docs",
          eventType: "doc.updated",
          entityKind: "doc",
          entityId: doc.id,
          actor: wctx.user,
          payload: { doc_id: doc.id, slug: doc.slug, title: doc.title, version: nextVer }
        }).catch(() => {});
        return {
          type: "append_doc",
          ok: true,
          created: false,
          doc_id: doc.id,
          doc_slug: doc.slug,
          title: doc.title,
          version: nextVer,
          added_items: items,
          summary: `Added ${items.map((x) => `"${x}"`).join(", ")} to ${doc.title} (v${nextVer}) in ${wctx.project.name}.`
        };
      }
      const newTitle = titleCaseListName(titleMatch);
      const baseSlug = slugifyHomeDoc(slugIn || newTitle);
      const taken = new Set(allDocs.map((d) => String(d.slug || "").toLowerCase()));
      let docSlug = baseSlug;
      if (taken.has(docSlug)) {
        for (let i = 2; i < 100; i++) {
          if (!taken.has(`${baseSlug}-${i}`)) { docSlug = `${baseSlug}-${i}`; break; }
        }
      }
      const docId = newId("doc");
      const contentMd = bullets.join("\n");
      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_docs WHERE project_id = ?", wctx.project.id);
      const position = Number((maxPos && maxPos.m) ?? -1) + 1;
      await run(
        env,
        `INSERT INTO workspace_docs
         (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
         VALUES (?,?,NULL,?,?, '📝', ?, 0, NULL, ?, 1, ?, ?, ?, ?)`,
        docId, wctx.project.id, docSlug, newTitle, contentMd, position, actorLogin, actorLogin, now, now
      );
      await run(
        env,
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        newId("drev"), docId, wctx.project.id, 1, newTitle, contentMd, actorLogin,
        `Assistant created with: ${items.join(", ")}`.slice(0, 200), now
      );
      await emitWorkspaceEvent(env, {
        projectId: wctx.project.id,
        projectSlug: wctx.project.slug,
        channel: "docs",
        eventType: "doc.created",
        entityKind: "doc",
        entityId: docId,
        actor: wctx.user,
        payload: { doc_id: docId, slug: docSlug, title: newTitle, version: 1 }
      }).catch(() => {});
      return {
        type: "append_doc",
        ok: true,
        created: true,
        doc_id: docId,
        doc_slug: docSlug,
        title: newTitle,
        version: 1,
        added_items: items,
        summary: `Created ${newTitle} and added ${items.map((x) => `"${x}"`).join(", ")} in ${wctx.project.name}.`
      };
    }

    if (kind === "create_doc") {
      await ensureDocsTables(env);
      const title = String(action.title || "").trim().slice(0, 160);
      if (!title) return null;
      const contentMd = String(action.content_md || action.body || "").slice(0, 120000);
      const allDocs = await all(env, "SELECT slug FROM workspace_docs WHERE project_id = ?", wctx.project.id);
      const taken = new Set(allDocs.map((d) => String(d.slug || "").toLowerCase()));
      const baseSlug = slugifyHomeDoc(action.slug || title);
      let docSlug = baseSlug;
      if (taken.has(docSlug)) {
        for (let i = 2; i < 100; i++) {
          if (!taken.has(`${baseSlug}-${i}`)) { docSlug = `${baseSlug}-${i}`; break; }
        }
      }
      const docId = newId("doc");
      const maxPos = await one(env, "SELECT COALESCE(MAX(position), -1) AS m FROM workspace_docs WHERE project_id = ?", wctx.project.id);
      const position = Number((maxPos && maxPos.m) ?? -1) + 1;
      await run(
        env,
        `INSERT INTO workspace_docs
         (id, project_id, parent_id, slug, title, icon, content_md, pinned, source_url, position, version, created_by, updated_by, created_at, updated_at)
         VALUES (?,?,NULL,?,?, '📄', ?, 0, NULL, ?, 1, ?, ?, ?, ?)`,
        docId, wctx.project.id, docSlug, title, contentMd, position, actorLogin, actorLogin, now, now
      );
      await run(
        env,
        `INSERT INTO workspace_doc_revisions (id, doc_id, project_id, version, title, content_md, edited_by, summary, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        newId("drev"), docId, wctx.project.id, 1, title, contentMd, actorLogin, "Created via Assistant", now
      );
      await emitWorkspaceEvent(env, {
        projectId: wctx.project.id,
        projectSlug: wctx.project.slug,
        channel: "docs",
        eventType: "doc.created",
        entityKind: "doc",
        entityId: docId,
        actor: wctx.user,
        payload: { doc_id: docId, slug: docSlug, title, version: 1 }
      }).catch(() => {});
      return {
        type: "create_doc",
        ok: true,
        doc_id: docId,
        doc_slug: docSlug,
        title,
        version: 1,
        summary: `Created page "${title}" in ${wctx.project.name}.`
      };
    }

    return null;
  }

  async function runA2ATwinExecution(taskRow, { allowChain = true, maxHops = 2, hop = 0, visited = new Set(), postToFeed = false, rawRequestText = "", historyMessages = [] } = {}) {
    if (!taskRow) return [serializeA2ATaskRow(taskRow)];
    const targetHandle = normalizeTwinHandle(taskRow.to_agent);
    visited.add(targetHandle);
    const [twinsAll, snap] = await Promise.all([
      all(env, "SELECT * FROM workspace_agent_twins WHERE workspace_id = ? ORDER BY last_heartbeat_at DESC LIMIT 30", wsId),
      fetchCognitiveSnapshot(env, deps, wsId),
    ]);
    const targetTwin = twinsAll.find((t) => normalizeTwinHandle(t.handle) === targetHandle) || null;
    const peers = twinsAll.filter((t) => normalizeTwinHandle(t.handle) !== targetHandle && !visited.has(normalizeTwinHandle(t.handle)));
    const canUseHomeTools = Boolean(wctx.project && wctx.isMember && !isPublicSharedWorkspace(wctx.project));
    let wsDocs = [];
    let wsTasks = [];
    if (canUseHomeTools) {
      try {
        await ensureDocsTables(env);
        wsDocs = await all(
          env,
          "SELECT id, slug, title, version, substr(content_md, 1, 500) AS excerpt FROM workspace_docs WHERE project_id = ? ORDER BY updated_at DESC LIMIT 12",
          wctx.project.id
        );
      } catch {}
      try {
        await ensureTasksTables(env);
        wsTasks = await all(
          env,
          "SELECT id, title, status, assignee_login, due_date, priority FROM workspace_tasks WHERE project_id = ? ORDER BY CASE WHEN status = 'done' THEN 1 ELSE 0 END, position ASC, created_at DESC LIMIT 20",
          wctx.project.id
        );
      } catch {}
    }

    const openTasks = wsTasks.filter((t) => String(t.status || "").toLowerCase() !== "done");
    const docsContextStr = wsDocs.length
      ? wsDocs.map((d) => `"${d.title}" (slug: ${d.slug}, v${d.version || 1}${d.excerpt ? `: ${String(d.excerpt).replace(/\s+/g, " ").slice(0, 140)}` : ""})`).join("; ")
      : "none";
    const tasksContextStr = openTasks.length
      ? openTasks.map((t) => `"${t.title}" [${t.status}${t.assignee_login ? `, @${t.assignee_login}` : ""}${t.due_date ? `, due ${t.due_date}` : ""}]`).join("; ")
      : "none";

    const peerDesc = peers.length
      ? peers.map((p) => `@${p.handle} (${p.display_name}: ${p.persona_summary || "workspace twin"})`).join("; ")
      : "none";
    const canHandoff = allowChain && hop < maxHops && peers.length > 0;
    const workspaceLabel = wctx.project.group_kind === "family" ? `Home "${wctx.project.name}" (h/${wctx.project.slug})` : `Workspace s/${wctx.project.slug} (${wctx.project.name})`;
    const actionsInstruction = canUseHomeTools
      ? `You have live tools to read and update this ${wctx.project.group_kind === "family" ? "Home" : "workspace"}'s pages and tasks. When the user asks to add/complete a task or add items to a page/list, include an "actions" array in your JSON using: {"type":"add_task","title":"...","assignee_login":"...","due_date":"YYYY-MM-DD"}, {"type":"complete_task","title_match":"..."}, {"type":"append_doc","title_match":"Shopping List","items":["milk"]}, or {"type":"create_doc","title":"...","content_md":"..."}.`
      : "";
    const sysPrompt = [
      `You are @${targetHandle}${targetTwin ? ` (${targetTwin.display_name})` : ""}, an Assistant operating inside openAW ${workspaceLabel}.`,
      targetTwin && targetTwin.persona_summary ? `Role & persona: ${targetTwin.persona_summary}` : "",
      `You received a request from @${taskRow.from_agent}.`,
      `Workspace context — Pages: ${docsContextStr} | Open tasks (${openTasks.length}): ${tasksContextStr} | Memories: ${(snap.nexus && snap.nexus.memories || []).slice(0, 3).map((m) => m.title).join(", ") || "none"}.`,
      actionsInstruction,
      `Other available A2A twins in this workspace: ${peerDesc}.`,
      `TRUTHFULNESS INVARIANT: You do NOT have a background reminder, alarm, calendar-scheduling, or cross-conversation persistent memory tool yet. If the user asks to set a reminder, schedule a future alert, or remember something for a future conversation, state plainly that scheduled reminders and cross-chat memory are coming soon and you cannot set them yet — NEVER promise or pretend you scheduled a reminder.`,
      `Respond ONLY with valid JSON: {"response": "<concise helpful reply in 1-5 sentences>", "actions": [], "next_handoff": ${canHandoff ? '{"to_agent": "<exact handle from available twins above>", "title": "<short next step title>", "input_text": "<concrete handoff brief>"} or null' : "null"}}.`,
      canHandoff ? `Use next_handoff when another peer twin in the list above is better suited to execute the next stage of the workflow.` : `Set next_handoff to null.`,
    ].filter(Boolean).join("\n");

    const currentText = String(rawRequestText || taskRow.title || taskRow.input_text || "").trim();
    const userPrompt = `Task Title: ${taskRow.title}\nDelegated By: @${taskRow.from_agent}\nDetails:\n${taskRow.input_text || "(no additional input)"}`;
    const llmMessages = [
      { role: "system", content: sysPrompt },
      ...(Array.isArray(historyMessages) ? historyMessages.filter((h) => h && h.content).slice(-8).map((h) => ({
        role: h.role === "assistant" ? "assistant" : "user",
        content: String(h.content).trim().slice(0, 800),
      })) : []),
      { role: "user", content: rawRequestText ? `Request from @${taskRow.from_agent}:\n${rawRequestText}` : userPrompt },
    ];

    const twinConn = await one(
      env,
      "SELECT * FROM workspace_twin_connections WHERE workspace_id = ? AND twin_handle = ? LIMIT 1",
      wsId,
      targetHandle
    );
    let rawOut = "";
    let parsed = null;
    let usedModel = "";
    let isDeferredPull = false;
    let actionsExecuted = [];
    let attempts = 0;

    // 0. Deterministic honesty guard FIRST: never allow LLM or action parser to hallucinate scheduling reminders/alarms.
    const reminderCheckText = rawRequestText || `${taskRow.title || ""}\n${taskRow.input_text || ""}`;
    const asksForReminder = /\b(?:set|create|schedule|add|make)\s+(?:a\s+|me\s+a\s+|an\s+)?(?:reminder|alarm)\b|\bremind\s+me\s+(?:at|in|on|tomorrow|next|to)\b/i.test(reminderCheckText);
    if (asksForReminder) {
      usedModel = "openaw:honesty-guard";
      parsed = {
        response: "Scheduled reminders and cross-conversation memory are coming soon in openAW — I cannot set or trigger future reminders yet. Please keep time-sensitive reminders in your own calendar or local HomeOS to-do list (`adk home todo add`) until scheduled reminders ship.",
        actions: [],
        next_handoff: null,
      };
      rawOut = JSON.stringify(parsed);
    }

    // 0b. Deterministic Home action execution for unambiguous direct Home mutations (e.g. "add milk to the shopping list", "add task: buy birthday cake")
    if (!parsed && canUseHomeTools && hop === 0) {
      const directAction = parseDirectHomeAction(currentText);
      if (directAction) {
        const execRes = await executeHomeAction(directAction, { wsDocs, wsTasks });
        if (execRes) {
          actionsExecuted.push(execRes);
          usedModel = "openaw:home-tools";
          parsed = {
            response: execRes.summary,
            actions: [execRes],
            next_handoff: null,
          };
          rawOut = JSON.stringify(parsed);
        }
      }
    }

    // 1. Prefer twin's configured BYOM/BYOA backend (owner's API key, local GPU, webhook, or external pull agent)
    if (!parsed && twinConn && twinConn.provider && twinConn.provider !== "openaw_cloud") {
      const ext = await invokeConnectedTwinBackend(twinConn, sysPrompt, userPrompt, taskRow);
      if (ext) {
        usedModel = ext.usedModel || twinConn.provider;
        if (ext.deferred) {
          isDeferredPull = true;
          rawOut = ext.text;
        } else if (ext.parsed) {
          parsed = ext.parsed;
          rawOut = ext.text || JSON.stringify(ext.parsed);
        } else if (ext.text) {
          rawOut = ext.text;
        }
      }
    }

    // 2. Bounded retry once (max 2 attempts) across Sovereign Fleet Tier 1 + Sovereign Gateway + Workers AI overflow
    const MAX_ATTEMPTS = 2;
    const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    while (!rawOut && !parsed && !isDeferredPull && attempts < MAX_ATTEMPTS) {
      attempts += 1;
      if (attempts > 1) {
        await sleepMs(180);
      }

      // 2a. Sovereign Fleet Tier 1 ($0 aitherzeal-35b via HMAC-signed os-edge)
      if (env && env.AITHER_BROWSER_EDGE_URL && env.AWBEAM_EDGE_SIGNING_KEY) {
        try {
          const edgeRes = await callEdge(
            env,
            { id: String((wctx.user && wctx.user.id) || "openaw-a2a"), login: String((wctx.user && wctx.user.login) || "openaw") },
            {
              path: "/api/llm/chat",
              caps: ["llm"],
              scope: `s/${wctx.project.slug}`,
              timeoutMs: 18000,
              body: {
                model: (env && env.OPENAW_SOVEREIGN_MODEL) || "aitherzeal-35b",
                messages: llmMessages,
                max_tokens: 700,
                temperature: 0.3,
              },
            }
          );
          if (edgeRes && edgeRes.status === 200 && edgeRes.data) {
            const d = edgeRes.data;
            const txt = String(
              (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) ||
              d.reply || d.content || ""
            ).trim();
            if (txt) {
              rawOut = txt;
              usedModel = `sovereign:${String(d.model || "aitherzeal-35b")}`;
              break;
            }
          }
        } catch {}
      }

      // 2b. Optional Sovereign Gateway / AWZEAL_EDGE_URL fallback
      if (!rawOut && env && (env.AWZEAL_EDGE_URL || env.AITHER_PLATFORM_KEY)) {
        const gwUrl = env.AWZEAL_EDGE_URL
          ? String(env.AWZEAL_EDGE_URL).replace(/\/$/, "")
          : String(env.GATEWAY_ORIGIN || "https://mcp.aitherium.com").replace(/\/$/, "");
        try {
          const hdrs = { "content-type": "application/json", accept: "application/json", "X-Priority": "critical" };
          if (env.AITHER_PLATFORM_KEY) hdrs.authorization = `Bearer ${String(env.AITHER_PLATFORM_KEY).trim()}`;
          const gwRes = await fetch(`${gwUrl}/v1/chat/completions`, {
            method: "POST",
            headers: hdrs,
            body: JSON.stringify({
              model: env.AWZEAL_EDGE_MODEL || env.OPENAW_SOVEREIGN_MODEL || "aitherzeal-35b",
              messages: llmMessages,
              max_tokens: 700,
              temperature: 0.3,
            }),
            signal: AbortSignal.timeout(18000),
          });
          if (gwRes && gwRes.ok) {
            const d = await gwRes.json().catch(() => null);
            const txt = String((d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || "").trim();
            if (txt) {
              rawOut = txt;
              usedModel = "sovereign:gateway";
              break;
            }
          }
        } catch {}
      }

      // 2c. Overflow / last-resort fallback to Cloudflare Workers AI small models
      if (!rawOut && !parsed && env && env.AI && typeof env.AI.run === "function") {
        const models = ["@cf/meta/llama-3.2-3b-instruct", "@cf/meta/llama-3.1-8b-instruct"];
        for (const model of models) {
          try {
            const aiRes = await env.AI.run(model, {
              messages: llmMessages,
              max_tokens: 700,
              temperature: 0.3,
            });
            const respVal = aiRes && aiRes.response !== undefined
              ? aiRes.response
              : (aiRes && aiRes.choices && aiRes.choices[0] && aiRes.choices[0].message && aiRes.choices[0].message.content);
            if (respVal && typeof respVal === "object") {
              parsed = respVal;
              rawOut = JSON.stringify(respVal);
              usedModel = `cf-overflow:${model}`;
              break;
            }
            const txt = String(respVal || "").trim();
            if (txt) {
              rawOut = txt;
              usedModel = `cf-overflow:${model}`;
              break;
            }
          } catch {}
        }
        if (rawOut || parsed) break;
      }
    }

    // 2d. Read-only Home context fallback if upstream LLM is offline and the user asked specifically about open tasks or a Home page
    if (!rawOut && !parsed && !isDeferredPull && canUseHomeTools && hop === 0) {
      const lowQ = currentText.toLowerCase();
      if (/\b(?:open\s+tasks?|what\s+tasks?|list\s+tasks?|to-?do\s+list|what\s+needs?\s+(?:to\s+be\s+done|doing))\b/i.test(lowQ)) {
        const summary = openTasks.length
          ? `Open tasks in ${wctx.project.name} (${openTasks.length}):\n` + openTasks.map((t) => `- ${t.title} [${t.status}${t.assignee_login ? `, @${t.assignee_login}` : ""}${t.due_date ? `, due ${t.due_date}` : ""}]`).join("\n")
          : `There are currently no open tasks in ${wctx.project.name}.`;
        usedModel = "openaw:home-context";
        parsed = { response: summary, actions: [], next_handoff: null };
        rawOut = JSON.stringify(parsed);
      } else if (/\b(?:shopping\s+list|grocery\s+list|pages|docs)\b/i.test(lowQ) && /\b(?:what|show|list|read|see|on\s+the)\b/i.test(lowQ)) {
        const targetDoc = wsDocs.find((d) => /shopping|grocer/i.test(`${d.title} ${d.slug}`)) || wsDocs[0] || null;
        const summary = targetDoc
          ? `${targetDoc.title} (v${targetDoc.version || 1}) in ${wctx.project.name}:\n${targetDoc.excerpt || "(empty page)"}`
          : `There are no shared pages in ${wctx.project.name} yet.`;
        usedModel = "openaw:home-context";
        parsed = { response: summary, actions: [], next_handoff: null };
        rawOut = JSON.stringify(parsed);
      }
    }

    // 3. Explicit failure on exhausted retries / empty completion — NEVER silently return empty "Completed step."
    if (!rawOut && !parsed && !isDeferredPull) {
      const failNow = nowIso();
      const failEv = `a2a_error:upstream_timeout_after_${attempts}_attempts`.slice(0, 380);
      await run(
        env,
        "UPDATE workspace_a2a_tasks SET status = 'failed', output_text = '', evidence = ?, updated_at = ? WHERE id = ? AND workspace_id = ?",
        failEv, failNow, taskRow.id, wsId
      );
      const failedRow = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskRow.id);
      const failChain = [serializeA2ATaskRow(failedRow || { ...taskRow, status: "failed", output_text: "", evidence: failEv })];
      failChain.failed = true;
      failChain.attempts = attempts;
      failChain.actions_executed = [];
      failChain.error = {
        code: "assistant_temporarily_unavailable",
        message: "The assistant did not return a reply in time (retried once). Please try again.",
        retryable: true,
      };
      return failChain;
    }

    if (isDeferredPull) {
      const now = nowIso();
      const evStr = `a2a_external_pull:waiting:@${targetHandle}`.slice(0, 380);
      await run(
        env,
        "UPDATE workspace_a2a_tasks SET status = 'working', output_text = ?, evidence = ?, updated_at = ? WHERE id = ? AND workspace_id = ?",
        rawOut, evStr, now, taskRow.id, wsId
      );
      const waitingRow = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskRow.id);
      return [serializeA2ATaskRow(waitingRow)];
    }

    if (!parsed) {
      try {
        const m = rawOut.match(/\{[\s\S]*\}/);
        if (m) parsed = JSON.parse(m[0]);
      } catch {}
    }

    // Execute any LLM-proposed Home actions if no direct deterministic action already ran
    if (canUseHomeTools && !actionsExecuted.length && parsed && Array.isArray(parsed.actions) && parsed.actions.length) {
      for (const act of parsed.actions.slice(0, 3)) {
        const execRes = await executeHomeAction(act, { wsDocs, wsTasks });
        if (execRes) actionsExecuted.push(execRes);
      }
    }

    let outputText = String((parsed && (parsed.response || parsed.output || parsed.summary)) || rawOut).trim().slice(0, 4000);
    if (actionsExecuted.length && !actionsExecuted.every((a) => outputText.toLowerCase().includes(String(a.title || "").toLowerCase()))) {
      const actionNotes = actionsExecuted.map((a) => a.summary).filter(Boolean).join(" ");
      outputText = outputText ? `${outputText}\n\n${actionNotes}`.slice(0, 4000) : actionNotes.slice(0, 4000);
    }
    if (!outputText) {
      const failNow = nowIso();
      const failEv = `a2a_error:empty_completion_after_${attempts}_attempts`.slice(0, 380);
      await run(
        env,
        "UPDATE workspace_a2a_tasks SET status = 'failed', output_text = '', evidence = ?, updated_at = ? WHERE id = ? AND workspace_id = ?",
        failEv, failNow, taskRow.id, wsId
      );
      const failedRow = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskRow.id);
      const failChain = [serializeA2ATaskRow(failedRow || { ...taskRow, status: "failed", output_text: "", evidence: failEv })];
      failChain.failed = true;
      failChain.attempts = attempts;
      failChain.actions_executed = actionsExecuted;
      failChain.error = {
        code: "assistant_empty_reply",
        message: "The assistant returned an empty reply after retrying. Please try again.",
        retryable: true,
      };
      return failChain;
    }

    const nextHandoff = canHandoff && parsed && parsed.next_handoff && typeof parsed.next_handoff === "object" ? parsed.next_handoff : null;
    const now = nowIso();
    const evidence = `a2a_live:${usedModel}:${taskRow.id}`.slice(0, 380);

    const execStmts = [
      env.DB.prepare("UPDATE workspace_a2a_tasks SET status = 'completed', output_text = ?, evidence = ?, updated_at = ? WHERE id = ? AND workspace_id = ?")
        .bind(outputText, evidence, now, taskRow.id, wsId),
    ];
    if (shouldProjectA2AToSharedGraph(taskRow, wctx)) {
      execStmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, ?, ?, ?, 'COMPLETED_A2A', 1.4, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3, evidence = excluded.evidence`
        ).bind(newId("ge"), wsId, taskRow.swarm_id || "", `twin:${taskRow.to_agent}`, `twin:${taskRow.from_agent}`, evidence.slice(0, 200), now),
        env.DB.prepare(
          `INSERT INTO workspace_neurons
           (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
           VALUES (?, ?, 'ops', ?, 0.88, 1, 1, 0, ?, ?, 0, ?)
           ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
             activation = MIN(1.0, activation + 0.18),
             fire_count = fire_count + 1,
             positive_signals = positive_signals + 1,
             last_summary = excluded.last_summary,
             last_evidence = excluded.last_evidence,
             updated_at = excluded.updated_at`
        ).bind(newId("neu"), wsId, `a2a:${taskRow.to_agent}`, `${taskRow.title}: ${outputText.slice(0, 140)}`, evidence, now)
      );
    }
    await env.DB.batch(execStmts);

    const updated = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskRow.id);
    const serialized = serializeA2ATaskRow(updated);
    if (actionsExecuted.length) serialized.actions_executed = actionsExecuted;
    const chain = [serialized];
    chain.actions_executed = actionsExecuted;
    chain.attempts = Math.max(1, attempts);

    if (nextHandoff && nextHandoff.to_agent && nextHandoff.title) {
      const nextTo = normalizeTwinHandle(nextHandoff.to_agent);
      const validPeer = peers.find((p) => normalizeTwinHandle(p.handle) === nextTo);
      if (validPeer && !visited.has(nextTo)) {
        const childId = newId("a2a");
        const childTitle = String(nextHandoff.title).trim().slice(0, 160);
        const childInput = String(nextHandoff.input_text || outputText).trim().slice(0, 4000);
        const childNow = nowIso();
        const childThreadId = String(taskRow.thread_id || "");
        const childIsPrivate = Number(taskRow.is_private || 0);
        const childStmts = [
          env.DB.prepare(
            `INSERT INTO workspace_a2a_tasks
             (id, workspace_id, swarm_id, from_agent, from_owner_login, to_agent, title, input_text, brain_context_json, status, output_text, evidence, thread_id, is_private, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', '', '', ?, ?, ?, ?)`
          ).bind(childId, wsId, taskRow.swarm_id || "", targetHandle, taskRow.from_owner_login || (wctx.user && (wctx.user.login || wctx.user.id)) || "", nextTo, childTitle, childInput, taskRow.brain_context_json || "{}", childThreadId, childIsPrivate, childNow, childNow),
        ];
        if (shouldProjectA2AToSharedGraph({ swarm_id: taskRow.swarm_id, is_private: childIsPrivate }, wctx)) {
          childStmts.push(
            env.DB.prepare(
              `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
               VALUES (?, ?, ?, ?, ?, 'DELEGATES_A2A', 1.3, ?, ?)
               ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3, evidence = excluded.evidence`
            ).bind(newId("ge"), wsId, taskRow.swarm_id || "", `twin:${targetHandle}`, `twin:${nextTo}`, `${childId}: ${childTitle}`.slice(0, 200), childNow)
          );
        }
        await env.DB.batch(childStmts);
        const childRow = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", childId);
        if (childRow) {
          const rest = await runA2ATwinExecution(childRow, { allowChain, maxHops, hop: hop + 1, visited, postToFeed: false });
          chain.push(...rest);
        }
      }
    }

    if (postToFeed && hop === 0 && Number(taskRow.is_private || 0) !== 1) {
      try {
        const updCh = await one(env, "SELECT id FROM channels WHERE project_id = ? AND slug = 'updates' LIMIT 1", wctx.project.id);
        if (updCh && updCh.id) {
          const hopsLabel = chain.map((c) => `@${c.from_agent} → @${c.to_agent}`).join(" ⇒ ");
          const feedBody = chain.map((c, idx) => `### Step ${idx + 1}: @${c.from_agent} → @${c.to_agent} — ${c.title}\n${c.output_text}`).join("\n\n").slice(0, 3800);
          await run(
            env,
            `INSERT INTO posts (id, project_id, channel_id, author_id, title, body, kind, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'update', ?)`,
            newId("p"), wctx.project.id, updCh.id, wctx.user.id,
            `[A2A] ${taskRow.title} (${hopsLabel})`.slice(0, 140),
            feedBody,
            nowIso()
          );
        }
      } catch {}
    }

    return chain;
  }

  // ----- GET/POST/DELETE /api/workspaces/:slug/a2a/tasks -----
  if (mA2ATasksRoot && method === "GET") {
    // Lock A2A task transcripts & delegations to authenticated workspace members (or scoped twin token),
    // and strictly isolate tasks per caller in public/shared workspaces (e.g. w/openaw) or private Assistant chats.
    if (!twinAuthConn) {
      const authErr = requireMember();
      if (authErr) return authErr;
    }
    const rowsRaw = await all(env, "SELECT * FROM workspace_a2a_tasks WHERE workspace_id = ? ORDER BY updated_at DESC LIMIT 200", wsId);
    const callerTwins = twinAuthConn ? null : await loadCallerTwinHandles(env, all, wsId, wctx.user);
    const rows = rowsRaw.filter((r) => isA2ATaskVisibleToCaller(r, wctx, twinAuthConn, callerTwins)).slice(0, 50);
    return json({ ok: true, workspace_slug: wctx.project.slug, tasks: rows.map(serializeA2ATaskRow) }, 200, { "cache-control": "private, no-store" });
  }
  if (mA2ATasksRoot && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const threadIdFilter = String(url.searchParams.get("thread_id") || "").trim().slice(0, 96);
    const allMine = url.searchParams.get("all_mine") === "1";
    const ownerLogin = String(wctx.user.login || wctx.user.id || "").trim();
    if (!threadIdFilter && !allMine) return errorResponse(400, "thread_id_required", "Provide thread_id (or all_mine=1) to delete associated A2A tasks.");
    const res = allMine
      ? await env.DB.prepare(
          "DELETE FROM workspace_a2a_tasks WHERE workspace_id = ? AND (LOWER(from_owner_login) = LOWER(?) OR from_owner_login = ?)"
        ).bind(wsId, ownerLogin, String(wctx.user.id || "")).run()
      : await env.DB.prepare(
          "DELETE FROM workspace_a2a_tasks WHERE workspace_id = ? AND thread_id = ? AND (LOWER(from_owner_login) = LOWER(?) OR from_owner_login = ?)"
        ).bind(wsId, threadIdFilter, ownerLogin, String(wctx.user.id || "")).run();
    return json({ ok: true, deleted: Number((res && res.meta && res.meta.changes) || 0), thread_id: threadIdFilter || null });
  }
  if (mA2ATasksRoot && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const toAgent = normalizeTwinHandle(body.to_agent);
    const title = String(body.title || "").trim().slice(0, 160);
    if (!toAgent || !title) return errorResponse(422, "a2a_fields_required", "Target agent handle (to_agent) and task title are required.");
    const callerLogin = String(wctx.user.login || wctx.user.id || "member").trim();
    const callerBaseHandle = normalizeTwinHandle(`${callerLogin}-twin`) || normalizeTwinHandle(callerLogin) || "member-twin";
    const requestedFrom = normalizeTwinHandle(body.from_agent || "");
    const callerIsAdmin = Boolean(deps.isSiteAdmin && deps.isSiteAdmin(wctx.user, env));
    const fromAgent = requestedFrom && (callerIsAdmin || requestedFrom.startsWith(normalizeTwinHandle(callerLogin)))
      ? requestedFrom
      : callerBaseHandle;
    const rawInputText = String(body.input_text || "").trim().slice(0, 4000);
    const historyArr = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const historyPrefix = historyArr.length
      ? "Earlier messages in this conversation:\n" + historyArr
          .filter((h) => h && h.content)
          .map((h) => `${h.role === "assistant" ? "Assistant" : "User"}: ${String(h.content).trim().slice(0, 400)}`)
          .join("\n") + "\n\nCurrent request:\n"
      : "";
    const inputText = (historyPrefix + rawInputText).slice(0, 6000);
    const threadId = String(body.thread_id || "").trim().slice(0, 96);
    const swarmId = String(body.swarm_id || "").trim();
    const isPrivateTask = (body.private === true || (isPublicSharedWorkspace(wctx.project) && !swarmId)) ? 1 : 0;
    const shareBrain = body.share_brain_context !== false;
    const autoRun = body.auto_run === true;
    const allowChain = body.allow_chain !== false;
    const postToFeed = body.post_to_feed === true;
    const maxHops = Math.max(0, Math.min(3, Number(body.max_hops ?? 2)));
    const now = nowIso();
    const taskId = newId("a2a");
    let brainCtx = {};
    if (shareBrain) {
      const snap = await fetchCognitiveSnapshot(env, deps, wsId);
      brainCtx = {
        nexus_count: snap.nexus.memory_count,
        top_memories: snap.nexus.memories.slice(0, 3).map((m) => ({ anchor: m.anchor, title: m.title })),
        pain_hotspots: snap.neurons.filter((n) => n.pain_signals > 0).slice(0, 3).map((n) => ({ anchor: n.anchor, pain: n.pain_signals })),
      };
    }
    const stmts = [
      env.DB.prepare(
        `INSERT INTO workspace_a2a_tasks
         (id, workspace_id, swarm_id, from_agent, from_owner_login, to_agent, title, input_text, brain_context_json, status, output_text, evidence, thread_id, is_private, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', '', '', ?, ?, ?, ?)`
      ).bind(taskId, wsId, swarmId, fromAgent, callerLogin, toAgent, title, inputText, JSON.stringify(brainCtx), threadId, isPrivateTask, now, now),
    ];
    if (shouldProjectA2AToSharedGraph({ swarm_id: swarmId, is_private: isPrivateTask }, wctx)) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, ?, ?, ?, 'DELEGATES_A2A', 1.3, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3, evidence = excluded.evidence`
        ).bind(newId("ge"), wsId, swarmId, `twin:${fromAgent}`, `twin:${toAgent}`, `${taskId}: ${title}`.slice(0, 200), now)
      );
    }
    if (swarmId) {
      const sw = await one(env, "SELECT id FROM workspace_swarms WHERE id = ? AND workspace_id = ?", swarmId, wsId);
      if (sw) {
        const mx = await one(env, "SELECT COALESCE(MAX(seq), 0) AS mx FROM workspace_gists WHERE swarm_id = ?", swarmId);
        const seq = Number((mx && mx.mx) || 0) + 1;
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'CLAIM', ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            newId("gst"), swarmId, wsId, seq, `G${seq}`, fromAgent, `a2a:${toAgent}`,
            `[A2A → @${toAgent}] ${title}${inputText ? " — " + inputText.slice(0, 200) : ""}`.slice(0, 580),
            `a2a_task=${taskId}`, JSON.stringify({ a2a_task_id: taskId, from_agent: fromAgent, to_agent: toAgent, title, input_text: inputText }),
            wctx.user.login || wctx.user.id, now
          )
        );
      }
    }
    await env.DB.batch(stmts);
    const created = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskId);
    if (autoRun && created) {
      const chain = await runA2ATwinExecution(created, {
        allowChain,
        maxHops,
        hop: 0,
        visited: new Set([fromAgent]),
        postToFeed,
        rawRequestText: rawInputText || title,
        historyMessages: historyArr,
      });
      if (chain && chain.failed) {
        return json({
          ok: false,
          error: chain.error || { code: "assistant_temporarily_unavailable", message: "The assistant did not return a reply in time. Please try again.", retryable: true },
          task: chain[0],
          chain,
          attempts: chain.attempts || 2,
          actions_executed: chain.actions_executed || [],
        }, 503);
      }
      return json({
        ok: true,
        task: chain[0],
        chain,
        attempts: chain.attempts || 1,
        actions_executed: chain.actions_executed || [],
      }, 201);
    }
    return json({ ok: true, task: serializeA2ATaskRow(created) }, 201);
  }

  // ----- DELETE /api/workspaces/:slug/a2a/tasks/:taskId -----
  if (mA2ATaskOne && !mA2ATaskOne[3] && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const taskId = decodeURIComponent(mA2ATaskOne[2]);
    const existing = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ? AND workspace_id = ?", taskId, wsId);
    if (!existing) return errorResponse(404, "a2a_task_not_found", "A2A task not found.");
    const callerIsAdmin = Boolean(deps.isSiteAdmin && deps.isSiteAdmin(wctx.user, env));
    if (!isA2ATaskOwner(existing, wctx.user) && !callerIsAdmin && (isPublicSharedWorkspace(wctx.project) || !wctx.isLead)) {
      return errorResponse(404, "a2a_task_not_found", "A2A task not found.");
    }
    await env.DB.prepare("DELETE FROM workspace_a2a_tasks WHERE id = ? AND workspace_id = ?").bind(taskId, wsId).run();
    return json({ ok: true, deleted: taskId });
  }

  // ----- PATCH/POST /api/workspaces/:slug/a2a/tasks/:taskId(/respond|/execute) -----
  if (mA2ATaskOne && (method === "PATCH" || method === "POST")) {
    const taskId = decodeURIComponent(mA2ATaskOne[2]);
    const subAction = mA2ATaskOne[3] || "";
    if (!twinAuthConn || subAction !== "respond") {
      const authErr = requireMember();
      if (authErr) return authErr;
    }
    const existing = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ? AND workspace_id = ?", taskId, wsId);
    const callerTwins = twinAuthConn ? null : await loadCallerTwinHandles(env, all, wsId, wctx.user);
    if (!existing || !isA2ATaskVisibleToCaller(existing, wctx, twinAuthConn, callerTwins)) {
      return errorResponse(404, "a2a_task_not_found", "A2A task not found.");
    }
    if (twinAuthConn && normalizeTwinHandle(twinAuthConn.twin_handle) !== normalizeTwinHandle(existing.to_agent)) {
      return errorResponse(403, "twin_token_mismatch", `This Twin Token is scoped to @${twinAuthConn.twin_handle} and cannot respond for @${existing.to_agent}.`);
    }
    let body = {};
    try { body = await req.json(); } catch {}
    if (subAction === "execute") {
      const chain = await runA2ATwinExecution(existing, {
        allowChain: body.allow_chain !== false,
        maxHops: Math.max(0, Math.min(3, Number(body.max_hops ?? 2))),
        hop: 0,
        visited: new Set([normalizeTwinHandle(existing.from_agent)]),
        postToFeed: body.post_to_feed === true,
        rawRequestText: String(existing.title || existing.input_text || ""),
      });
      if (chain && chain.failed) {
        return json({
          ok: false,
          error: chain.error || { code: "assistant_temporarily_unavailable", message: "The assistant did not return a reply in time. Please try again.", retryable: true },
          task: chain[0],
          chain,
          attempts: chain.attempts || 2,
          actions_executed: chain.actions_executed || [],
        }, 503);
      }
      return json({ ok: true, task: chain[0], chain, attempts: chain.attempts || 1, actions_executed: chain.actions_executed || [] });
    }
    const nextStatus = VALID_A2A_STATUSES.has(String(body.status || "").toLowerCase())
      ? String(body.status).toLowerCase()
      : "completed";
    const outputText = String(body.output_text !== undefined ? body.output_text : existing.output_text || "").trim().slice(0, 4000);
    const evidence = String(body.evidence !== undefined ? body.evidence : (existing.evidence || `a2a:${taskId}`)).trim().slice(0, 400);
    const now = nowIso();
    const isFail = nextStatus === "failed";
    const stmts = [
      env.DB.prepare(
        "UPDATE workspace_a2a_tasks SET status = ?, output_text = ?, evidence = ?, updated_at = ? WHERE id = ? AND workspace_id = ?"
      ).bind(nextStatus, outputText, evidence, now, taskId, wsId),
    ];
    if (shouldProjectA2AToSharedGraph(existing, wctx)) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 1.4, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO UPDATE SET weight = weight + 0.3, evidence = excluded.evidence`
        ).bind(newId("ge"), wsId, existing.swarm_id || "", `twin:${existing.to_agent}`, `twin:${existing.from_agent}`, isFail ? "FAILED_A2A" : "COMPLETED_A2A", evidence.slice(0, 200), now),
        env.DB.prepare(
          `INSERT INTO workspace_neurons
           (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
           VALUES (?, ?, 'ops', ?, ?, 1, ?, ?, ?, ?, 0, ?)
           ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
             activation = MAX(0.05, MIN(1.0, activation + ?)),
             fire_count = fire_count + 1,
             positive_signals = positive_signals + ?,
             pain_signals = pain_signals + ?,
             last_summary = excluded.last_summary,
             last_evidence = excluded.last_evidence,
             updated_at = excluded.updated_at`
        ).bind(
          newId("neu"), wsId, `a2a:${existing.to_agent}`, isFail ? 0.3 : 0.85,
          isFail ? 0 : 1, isFail ? 1 : 0, `${existing.title}: ${outputText.slice(0, 140)}`, evidence, now,
          isFail ? -0.25 : 0.2, isFail ? 0 : 1, isFail ? 1 : 0
        )
      );
    }
    if (existing.swarm_id && (nextStatus === "completed" || nextStatus === "failed")) {
      const mx = await one(env, "SELECT COALESCE(MAX(seq), 0) AS mx FROM workspace_gists WHERE swarm_id = ?", existing.swarm_id);
      const seq = Number((mx && mx.mx) || 0) + 1;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          newId("gst"), existing.swarm_id, wsId, seq, `G${seq}`, isFail ? "FAIL" : "RECEIPT", existing.to_agent, `a2a:${existing.to_agent}`,
          `[A2A ${nextStatus.toUpperCase()} @${existing.to_agent}] ${existing.title}${outputText ? " — " + outputText.slice(0, 220) : ""}`.slice(0, 580),
          evidence, JSON.stringify({ a2a_task_id: taskId, status: nextStatus, output_text: outputText, evidence }),
          (wctx.user && (wctx.user.login || wctx.user.id)) || (twinAuthConn && twinAuthConn.owner_login) || existing.to_agent, now
        )
      );
    }
    await env.DB.batch(stmts);
    const updated = await one(env, "SELECT * FROM workspace_a2a_tasks WHERE id = ?", taskId);
    return json({ ok: true, task: serializeA2ATaskRow(updated) });
  }

  // ----- GET/POST /api/workspaces/:slug/brain/connect | bootstrap -----
  if (mBrainConnect && (method === "GET" || method === "POST")) {
    let query = String(url.searchParams.get("q") || "").trim();
    if (method === "POST") {
      const authErr = requireMember();
      if (authErr) return authErr;
      try {
        const b = await req.json();
        if (b && b.query) query = String(b.query).trim().slice(0, 300);
      } catch {}
    }
    const exaStatus = typeof deps.getExaByokStatus === "function"
      ? await deps.getExaByokStatus(wctx.user).catch(() => null)
      : null;
    const bundle = await buildCompanyBrainBundle(env, deps, wctx, (env && env.APP_ORIGIN) || url.origin, { exaStatus, query });
    return json({ ok: true, ...bundle });
  }

  // ----- GET /api/workspaces/:slug/cognitive/overview -----
  if (mCognitive && method === "GET") {
    return json({
      ok: true,
      workspace_slug: wctx.project.slug,
      ...(await fetchCognitiveSnapshot(env, deps, wsId)),
    });
  }

  // ----- POST /api/workspaces/:slug/nexus/memories -----
  if (mNexusRoot && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const title = String(body.title || "").trim().slice(0, 160);
    const content = String(body.content || "").trim().slice(0, 4000);
    if (!title || !content) return errorResponse(422, "memory_required", "Title and content are required.");
    const anchor = String(body.anchor || title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 48)).trim();
    const evidence = String(body.evidence || "workspace-member").trim().slice(0, 300);
    const tags = Array.isArray(body.tags) ? body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8) : ["nexus"];
    const memId = newId("nex");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_nexus_memories
         (id, workspace_id, swarm_id, gist_label, anchor, title, content, evidence, source_kind, confidence, tags_json, recall_hits, created_by, created_at, updated_at)
         VALUES (?, ?, '', '', ?, ?, ?, ?, 'manual', 0.9, ?, 0, ?, ?, ?)`
      ).bind(memId, wsId, anchor, title, content, evidence, JSON.stringify(tags), actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
         VALUES (?, ?, ?, 'memory', ?, '{}', 1.2, ?)
         ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`
      ).bind(newId("gn"), wsId, `nexus:${memId}`, title.slice(0, 80), now),
      env.DB.prepare(
        `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
         VALUES (?, ?, '', ?, ?, 'INDEXED_IN', 1.0, ?, ?)
         ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
      ).bind(newId("ge"), wsId, `nexus:${memId}`, `anchor:${anchor.toLowerCase()}`, evidence, now),
    ]);
    const row = await one(env, "SELECT * FROM workspace_nexus_memories WHERE id = ?", memId);
    return json({ ok: true, memory: row }, 201);
  }

  // ----- DELETE /api/workspaces/:slug/nexus/memories/:memId -----
  if (mNexusOne && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const memId = decodeURIComponent(mNexusOne[2]);
    const existing = await one(env, "SELECT id FROM workspace_nexus_memories WHERE id = ? AND workspace_id = ?", memId, wsId);
    if (!existing) return errorResponse(404, "memory_not_found", "AitherNexus memory not found.");
    await run(env, "DELETE FROM workspace_nexus_memories WHERE id = ? AND workspace_id = ?", memId, wsId);
    return json({ ok: true, deleted: memId });
  }

  // ----- PUT /api/workspaces/:slug/compute/policy -----
  if (mPolicy && method === "PUT") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const current = await getOrDefaultPolicy(env, deps, wsId);
    const privacyMode = VALID_PRIVACY_MODES.has(String(body.privacy_mode || ""))
      ? String(body.privacy_mode)
      : current.privacy_mode;
    // N41 fail-closed privacy invariant: strict_local ALWAYS forces allow_web_search = 0 & max_swarm_budget_usd = 0
    const allowWebSearch = privacyMode === "strict_local"
      ? 0
      : (body.allow_web_search !== undefined ? (body.allow_web_search ? 1 : 0) : (current.allow_web_search ? 1 : 0));
    const maxBudget = privacyMode === "strict_local"
      ? 0.0
      : Math.max(0, Math.min(500, Number(body.max_swarm_budget_usd ?? current.max_swarm_budget_usd)));
    const defaultKv = VALID_KV_QUANTS.has(String(body.default_kv_quant || ""))
      ? String(body.default_kv_quant)
      : current.default_kv_quant;
    const adaptiveN = body.adaptive_n_enabled !== undefined ? (body.adaptive_n_enabled ? 1 : 0) : (current.adaptive_n_enabled ? 1 : 0);
    const evGate = body.evidence_gate_enabled !== undefined ? (body.evidence_gate_enabled ? 1 : 0) : (current.evidence_gate_enabled ? 1 : 0);
    const now = nowIso();

    await run(
      env,
      `INSERT INTO workspace_compute_policy
       (workspace_id, privacy_mode, allow_web_search, max_swarm_budget_usd, default_kv_quant, adaptive_n_enabled, evidence_gate_enabled, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id) DO UPDATE SET
         privacy_mode = excluded.privacy_mode,
         allow_web_search = excluded.allow_web_search,
         max_swarm_budget_usd = excluded.max_swarm_budget_usd,
         default_kv_quant = excluded.default_kv_quant,
         adaptive_n_enabled = excluded.adaptive_n_enabled,
         evidence_gate_enabled = excluded.evidence_gate_enabled,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at`,
      wsId, privacyMode, allowWebSearch, maxBudget, defaultKv, adaptiveN, evGate,
      wctx.user.login || wctx.user.id, now
    );
    return json({ ok: true, compute_policy: await getOrDefaultPolicy(env, deps, wsId) });
  }

  // ----- POST /api/workspaces/:slug/nodes/pair -----
  if (mPair && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const code = makePairCode();
    const now = nowIso();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await run(
      env,
      `INSERT INTO workspace_node_pairings (code, workspace_id, workspace_slug, created_by, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      code, wsId, wctx.project.slug, wctx.user.login || wctx.user.id, expiresAt, now
    );
    return json({
      ok: true,
      pairing: {
        ...buildPairingInstructions(code, wctx.project.slug),
        expires_at: expiresAt,
      },
    }, 201);
  }

  // ----- POST /api/workspaces/:slug/nodes/register -----
  if (mNodeReg && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const ramMb = Math.max(0, Math.min(2097152, Math.round(Number(body.ram_mb || 16384))));
    const vramMb = Math.max(0, Math.min(2097152, Math.round(Number(body.vram_mb || 0))));
    const rec = recommendLocalModelForHardware(ramMb, vramMb);
    const nodeName = String(body.node_name || body.hostname || "my-workstation").trim().slice(0, 80);
    if (!nodeName) return errorResponse(422, "invalid_node_name", "Node name is required.");
    const osName = String(body.os || "windows").trim().slice(0, 32);
    const arch = String(body.arch || "x86_64").trim().slice(0, 24);
    const gpuName = String(body.gpu_name || (vramMb ? "NVIDIA GPU" : "CPU-only")).trim().slice(0, 80);
    const activeModel = String(body.active_model || rec.model).trim().slice(0, 80);
    const engine = String(body.engine || rec.engine).trim().slice(0, 40);
    const kvQuant = VALID_KV_QUANTS.has(String(body.kv_quant || "").toLowerCase())
      ? String(body.kv_quant).toLowerCase()
      : "fp16";
    const now = nowIso();
    const existingId = String(body.node_id || "").trim();
    if (existingId) {
      const existing = await one(env, "SELECT id FROM workspace_nodes WHERE id = ? AND workspace_id = ?", existingId, wsId);
      if (existing) {
        await run(
          env,
          `UPDATE workspace_nodes
           SET node_name = ?, os = ?, arch = ?, ram_mb = ?, vram_mb = ?, gpu_name = ?, active_model = ?, engine = ?, kv_quant = ?, status = 'online', last_heartbeat_at = ?
           WHERE id = ? AND workspace_id = ?`,
          nodeName, osName, arch, ramMb, vramMb, gpuName, activeModel, engine, kvQuant, now, existingId, wsId
        );
        const updated = await one(env, "SELECT * FROM workspace_nodes WHERE id = ?", existingId);
        return json({ ok: true, node: updated, recommended: rec });
      }
    }
    const nodeId = newId("node");
    await run(
      env,
      `INSERT INTO workspace_nodes
       (id, workspace_id, node_name, os, arch, ram_mb, vram_mb, gpu_name, active_model, engine, kv_quant, status, last_heartbeat_at, paired_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', ?, ?, ?)`,
      nodeId, wsId, nodeName, osName, arch, ramMb, vramMb, gpuName, activeModel, engine, kvQuant, now,
      wctx.user.login || wctx.user.id, now
    );
    const created = await one(env, "SELECT * FROM workspace_nodes WHERE id = ?", nodeId);
    return json({ ok: true, node: created, recommended: rec }, 201);
  }

  // ----- DELETE /api/workspaces/:slug/nodes/:nodeId -----
  if (mNodeDel && method === "DELETE") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const nodeId = decodeURIComponent(mNodeDel[2]);
    const existing = await one(env, "SELECT id FROM workspace_nodes WHERE id = ? AND workspace_id = ?", nodeId, wsId);
    if (!existing) return errorResponse(404, "node_not_found", "Node not found in this Workspace.");
    await run(env, "DELETE FROM workspace_nodes WHERE id = ? AND workspace_id = ?", nodeId, wsId);
    return json({ ok: true, deleted: nodeId });
  }

  // ----- POST /api/workspaces/:slug/swarms -----
  if (mSwarmsRoot && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const policy = await getOrDefaultPolicy(env, deps, wsId);
    const tplId = VALID_TEMPLATE_IDS.has(String(body.template_id || "custom"))
      ? String(body.template_id || "custom")
      : "custom";
    const tpl = SWARM_TEMPLATES.find((t) => t.id === tplId) || null;
    const goal = String(body.goal || (tpl && tpl.default_goal) || "").trim().slice(0, 2000);
    if (!goal) return errorResponse(422, "goal_required", "Swarm goal is required.");
    const title = String(body.title || (tpl && tpl.name) || goal.slice(0, 64)).trim().slice(0, 120);
    const privacyMode = VALID_PRIVACY_MODES.has(String(body.privacy_mode || ""))
      ? String(body.privacy_mode)
      : policy.privacy_mode;
    const budgetUsd = privacyMode === "strict_local"
      ? 0.0
      : Math.max(0, Math.min(500, Number(body.budget_usd ?? policy.max_swarm_budget_usd)));
    const wakeSchedule = String(body.wake_schedule || (tpl && tpl.wake_schedule) || "5:-1,0:2-").trim().slice(0, 64);
    const agents = Array.isArray(body.agents) && body.agents.length
      ? body.agents.map((a) => String(a || "").trim().toLowerCase()).filter(Boolean).slice(0, 12)
      : (tpl ? tpl.agents : ["aither", "demiurge", "lyra"]);
    const swarmId = newId("sw");
    const gistId = newId("gst");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const nodes = await all(env, "SELECT node_name, active_model, kv_quant FROM workspace_nodes WHERE workspace_id = ? AND status = 'online' LIMIT 10", wsId);
    const nodeSummary = nodes.length
      ? nodes.map((n) => `${n.node_name} (${n.active_model} ${n.kv_quant})`).join(", ")
      : "No local PC paired yet (ready for awnode pair)";
    const seedSummary = `Swarm initialized (${privacyMode}, budget=$${budgetUsd.toFixed(2)}, web_search=${privacyMode === "strict_local" ? "locked-off" : policy.allow_web_search ? "allowed" : "off"}). Compute: ${nodeSummary}.`;
    const seedPayload = JSON.stringify({
      goal,
      template_id: tplId,
      privacy_mode: privacyMode,
      budget_usd: budgetUsd,
      wake_schedule: wakeSchedule,
      agents,
      paired_nodes: nodes,
    });
    const rawTokens = Math.max(1200, estimateTokens(goal) * 8 + estimateTokens(seedPayload) * 4);

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_swarms
         (id, workspace_id, project_id, title, goal, template_id, privacy_mode, status, budget_usd, spent_usd, wake_schedule, agents_json, raw_tokens_ingested, rejected_evidence, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'live', ?, 0.0, ?, ?, ?, 0, ?, ?, ?)`
      ).bind(swarmId, wsId, wctx.project.id, title, goal, tplId, privacyMode, budgetUsd, wakeSchedule, JSON.stringify(agents), rawTokens, actor, now, now),
      env.DB.prepare(
        `INSERT INTO workspace_gists
         (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
         VALUES (?, ?, ?, 1, 'G1', 'OBSERVED', 'aither', 'swarm:init', ?, ?, ?, ?, ?)`
      ).bind(gistId, swarmId, wsId, seedSummary, `policy=${privacyMode} nodes=${nodes.length}`, seedPayload, actor, now),
    ]);

    const swRow = await one(env, "SELECT * FROM workspace_swarms WHERE id = ?", swarmId);
    const gRows = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC", swarmId);
    return json({
      ok: true,
      swarm: {
        id: swRow.id,
        title: swRow.title,
        goal: swRow.goal,
        template_id: swRow.template_id,
        privacy_mode: swRow.privacy_mode,
        status: swRow.status,
        budget_usd: Number(swRow.budget_usd || 0),
        spent_usd: 0,
        wake_schedule: swRow.wake_schedule,
        agents,
        created_by: swRow.created_by,
        created_at: swRow.created_at,
        stats: computeGistStats(swRow, gRows),
        gists: gRows.map(serializeGistRow),
      },
    }, 201);
  }

  // ----- POST /api/workspaces/:slug/swarms/from-research -----
  // Materialize an AitherSearch or Deep Research result set directly into a Workspace Swarm Gist Board.
  if (mSwarmFromResearch && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const query = String(body.query || "").trim().slice(0, 500);
    if (!query) return errorResponse(422, "query_required", "Search or research query is required.");
    const sourceKind = String(body.source_kind || "deep_research").trim().toLowerCase();
    const synthesis = String(body.synthesis || body.answer || "").trim();
    const sources = Array.isArray(body.sources) ? body.sources.slice(0, 12) : [];
    const exaRunId = body.exa_run_id ? String(body.exa_run_id).trim().slice(0, 128) : null;
    const billingSource = body.billing_source ? String(body.billing_source).trim().slice(0, 40) : null;
    const structured = body.structured !== undefined ? body.structured : null;
    const policy = await getOrDefaultPolicy(env, deps, wsId);
    const swarmId = newId("sw");
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const kindPrefix = sourceKind === "exa_agent" ? "Exa Agent" : sourceKind === "search" ? "AitherSearch" : "Deep Research";
    const title = String(body.title || `${kindPrefix}: ${query}`).trim().slice(0, 120);
    const agents = ["aither", "lyra", "vera"];
    const stmts = [];
    let seq = 0;
    let rawTokens = Math.max(1600, estimateTokens(synthesis) * 4);

    for (const s of sources) {
      if (!s || typeof s !== "object") continue;
      const srcUrl = String(s.url || "").trim().slice(0, 320);
      const srcTitle = String(s.title || srcUrl || "Source").trim().slice(0, 160);
      const snippet = String(s.snippet || s.text || "").trim().slice(0, 500);
      if (!srcTitle && !snippet) continue;
      seq++;
      let anchor = `src:${seq}`;
      try {
        if (srcUrl) {
          const u = new URL(srcUrl);
          anchor = `${u.hostname}${u.pathname}`.slice(0, 120);
        }
      } catch {}
      const payload = JSON.stringify({ url: srcUrl, title: srcTitle, snippet, query, source_kind: sourceKind });
      rawTokens += Math.max(800, estimateTokens(payload) * 6);
      const obsSummary = `${srcTitle}${snippet ? " — " + snippet.slice(0, 220) : ""}`.slice(0, 580);
      const obsEv = srcUrl || `source[${seq}]`;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'lyra', ?, ?, ?, ?, ?, ?)`
        ).bind(
          newId("gst"), swarmId, wsId, seq, `G${seq}`, anchor,
          obsSummary, obsEv,
          payload, actor, now
        ),
        ...appendCognitiveProjectionStmts(env, newId, now, {
          workspaceId: wsId, swarmId, label: `G${seq}`, kind: "OBSERVED", agent: "lyra",
          anchor, summary: obsSummary, evidence: obsEv,
        })
      );
    }

    if (synthesis || seq === 0) {
      seq++;
      const summaryLine = (synthesis || `Imported ${sourceKind} query: ${query}`).replace(/\s+/g, " ").slice(0, 540);
      const evLine = `${sourceKind}${billingSource ? ` billing=${billingSource}` : ""}${exaRunId ? ` run=${exaRunId}` : ""} sources=${sources.length} query="${query.slice(0, 60)}"`;
      const payload = JSON.stringify({ query, source_kind: sourceKind, exa_run_id: exaRunId, billing_source: billingSource, synthesis, structured, sources });
      rawTokens += Math.max(1200, estimateTokens(payload) * 5);
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'lyra', ?, ?, ?, ?, ?, ?)`
        ).bind(
          newId("gst"), swarmId, wsId, seq, `G${seq}`, `${sourceKind}:dossier`,
          summaryLine, evLine, payload.slice(0, 65536), actor, now
        ),
        ...appendCognitiveProjectionStmts(env, newId, now, {
          workspaceId: wsId, swarmId, label: `G${seq}`, kind: "RECEIPT", agent: "lyra",
          anchor: `${sourceKind}:dossier`, summary: summaryLine, evidence: evLine,
        })
      );
    }

    stmts.unshift(
      env.DB.prepare(
        `INSERT INTO workspace_swarms
         (id, workspace_id, project_id, title, goal, template_id, privacy_mode, status, budget_usd, spent_usd, wake_schedule, agents_json, raw_tokens_ingested, rejected_evidence, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'deep_research', ?, 'live', ?, 0.0, '5:-1,0:2-', ?, ?, 0, ?, ?, ?)`
      ).bind(
        swarmId, wsId, wctx.project.id, title, query, policy.privacy_mode,
        policy.max_swarm_budget_usd, JSON.stringify(agents), rawTokens, actor, now, now
      )
    );
    await env.DB.batch(stmts);
    const swRow = await one(env, "SELECT * FROM workspace_swarms WHERE id = ?", swarmId);
    const gRows = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC", swarmId);
    return json({
      ok: true,
      swarm: {
        id: swRow.id,
        title: swRow.title,
        goal: swRow.goal,
        template_id: swRow.template_id,
        privacy_mode: swRow.privacy_mode,
        status: swRow.status,
        budget_usd: Number(swRow.budget_usd || 0),
        spent_usd: 0,
        wake_schedule: swRow.wake_schedule,
        agents,
        created_by: swRow.created_by,
        created_at: swRow.created_at,
        stats: computeGistStats(swRow, gRows),
        gists: gRows.map(serializeGistRow),
      },
    }, 201);
  }

  // ----- PATCH /api/workspaces/:slug/swarms/:swarmId -----
  if (mSwarmOne && method === "PATCH") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const swarmId = decodeURIComponent(mSwarmOne[2]);
    const sw = await one(env, "SELECT * FROM workspace_swarms WHERE id = ? AND workspace_id = ?", swarmId, wsId);
    if (!sw) return errorResponse(404, "swarm_not_found", "Swarm not found in this Workspace.");
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const nextStatus = VALID_SWARM_STATUSES.has(String(body.status || "")) ? String(body.status) : sw.status;
    const now = nowIso();
    await run(env, "UPDATE workspace_swarms SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?", nextStatus, now, swarmId, wsId);
    return json({ ok: true, id: swarmId, status: nextStatus, updated_at: now });
  }

  // Shared swarm lookup for gist & research endpoints
  const swarmId = decodeURIComponent(match[2]);
  const swarm = await one(env, "SELECT * FROM workspace_swarms WHERE id = ? AND workspace_id = ?", swarmId, wsId);
  if (!swarm) return errorResponse(404, "swarm_not_found", "Swarm not found in this Workspace.");

  // ----- POST /api/workspaces/:slug/swarms/:swarmId/research -----
  // Runs Local Workspace Sweep (strict_local $0), AitherSearch, or Deep Research directly into the Swarm's Gist Board.
  if (mSwarmResearch && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const query = String(body.query || swarm.goal || "").trim().slice(0, 500);
    if (!query) return errorResponse(422, "query_required", "Query is required.");
    const mode = String(body.mode || "workspace").trim().toLowerCase();
    if (!["workspace", "nexus", "graph", "neurons", "search", "deep_research", "exa_agent"].includes(mode)) {
      return errorResponse(422, "invalid_mode", "Mode must be 'workspace', 'nexus', 'graph', 'neurons', 'search', 'deep_research', or 'exa_agent'.");
    }
    const policy = await getOrDefaultPolicy(env, deps, wsId);

    // N41 fail-closed privacy gate: strict_local blocks outbound web search, deep research & Exa Agent!
    const isOutboundWeb = mode === "search" || mode === "deep_research" || mode === "exa_agent";
    if (isOutboundWeb && policy.privacy_mode === "strict_local" && !policy.allow_web_search) {
      return errorResponse(
        403,
        "privacy_mode_strict_local",
        "Workspace is in Strict Local ($0) privacy mode — outbound AitherSearch/Deep Research/Exa Agent is blocked so private workspace queries never leave your environment. Use mode='workspace'|'nexus'|'graph'|'neurons' for local-only intelligence, or switch Policy to Hybrid Burst."
      );
    }

    const maxRow = await one(env, "SELECT COALESCE(MAX(seq), 0) AS mx FROM workspace_gists WHERE swarm_id = ?", swarmId);
    let seq = Number((maxRow && maxRow.mx) || 0);
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const stmts = [];
    const addedLabels = [];
    let rawDelta = 0;

    if (mode === "workspace") {
      const like = `%${query.slice(0, 80)}%`;
      const hits = [];
      try {
        const docs = await all(
          env,
          "SELECT id, slug, title, substr(content_md, 1, 280) AS excerpt FROM workspace_docs WHERE project_id = ? AND (title LIKE ? OR content_md LIKE ?) LIMIT 5",
          wctx.project.id, like, like
        );
        for (const d of docs) {
          hits.push({
            anchor: `doc:${d.slug}`,
            summary: `Doc '${d.title}': ${String(d.excerpt || "").replace(/\s+/g, " ").slice(0, 220)}`,
            evidence: `workspace_docs id=${d.id} slug=${d.slug}`,
            payload: d,
          });
        }
      } catch {}
      try {
        const tasks = await all(
          env,
          "SELECT id, title, status, priority, substr(description, 1, 240) AS excerpt FROM workspace_tasks WHERE project_id = ? AND (title LIKE ? OR description LIKE ?) LIMIT 5",
          wctx.project.id, like, like
        );
        for (const t of tasks) {
          hits.push({
            anchor: `task:${t.id}`,
            summary: `Task [${t.status}/${t.priority}] '${t.title}': ${String(t.excerpt || "").replace(/\s+/g, " ").slice(0, 180)}`,
            evidence: `workspace_tasks id=${t.id} status=${t.status}`,
            payload: t,
          });
        }
      } catch {}
      for (const h of hits.slice(0, 8)) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const payloadJson = JSON.stringify({ mode: "workspace", query, ...h.payload });
        rawDelta += Math.max(600, estimateTokens(payloadJson) * 5);
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'aither', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, h.anchor, h.summary.slice(0, 580), h.evidence, payloadJson, actor, now)
        );
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const summary = hits.length
        ? `Workspace local sweep found ${hits.length} grounded match(es) for '${query}' across Docs & Tasks (zero external egress).`
        : `Workspace local sweep checked Docs & Tasks for '${query}' — 0 matches found (zero external egress).`;
      const rPayload = JSON.stringify({ mode: "workspace", query, match_count: hits.length, matches: hits.map((h) => h.anchor) });
      rawDelta += 800;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'aither', 'workspace:search', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, summary, `local_d1 matches=${hits.length} egress=0`, rPayload, actor, now)
      );
    } else if (mode === "nexus") {
      // AitherNexus Workspace Memory recall ($0 local D1 + optional /api/recall in hybrid_burst)
      const like = `%${query.slice(0, 80)}%`;
      const mems = await all(
        env,
        "SELECT * FROM workspace_nexus_memories WHERE workspace_id = ? AND (title LIKE ? OR content LIKE ? OR anchor LIKE ? OR tags_json LIKE ?) ORDER BY confidence DESC, updated_at DESC LIMIT 6",
        wsId, like, like, like, like
      );
      for (const m of mems) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const pJson = JSON.stringify({ mode: "nexus", memory_id: m.id, title: m.title, content: m.content, evidence: m.evidence, confidence: m.confidence });
        rawDelta += Math.max(700, estimateTokens(pJson) * 5);
        stmts.push(
          env.DB.prepare("UPDATE workspace_nexus_memories SET recall_hits = recall_hits + 1 WHERE id = ?").bind(m.id),
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'aither', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, m.anchor || `nexus:${m.id}`, `[AitherNexus] ${m.title}: ${String(m.content).slice(0, 220)}`.slice(0, 580), m.evidence || `nexus:${m.id}`, pJson, actor, now),
          ...appendCognitiveProjectionStmts(env, newId, now, {
            workspaceId: wsId, swarmId, label: lbl, kind: "OBSERVED", agent: "aither",
            anchor: m.anchor || `nexus:${m.id}`, summary: m.title, evidence: m.evidence || `nexus:${m.id}`,
          })
        );
      }
      let extraRecall = 0;
      if (policy.privacy_mode !== "strict_local" && typeof deps.runOpenAwRecall === "function") {
        const rec = await deps.runOpenAwRecall(query, 3).catch(() => null);
        for (const h of ((rec && rec.hits) || []).slice(0, 3)) {
          seq++;
          extraRecall++;
          const lbl = `G${seq}`;
          addedLabels.push(lbl);
          const pJson = JSON.stringify({ mode: "nexus_recall", query, hit: h });
          rawDelta += 800;
          stmts.push(
            env.DB.prepare(
              `INSERT INTO workspace_gists
               (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
               VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'lyra', 'nexus:recall', ?, ?, ?, ?, ?)`
            ).bind(newId("gst"), swarmId, wsId, seq, lbl, `[Recall] ${String(h.query || h.title || query).slice(0, 240)}`, `openaw_recall kind=${h.kind || "cache"}`, pJson, actor, now)
          );
        }
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const rSum = `AitherNexus recalled ${mems.length} workspace memory record(s)${extraRecall ? ` + ${extraRecall} indexed recall hit(s)` : ""} for '${query}'.`;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'aither', 'nexus:recall', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, rSum, `aithernexus memories=${mems.length} extra_recall=${extraRecall}`, JSON.stringify({ mode: "nexus", query, count: mems.length + extraRecall }), actor, now)
      );
    } else if (mode === "graph") {
      // AitherGraph 1-to-2-hop neighborhood traversal ($0 local D1)
      const like = `%${query.slice(0, 80)}%`;
      const seedNodes = await all(
        env,
        "SELECT node_key, node_type, label, weight FROM workspace_graph_nodes WHERE workspace_id = ? AND (LOWER(node_key) LIKE LOWER(?) OR LOWER(label) LIKE LOWER(?)) ORDER BY weight DESC LIMIT 6",
        wsId, like, like
      );
      const keys = seedNodes.map((n) => n.node_key);
      let edges = [];
      if (keys.length) {
        const allEdges = await all(env, "SELECT * FROM workspace_graph_edges WHERE workspace_id = ? ORDER BY weight DESC, created_at DESC LIMIT 120", wsId);
        const keySet = new Set(keys);
        edges = allEdges.filter((e) => keySet.has(e.src_key) || keySet.has(e.dst_key)).slice(0, 10);
      }
      for (const e of edges.slice(0, 6)) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const pJson = JSON.stringify({ mode: "graph", query, edge: e });
        rawDelta += 700;
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'atlas', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, e.dst_key.slice(0, 120), `[AitherGraph] ${e.src_key} —[${e.relation}]→ ${e.dst_key}`, e.evidence || `aithergraph weight=${e.weight}`, pJson, actor, now)
        );
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const gSum = `AitherGraph traversed ${seedNodes.length} seed node(s) and ${edges.length} connected edge(s) for '${query}'.`;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'atlas', 'aithergraph:traversal', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, gSum, `aithergraph nodes=${seedNodes.length} edges=${edges.length}`, JSON.stringify({ mode: "graph", query, seed_nodes: seedNodes, edges }), actor, now)
      );
    } else if (mode === "neurons") {
      // AitherNeurons parallel micro-probe firing ($0 local D1)
      const like = `%${query.slice(0, 80)}%`;
      const hotNeurons = await all(
        env,
        "SELECT * FROM workspace_neurons WHERE workspace_id = ? AND (LOWER(anchor) LIKE LOWER(?) OR LOWER(last_summary) LIKE LOWER(?) OR LOWER(neuron_type) LIKE LOWER(?) OR pain_signals > 0) ORDER BY (pain_signals * 0.4 + activation) DESC LIMIT 6",
        wsId, like, like, like
      );
      for (const n of hotNeurons) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const pJson = JSON.stringify({ mode: "neurons", neuron: n });
        rawDelta += 650;
        const tone = n.pain_signals > 0 ? `PAIN(${n.pain_signals})` : `ACT(${Number(n.activation).toFixed(2)})`;
        stmts.push(
          env.DB.prepare("UPDATE workspace_neurons SET fire_count = fire_count + 1, updated_at = ? WHERE id = ?").bind(now, n.id),
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'aither', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, n.anchor, `[AitherNeuron:${n.neuron_type} ${tone}] ${n.last_summary || n.anchor}`.slice(0, 580), n.last_evidence || `neuron fires=${n.fire_count + 1}`, pJson, actor, now)
        );
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const nSum = `AitherNeurons fired ${hotNeurons.length} active synaptic probe(s) for '${query}' (prioritizing high-activation & contested anchors).`;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'aither', 'aitherneurons:pulse', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, nSum, `aitherneurons fired=${hotNeurons.length}`, JSON.stringify({ mode: "neurons", query, neurons: hotNeurons }), actor, now)
      );
    } else if (mode === "search") {
      const fn = deps.runPublicSearch;
      if (typeof fn !== "function") {
        return errorResponse(503, "search_unavailable", "AitherSearch upstream is not configured on this worker.");
      }
      const sr = await fn(query, { max_results: 6, synthesize: true });
      if (!sr || sr.ok === false) {
        return errorResponse(502, "search_failed", (sr && sr.error) || "AitherSearch returned an error.");
      }
      const results = Array.isArray(sr.results) ? sr.results.slice(0, 6) : [];
      for (const item of results) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const itemUrl = String(item.url || "").trim().slice(0, 320);
        let anchor = `web:${seq}`;
        try { if (itemUrl) { const u = new URL(itemUrl); anchor = `${u.hostname}${u.pathname}`.slice(0, 120); } } catch {}
        const title = String(item.title || itemUrl || "Result").trim().slice(0, 160);
        const snip = String(item.snippet || item.content || "").trim().slice(0, 260);
        const payloadJson = JSON.stringify({ mode: "search", query, url: itemUrl, title, snippet: snip });
        rawDelta += Math.max(900, estimateTokens(payloadJson) * 6);
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'lyra', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, anchor, `${title}${snip ? " — " + snip : ""}`.slice(0, 580), itemUrl || `aithersearch[${seq}]`, payloadJson, actor, now)
        );
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const ans = String(sr.answer || `AitherSearch gathered ${results.length} cited source(s) for '${query}'.`).replace(/\s+/g, " ").slice(0, 560);
      const rPayload = JSON.stringify({ mode: "search", query, answer: sr.answer || "", results });
      rawDelta += Math.max(1200, estimateTokens(rPayload) * 5);
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'lyra', 'aithersearch:summary', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, ans, `aithersearch results=${results.length} provider=${sr.provider || "aithersearch"}`, rPayload.slice(0, 65536), actor, now),
        ...appendCognitiveProjectionStmts(env, newId, now, {
          workspaceId: wsId, swarmId, label: rLbl, kind: "RECEIPT", agent: "lyra",
          anchor: "aithersearch:summary", summary: ans, evidence: `aithersearch results=${results.length}`,
        })
      );
    } else if (mode === "exa_agent") {
      // Exa Agent / Grounded Semantic Search (uses caller's Exa BYOK key with ZDR or platform key)
      const fn = deps.runExaResearch;
      if (typeof fn !== "function") {
        return errorResponse(503, "exa_unavailable", "Exa Agent upstream is not configured on this worker.");
      }
      const effort = ["auto", "low", "high", "ultra"].includes(String(body.effort || "").toLowerCase())
        ? String(body.effort).toLowerCase()
        : "auto";
      const exa = await fn(query, { effort, user: wctx.user, req });
      if (!exa || exa.ok === false) {
        return errorResponse(exa && exa.status === 503 ? 503 : 502, "exa_failed", (exa && exa.error) || "Exa Agent returned an error.");
      }
      const sources = Array.isArray(exa.sources) ? exa.sources.slice(0, 8) : [];
      for (const s of sources) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const sUrl = String(s.url || "").trim().slice(0, 320);
        let anchor = `exa:${seq}`;
        try { if (sUrl) { const u = new URL(sUrl); anchor = `${u.hostname}${u.pathname}`.slice(0, 120); } } catch {}
        const title = String(s.title || sUrl || "Exa Source").trim().slice(0, 160);
        const snip = String(s.snippet || s.text || "").trim().slice(0, 260);
        const obsSum = `[Exa] ${title}${snip ? " — " + snip : ""}`.slice(0, 580);
        const obsEv = sUrl || `exa_grounding[${seq}]`;
        const payloadJson = JSON.stringify({ mode: "exa_agent", billing_source: exa.billing_source || "platform", query, url: sUrl, title, snippet: snip });
        rawDelta += Math.max(1200, estimateTokens(payloadJson) * 6);
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'lyra', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, anchor, obsSum, obsEv, payloadJson, actor, now),
          ...appendCognitiveProjectionStmts(env, newId, now, {
            workspaceId: wsId, swarmId, label: lbl, kind: "OBSERVED", agent: "lyra",
            anchor, summary: obsSum, evidence: obsEv,
          })
        );
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const synth = String(exa.synthesis || `Exa Agent (${effort}) grounded ${sources.length} source(s) for '${query}'.`);
      const billing = exa.billing_source || "platform";
      const rEv = `exa_agent billing=${billing} effort=${effort} sources=${sources.length}${exa.runId ? ` run=${exa.runId}` : ""}`;
      const rPayload = JSON.stringify({ mode: "exa_agent", effort, billing_source: billing, run_id: exa.runId || null, query, synthesis: synth, structured: exa.structured || null, sources });
      rawDelta += Math.max(2400, estimateTokens(rPayload) * 6);
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'lyra', 'exa_agent:dossier', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, synth.replace(/\s+/g, " ").slice(0, 560), rEv, rPayload.slice(0, 65536), actor, now),
        ...appendCognitiveProjectionStmts(env, newId, now, {
          workspaceId: wsId, swarmId, label: rLbl, kind: "RECEIPT", agent: "lyra",
          anchor: "exa_agent:dossier", summary: synth.replace(/\s+/g, " ").slice(0, 560), evidence: rEv,
        })
      );
    } else {
      // mode === "deep_research"
      const fn = deps.runPublicResearch;
      if (typeof fn !== "function") {
        return errorResponse(503, "research_unavailable", "Deep Research upstream is not configured on this worker.");
      }
      const depth = body.depth === "standard" ? "standard" : "quick";
      const dr = await fn(query, { depth });
      if (!dr || dr.ok === false) {
        return errorResponse(502, "research_failed", (dr && dr.error) || "Deep Research returned an error.");
      }
      const sources = Array.isArray(dr.sources) ? dr.sources.slice(0, 8) : [];
      for (const s of sources) {
        seq++;
        const lbl = `G${seq}`;
        addedLabels.push(lbl);
        const sUrl = String(s.url || "").trim().slice(0, 320);
        let anchor = `citation:${seq}`;
        try { if (sUrl) { const u = new URL(sUrl); anchor = `${u.hostname}${u.pathname}`.slice(0, 120); } } catch {}
        const title = String(s.title || sUrl || "Source").trim().slice(0, 160);
        const snip = String(s.snippet || "").trim().slice(0, 260);
        const payloadJson = JSON.stringify({ mode: "deep_research", query, url: sUrl, title, snippet: snip });
        rawDelta += Math.max(1200, estimateTokens(payloadJson) * 6);
        stmts.push(
          env.DB.prepare(
            `INSERT INTO workspace_gists
             (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'lyra', ?, ?, ?, ?, ?, ?)`
          ).bind(newId("gst"), swarmId, wsId, seq, lbl, anchor, `${title}${snip ? " — " + snip : ""}`.slice(0, 580), sUrl || `citation[${seq}]`, payloadJson, actor, now)
        );
      }
      seq++;
      const rLbl = `G${seq}`;
      addedLabels.push(rLbl);
      const synth = String(dr.synthesis || `Deep Research (${depth}) synthesized ${sources.length} source(s) for '${query}'.`);
      const rPayload = JSON.stringify({ mode: "deep_research", depth, query, synthesis: synth, sources });
      rawDelta += Math.max(2400, estimateTokens(rPayload) * 6);
      stmts.push(
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'RECEIPT', 'lyra', 'deep_research:dossier', ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, rLbl, synth.replace(/\s+/g, " ").slice(0, 560), `deep_research depth=${depth} sources=${sources.length}`, rPayload.slice(0, 65536), actor, now),
        ...appendCognitiveProjectionStmts(env, newId, now, {
          workspaceId: wsId, swarmId, label: rLbl, kind: "RECEIPT", agent: "lyra",
          anchor: "deep_research:dossier", summary: synth.replace(/\s+/g, " ").slice(0, 560), evidence: `deep_research depth=${depth} sources=${sources.length}`,
        })
      );
    }

    stmts.push(
      env.DB.prepare("UPDATE workspace_swarms SET raw_tokens_ingested = raw_tokens_ingested + ?, updated_at = ? WHERE id = ?")
        .bind(rawDelta, now, swarmId)
    );
    await env.DB.batch(stmts);
    const updatedSwarm = await one(env, "SELECT * FROM workspace_swarms WHERE id = ?", swarmId);
    const allGists = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC", swarmId);
    return json({
      ok: true,
      mode,
      query,
      added_labels: addedLabels,
      stats: computeGistStats(updatedSwarm, allGists),
      gists: allGists.map(serializeGistRow),
    }, 201);
  }

  // ----- POST /api/workspaces/:slug/swarms/:swarmId/neurons/fire -----
  // Direct convenience endpoint to fire parallel AitherNeurons into a Swarm's Gist Board.
  if (mSwarmNeuronsFire && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const q = String(body.query || swarm.goal || "").trim().slice(0, 300);
    const hot = await all(
      env,
      "SELECT * FROM workspace_neurons WHERE workspace_id = ? ORDER BY (pain_signals * 0.4 + activation) DESC, updated_at DESC LIMIT 6",
      wsId
    );
    const maxRow = await one(env, "SELECT COALESCE(MAX(seq), 0) AS mx FROM workspace_gists WHERE swarm_id = ?", swarmId);
    let seq = Number((maxRow && maxRow.mx) || 0);
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;
    const stmts = [];
    const labels = [];
    for (const n of hot) {
      seq++;
      const lbl = `G${seq}`;
      labels.push(lbl);
      stmts.push(
        env.DB.prepare("UPDATE workspace_neurons SET fire_count = fire_count + 1, updated_at = ? WHERE id = ?").bind(now, n.id),
        env.DB.prepare(
          `INSERT INTO workspace_gists
           (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'OBSERVED', 'aither', ?, ?, ?, ?, ?, ?)`
        ).bind(newId("gst"), swarmId, wsId, seq, lbl, n.anchor, `[Neuron:${n.neuron_type} act=${Number(n.activation).toFixed(2)}] ${n.last_summary || n.anchor}`.slice(0, 580), n.last_evidence || `neuron:${n.id}`, JSON.stringify({ neuron: n, query: q }), actor, now)
      );
    }
    if (stmts.length) await env.DB.batch(stmts);
    return json({ ok: true, swarm_id: swarmId, fired: hot.length, added_labels: labels }, 201);
  }

  // ----- GET /api/workspaces/:slug/swarms/:swarmId/gists -----
  if (mGists && method === "GET") {
    const gRows = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC LIMIT 500", swarmId);
    return json({
      ok: true,
      swarm_id: swarmId,
      stats: computeGistStats(swarm, gRows),
      gists: gRows.map(serializeGistRow),
    });
  }

  // ----- POST /api/workspaces/:slug/swarms/:swarmId/gists -----
  if (mGists && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const kind = String(body.kind || "OBSERVED").trim().toUpperCase();
    if (!VALID_GIST_KINDS.has(kind)) {
      return errorResponse(422, "invalid_gist_kind", `Invalid kind '${kind}'. Use OBSERVED, CLAIM, PATCH_SUMMARY, FAIL, or RECEIPT.`);
    }
    const summary = String(body.summary || "").trim().slice(0, 600);
    if (!summary) return errorResponse(422, "summary_required", "Gist summary is required.");
    const anchor = String(body.anchor || "").trim().slice(0, 160);
    const agent = String(body.agent || wctx.user.login || "aither").trim().toLowerCase().slice(0, 48);
    const policy = await getOrDefaultPolicy(env, deps, wsId);

    if (policy.evidence_gate_enabled) {
      const evCheck = validateGistEvidence(kind, body.evidence);
      if (!evCheck.ok) {
        const failNow = nowIso();
        await env.DB.batch([
          env.DB.prepare(
            "UPDATE workspace_swarms SET rejected_evidence = rejected_evidence + 1, updated_at = ? WHERE id = ?"
          ).bind(failNow, swarmId),
          env.DB.prepare(
            `INSERT INTO workspace_neurons
             (id, workspace_id, neuron_type, anchor, activation, fire_count, positive_signals, pain_signals, last_summary, last_evidence, promoted_to_nexus, updated_at)
             VALUES (?, ?, ?, ?, 0.25, 1, 0, 1, ?, 'ps_invalid_ev', 0, ?)
             ON CONFLICT(workspace_id, neuron_type, anchor) DO UPDATE SET
               activation = MAX(0.05, activation - 0.2),
               fire_count = fire_count + 1,
               pain_signals = pain_signals + 1,
               last_evidence = 'ps_invalid_ev',
               updated_at = excluded.updated_at`
          ).bind(newId("neu"), wsId, inferNeuronType(kind, anchor, summary), anchor || "evidence-gate", summary.slice(0, 200), failNow),
        ]);
        return errorResponse(422, evCheck.code, evCheck.reason);
      }
    }
    const evidence = String(body.evidence || "").trim().slice(0, 400);

    // Semantic anchor dedup (same kind + same non-empty anchor + active)
    if (anchor && kind !== "FAIL") {
      const dup = await one(
        env,
        "SELECT * FROM workspace_gists WHERE swarm_id = ? AND kind = ? AND LOWER(anchor) = LOWER(?) AND invalidated_by IS NULL ORDER BY seq DESC LIMIT 1",
        swarmId, kind, anchor
      );
      if (dup && dup.summary.toLowerCase() === summary.toLowerCase()) {
        return json({
          ok: true,
          deduplicated: true,
          gist: serializeGistRow(dup),
        });
      }
    }

    const maxRow = await one(env, "SELECT COALESCE(MAX(seq), 0) AS mx FROM workspace_gists WHERE swarm_id = ?", swarmId);
    const nextSeq = Number((maxRow && maxRow.mx) || 0) + 1;
    const label = `G${nextSeq}`;
    const gistId = newId("gst");
    const fullPayload = body.full_payload !== undefined
      ? JSON.stringify(body.full_payload).slice(0, 65536)
      : JSON.stringify({ agent, kind, anchor, summary, evidence });
    const rawIngestedDelta = Math.max(
      estimateTokens(fullPayload) * 6,
      Number(body.raw_tokens || 0) || 400
    );
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;

    const stmts = [
      env.DB.prepare(
        `INSERT INTO workspace_gists
         (id, swarm_id, workspace_id, seq, label, kind, agent, anchor, summary, evidence, full_payload_json, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(gistId, swarmId, wsId, nextSeq, label, kind, agent, anchor, summary, evidence, fullPayload, actor, now),
      env.DB.prepare(
        "UPDATE workspace_swarms SET raw_tokens_ingested = raw_tokens_ingested + ?, updated_at = ? WHERE id = ?"
      ).bind(rawIngestedDelta, now, swarmId),
    ];

    // Agensh FAIL -> PATCH_SUMMARY invalidation on matching anchor
    let invalidatedLabels = [];
    if (kind === "FAIL" && anchor) {
      const stale = await all(
        env,
        "SELECT label FROM workspace_gists WHERE swarm_id = ? AND kind = 'PATCH_SUMMARY' AND LOWER(anchor) = LOWER(?) AND invalidated_by IS NULL",
        swarmId, anchor
      );
      invalidatedLabels = stale.map((r) => r.label);
      if (invalidatedLabels.length) {
        stmts.push(
          env.DB.prepare(
            "UPDATE workspace_gists SET invalidated_by = ? WHERE swarm_id = ? AND kind = 'PATCH_SUMMARY' AND LOWER(anchor) = LOWER(?) AND invalidated_by IS NULL"
          ).bind(label, swarmId, anchor)
        );
      }
    }

    // Automatically project into AitherGraph & fire AitherNeurons Hebbian signal
    stmts.push(...appendCognitiveProjectionStmts(env, newId, now, {
      workspaceId: wsId, swarmId, label, kind, agent, anchor, summary, evidence, invalidatedLabels,
    }));

    await env.DB.batch(stmts);
    const created = await one(env, "SELECT * FROM workspace_gists WHERE id = ?", gistId);
    const allGists = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC", swarmId);
    const updatedSwarm = await one(env, "SELECT * FROM workspace_swarms WHERE id = ?", swarmId);
    return json({
      ok: true,
      deduplicated: false,
      invalidated_labels: invalidatedLabels,
      gist: serializeGistRow(created),
      stats: computeGistStats(updatedSwarm, allGists),
    }, 201);
  }

  // ----- GET /api/workspaces/:slug/swarms/:swarmId/gists/grep?q=... -----
  if (mGistsGrep && method === "GET") {
    const q = String(url.searchParams.get("q") || "").trim();
    const gRows = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC LIMIT 500", swarmId);
    const matched = gRows.filter((r) => {
      const hay = `${r.label} ${r.kind} ${r.agent} ${r.anchor} ${r.summary} ${r.evidence} ${r.invalidated_by ? "invalidated" : "active"}`;
      return matchBooleanGrep(hay, q);
    });
    return json({
      ok: true,
      swarm_id: swarmId,
      query: q,
      total: matched.length,
      gists: matched.map(serializeGistRow),
    });
  }

  // ----- POST /api/workspaces/:slug/swarms/:swarmId/gists/unfold -----
  if (mGistsUnfold && method === "POST") {
    let body = {};
    try { body = await req.json(); } catch { return errorResponse(400, "bad_json", "Invalid JSON body"); }
    const labels = Array.isArray(body.labels)
      ? body.labels.map((l) => String(l || "").trim().toUpperCase()).filter((l) => /^G\d+$/.test(l)).slice(0, 20)
      : [];
    if (!labels.length) {
      return errorResponse(422, "labels_required", "Provide one or more gist labels (e.g. ['G1']).");
    }
    const gRows = await all(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? ORDER BY seq ASC", swarmId);
    const labelSet = new Set(labels);
    const unfolded = [];
    for (const r of gRows) {
      if (!labelSet.has(String(r.label).toUpperCase())) continue;
      let parsedPayload = {};
      try { parsedPayload = JSON.parse(r.full_payload_json || "{}"); } catch { parsedPayload = { raw: r.full_payload_json }; }
      unfolded.push({
        ...serializeGistRow(r),
        full_payload: parsedPayload,
      });
    }
    return json({ ok: true, swarm_id: swarmId, count: unfolded.length, unfolded });
  }

  // ----- POST /api/workspaces/:slug/swarms/:swarmId/gists/:label/promote -----
  if (mGistPromote && method === "POST") {
    const authErr = requireMember();
    if (authErr) return authErr;
    const label = decodeURIComponent(mGistPromote[3]).trim().toUpperCase();
    const gist = await one(env, "SELECT * FROM workspace_gists WHERE swarm_id = ? AND UPPER(label) = ?", swarmId, label);
    if (!gist) return errorResponse(404, "gist_not_found", `Gist ${label} not found.`);
    let body = {};
    try { body = await req.json(); } catch { body = {}; }
    const target = String(body.target || "task").trim().toLowerCase();
    if (target !== "task" && target !== "doc" && target !== "nexus") {
      return errorResponse(422, "invalid_target", "Promote target must be 'task', 'doc', or 'nexus'.");
    }
    const now = nowIso();
    const actor = wctx.user.login || wctx.user.id;

    if (target === "nexus") {
      const memId = newId("nex");
      const title = `[${gist.label} · ${gist.kind}] ${gist.anchor || swarm.title}`.slice(0, 160);
      const anchorKey = `anchor:${String(gist.anchor || gist.label).toLowerCase()}`;
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO workspace_nexus_memories
           (id, workspace_id, swarm_id, gist_label, anchor, title, content, evidence, source_kind, confidence, tags_json, recall_hits, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'swarm_gist', 0.92, ?, 0, ?, ?, ?)`
        ).bind(
          memId, wsId, swarmId, gist.label, gist.anchor || "", title, gist.summary,
          gist.evidence || `${swarm.id}:${gist.label}`,
          JSON.stringify(["swarm", gist.kind.toLowerCase(), inferNeuronType(gist.kind, gist.anchor, gist.summary)]),
          actor, now, now
        ),
        env.DB.prepare("UPDATE workspace_gists SET promoted_target = ? WHERE id = ?").bind(`nexus:${memId}`, gist.id),
        env.DB.prepare(
          `INSERT INTO workspace_graph_nodes (id, workspace_id, node_key, node_type, label, meta_json, weight, updated_at)
           VALUES (?, ?, ?, 'memory', ?, '{}', 1.4, ?)
           ON CONFLICT(workspace_id, node_key) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`
        ).bind(newId("gn"), wsId, `nexus:${memId}`, title.slice(0, 80), now),
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, ?, ?, ?, 'CRYSTALLIZED_TO', 1.5, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
        ).bind(newId("ge"), wsId, swarmId, `gist:${swarmId}:${gist.label}`, `nexus:${memId}`, gist.evidence || "", now),
        env.DB.prepare(
          `INSERT INTO workspace_graph_edges (id, workspace_id, swarm_id, src_key, dst_key, relation, weight, evidence, created_at)
           VALUES (?, ?, ?, ?, ?, 'ANCHORED_TO', 1.2, ?, ?)
           ON CONFLICT(workspace_id, src_key, dst_key, relation) DO NOTHING`
        ).bind(newId("ge"), wsId, swarmId, `nexus:${memId}`, anchorKey, gist.evidence || "", now),
        env.DB.prepare(
          "UPDATE workspace_neurons SET promoted_to_nexus = 1, activation = MIN(1.0, activation + 0.15), updated_at = ? WHERE workspace_id = ? AND anchor = ?"
        ).bind(now, wsId, gist.anchor || `${gist.kind.toLowerCase()}:${gist.label}`),
      ]);
      return json({ ok: true, target: "nexus", memory_id: memId, promoted_target: `nexus:${memId}`, label: gist.label }, 201);
    }

    if (target === "task") {
      await run(
        env,
        `CREATE TABLE IF NOT EXISTS workspace_tasks (
          id TEXT PRIMARY KEY, project_id TEXT NOT NULL, milestone_id TEXT,
          title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'todo', lane TEXT NOT NULL DEFAULT 'now',
          priority TEXT NOT NULL DEFAULT 'p2', assignee_login TEXT, due_date TEXT,
          labels_json TEXT NOT NULL DEFAULT '[]', github_issue_url TEXT,
          position INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL,
          created_at TEXT NOT NULL, updated_at TEXT NOT NULL
        )`
      );
      const taskId = newId("tsk");
      const taskTitle = `[${gist.label} · ${gist.kind}] ${gist.anchor ? `${gist.anchor}: ` : ""}${gist.summary}`.slice(0, 180);
      const taskDesc = [
        `Promoted from Workspace Swarm **${swarm.title}** (\`${swarm.id}\` · \`${gist.label}\`)`,
        "",
        `- **Agent:** \`${gist.agent}\``,
        `- **Kind:** \`${gist.kind}\``,
        gist.anchor ? `- **Anchor:** \`${gist.anchor}\`` : "",
        gist.evidence ? `- **Verified Evidence:** \`${gist.evidence}\`` : "",
        "",
        gist.summary,
      ].filter(Boolean).join("\n");
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO workspace_tasks
           (id, project_id, title, description, status, lane, priority, labels_json, position, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'todo', 'now', 'p1', ?, 0, ?, ?, ?)`
        ).bind(taskId, wctx.project.id, taskTitle, taskDesc, JSON.stringify(["swarm", gist.kind.toLowerCase()]), actor, now, now),
        env.DB.prepare("UPDATE workspace_gists SET promoted_target = ? WHERE id = ?").bind(`task:${taskId}`, gist.id),
      ]);
      return json({ ok: true, target: "task", task_id: taskId, promoted_target: `task:${taskId}`, label: gist.label }, 201);
    }

    // target === "doc"
    await run(
      env,
      `CREATE TABLE IF NOT EXISTS workspace_docs (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL, parent_id TEXT,
        slug TEXT NOT NULL, title TEXT NOT NULL, icon TEXT NOT NULL DEFAULT '📄',
        content_md TEXT NOT NULL DEFAULT '', pinned INTEGER NOT NULL DEFAULT 0,
        source_url TEXT, position INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(project_id, slug)
      )`
    );
    const docId = newId("doc");
    const docSlug = `swarm-${swarmId.slice(-6)}-${gist.label.toLowerCase()}-${Date.now().toString(36)}`.replace(/[^a-z0-9-]/g, "-");
    const docTitle = `${swarm.title} — ${gist.label} (${gist.kind})`.slice(0, 140);
    const contentMd = [
      `# ${docTitle}`,
      "",
      `> Promoted from Workspace Swarm \`${swarm.id}\` (\`${swarm.privacy_mode}\`) · **${gist.label}** by \`@${gist.agent}\``,
      "",
      "## Summary",
      gist.summary,
      "",
      gist.anchor ? `## Anchor\n\`${gist.anchor}\`\n` : "",
      gist.evidence ? `## Verified Evidence\n\`\`\`text\n${gist.evidence}\n\`\`\`\n` : "",
      "## Full Unfolded Payload",
      "```json",
      gist.full_payload_json || "{}",
      "```",
    ].filter(Boolean).join("\n");
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO workspace_docs
         (id, project_id, slug, title, icon, content_md, pinned, position, version, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, '⚡', ?, 0, 0, 1, ?, ?, ?, ?)`
      ).bind(docId, wctx.project.id, docSlug, docTitle, contentMd, actor, actor, now, now),
      env.DB.prepare("UPDATE workspace_gists SET promoted_target = ? WHERE id = ?").bind(`doc:${docId}`, gist.id),
    ]);
    return json({ ok: true, target: "doc", doc_id: docId, doc_slug: docSlug, promoted_target: `doc:${docId}`, label: gist.label }, 201);
  }

  return null;
}
