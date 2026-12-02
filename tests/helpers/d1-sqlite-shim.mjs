// Cloudflare D1-compatible test shim backed by Node's built-in node:sqlite (DatabaseSync).
// Executes the real SQL schema, real SQLite constraints, and atomic DB.batch([...]) transactions.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

class D1PreparedStatementShim {
  constructor(sqlite, sql, params = []) {
    this.sqlite = sqlite;
    this.sql = sql;
    this.params = params;
  }

  bind(...params) {
    return new D1PreparedStatementShim(
      this.sqlite,
      this.sql,
      params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v))
    );
  }

  async first(column) {
    const stmt = this.sqlite.prepare(this.sql);
    const row = stmt.get(...this.params);
    if (!row) return null;
    if (column) return row[column] ?? null;
    return { ...row };
  }

  async all() {
    const stmt = this.sqlite.prepare(this.sql);
    const results = stmt.all(...this.params).map((r) => ({ ...r }));
    return { success: true, results, meta: { changes: 0 } };
  }

  async run() {
    const stmt = this.sqlite.prepare(this.sql);
    const info = stmt.run(...this.params);
    return {
      success: true,
      meta: {
        changes: Number(info.changes || 0),
        last_row_id: Number(info.lastInsertRowid || 0)
      }
    };
  }

  execSync() {
    const stmt = this.sqlite.prepare(this.sql);
    const info = stmt.run(...this.params);
    return {
      success: true,
      meta: {
        changes: Number(info.changes || 0),
        last_row_id: Number(info.lastInsertRowid || 0)
      }
    };
  }
}

export function createTestD1(migrationTarget = new URL('../../migrations/', import.meta.url)) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  const resolved = migrationTarget instanceof URL ? fileURLToPath(migrationTarget) : String(migrationTarget);
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    const files = fs
      .readdirSync(resolved)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      sqlite.exec(fs.readFileSync(path.join(resolved, file), 'utf8'));
    }
  } else {
    sqlite.exec(fs.readFileSync(resolved, 'utf8'));
  }

  return {
    sqlite,
    prepare(sql) {
      return new D1PreparedStatementShim(sqlite, sql);
    },
    async batch(statements) {
      sqlite.exec('BEGIN IMMEDIATE;');
      try {
        const results = [];
        for (const stmt of statements) {
          results.push(stmt.execSync());
        }
        sqlite.exec('COMMIT;');
        return results;
      } catch (err) {
        sqlite.exec('ROLLBACK;');
        throw err;
      }
    },
    close() {
      sqlite.close();
    }
  };
}

export function createTestR2() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options = {}) {
      objects.set(key, { key, value, options });
      return { key };
    },
    async get(key) {
      return objects.get(key) || null;
    }
  };
}
