// src/local/d1-sqlite.js — Node 22 node:sqlite D1-compatible adapter (WAL + PRAGMA foreign_keys = ON)
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

function normalizeArg(v) {
  if (v === undefined) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "bigint") return Number(v);
  return v;
}

function normalizeRow(row) {
  if (!row || typeof row !== "object") return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    out[k] = typeof v === "bigint" ? Number(v) : v;
  }
  return out;
}

function wrapD1Error(err) {
  const msg = err && err.message ? err.message : String(err);
  if (msg.startsWith("D1_ERROR:")) return err;
  const wrapped = new Error(`D1_ERROR: ${msg}`);
  wrapped.cause = err;
  return wrapped;
}

function isQuerySql(sql) {
  return /^\s*(?:SELECT|PRAGMA|WITH|EXPLAIN)\b/i.test(String(sql || ""));
}

/**
 * Split a SQL script into individual statements while respecting single/double quotes,
 * `--` line comments, and `/* ... *\/` block comments.
 */
export function splitSqlStatements(sql) {
  const src = String(sql || "");
  const stmts = [];
  let cur = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];

    if (inLineComment) {
      cur += ch;
      if (ch === "\n") inLineComment = false;
      i += 1;
      continue;
    }
    if (inBlockComment) {
      cur += ch;
      if (ch === "*" && next === "/") {
        cur += "/";
        inBlockComment = false;
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    if (inSingle) {
      cur += ch;
      if (ch === "'" && next === "'") {
        cur += "'";
        i += 2;
        continue;
      }
      if (ch === "'") inSingle = false;
      i += 1;
      continue;
    }
    if (inDouble) {
      cur += ch;
      if (ch === '"' && next === '"') {
        cur += '"';
        i += 2;
        continue;
      }
      if (ch === '"') inDouble = false;
      i += 1;
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      cur += "--";
      i += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      cur += "/*";
      i += 2;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      cur += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cur += ch;
      i += 1;
      continue;
    }
    if (ch === ";") {
      const trimmed = cur.trim();
      if (trimmed) stmts.push(trimmed);
      cur = "";
      i += 1;
      continue;
    }
    cur += ch;
    i += 1;
  }

  const tail = cur.trim();
  if (tail) stmts.push(tail);
  return stmts;
}

class D1PreparedStatement {
  constructor(rawDb, sql, bound = []) {
    this._rawDb = rawDb;
    this._sql = String(sql);
    this._bound = bound;
  }

  bind(...args) {
    return new D1PreparedStatement(this._rawDb, this._sql, args.map(normalizeArg));
  }

  _executeAll() {
    const stmt = this._rawDb.prepare(this._sql);
    const rows = stmt.all(...this._bound);
    return rows.map(normalizeRow);
  }

  _executeFirst() {
    const stmt = this._rawDb.prepare(this._sql);
    const row = stmt.get(...this._bound);
    return row === undefined ? null : normalizeRow(row);
  }

  _executeRun() {
    const stmt = this._rawDb.prepare(this._sql);
    const res = stmt.run(...this._bound);
    const changes = Number(res.changes || 0);
    const lastRowId = Number(res.lastInsertRowid || 0);
    return {
      success: true,
      results: [],
      meta: {
        changes,
        last_row_id: lastRowId,
        duration: 0,
        changed_db: changes > 0
      }
    };
  }

  async first(colName) {
    try {
      const row = this._executeFirst();
      if (!row) return null;
      if (colName !== undefined) {
        return Object.prototype.hasOwnProperty.call(row, colName) ? row[colName] : null;
      }
      return row;
    } catch (err) {
      throw wrapD1Error(err);
    }
  }

  async all() {
    const t0 = performance.now();
    try {
      const results = this._executeAll();
      return {
        success: true,
        results,
        meta: { duration: performance.now() - t0 }
      };
    } catch (err) {
      throw wrapD1Error(err);
    }
  }

  async raw(options = {}) {
    try {
      const rows = this._executeAll();
      if (options && options.columnNames && rows.length > 0) {
        const cols = Object.keys(rows[0]);
        return [cols, ...rows.map((r) => cols.map((c) => r[c]))];
      }
      return rows.map((r) => Object.values(r));
    } catch (err) {
      throw wrapD1Error(err);
    }
  }

  async run() {
    const t0 = performance.now();
    try {
      const out = this._executeRun();
      out.meta.duration = performance.now() - t0;
      return out;
    } catch (err) {
      throw wrapD1Error(err);
    }
  }
}

export function openSqliteD1(dbPath = ":memory:") {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const rawDb = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    rawDb.exec("PRAGMA journal_mode = WAL;");
  }
  rawDb.exec("PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");

  return {
    _rawDb: rawDb,
    dbPath,
    prepare(sql) {
      return new D1PreparedStatement(rawDb, sql);
    },
    async batch(statements) {
      if (!Array.isArray(statements) || statements.length === 0) return [];
      const results = [];
      rawDb.exec("BEGIN IMMEDIATE");
      try {
        for (const stmt of statements) {
          if (isQuerySql(stmt._sql)) {
            const t0 = performance.now();
            const rows = stmt._executeAll();
            results.push({
              success: true,
              results: rows,
              meta: { duration: performance.now() - t0 }
            });
          } else {
            const t0 = performance.now();
            const out = stmt._executeRun();
            out.meta.duration = performance.now() - t0;
            results.push(out);
          }
        }
        rawDb.exec("COMMIT");
        return results;
      } catch (err) {
        try {
          rawDb.exec("ROLLBACK");
        } catch {
        }
        throw wrapD1Error(err);
      }
    },
    async exec(sql) {
      const t0 = performance.now();
      try {
        rawDb.exec(String(sql));
        return { count: 1, duration: performance.now() - t0 };
      } catch (err) {
        throw wrapD1Error(err);
      }
    },
    async dump() {
      throw new Error("D1 dump() is not supported on local SQLite adapter");
    },
    close() {
      rawDb.close();
    }
  };
}

export async function runMigrations(db, migrationsDir) {
  const dir = path.resolve(migrationsDir);
  if (!fs.existsSync(dir)) return [];

  db._rawDb.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const applied = [];
  for (const file of files) {
    const existing = await db.prepare("SELECT name FROM _migrations WHERE name = ?").bind(file).first();
    if (existing) continue;

    const fullPath = path.join(dir, file);
    const sql = fs.readFileSync(fullPath, "utf8");
    const stmts = splitSqlStatements(sql);

    db._rawDb.exec("BEGIN IMMEDIATE");
    try {
      for (const s of stmts) {
        try {
          db._rawDb.exec(s);
        } catch (err) {
          const msg = String((err && err.message) || err);
          if (/^\s*ALTER\s+TABLE\b/i.test(s) && /duplicate column name/i.test(msg)) {
            continue;
          }
          throw err;
        }
      }
      db._rawDb
        .prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)")
        .run(file, new Date().toISOString());
      db._rawDb.exec("COMMIT");
      applied.push(file);
    } catch (err) {
      try {
        db._rawDb.exec("ROLLBACK");
      } catch {
      }
      throw wrapD1Error(err);
    }
  }
  return applied;
}
