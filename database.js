const fs = require("node:fs");
const path = require("node:path");

const localSchema = `
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS gallery (
    id INTEGER PRIMARY KEY AUTOINCREMENT, image TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Convoys', featured INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    title TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, banner TEXT NOT NULL DEFAULT '',
    date TEXT NOT NULL, departure TEXT NOT NULL, destination TEXT NOT NULL, server TEXT NOT NULL,
    distance TEXT NOT NULL, description TEXT NOT NULL, truckersmp_url TEXT NOT NULL DEFAULT '',
    rsvp_url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS partners (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, logo TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL, discord_url TEXT NOT NULL DEFAULT '', website_url TEXT NOT NULL DEFAULT '',
    enabled INTEGER NOT NULL DEFAULT 1, sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS dashboard_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT, discord_id TEXT NOT NULL, username TEXT NOT NULL,
    action TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '',
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), review TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', ip_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS staff_logins (
    discord_id TEXT PRIMARY KEY, username TEXT NOT NULL, role TEXT NOT NULL, last_seen TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS auth_sessions (
    token_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, username TEXT NOT NULL, avatar TEXT NOT NULL,
    role TEXT NOT NULL, csrf_token TEXT NOT NULL, expires_at REAL NOT NULL
  );
`;

function bindPostgres(sql, params) {
  const values = [];
  if (Array.isArray(params)) {
    return {
      text: sql.replace(/\?/g, () => {
        values.push(params[values.length]);
        return `$${values.length}`;
      }),
      values,
    };
  }
  const text = sql.replace(/@([A-Za-z_][A-Za-z0-9_]*)/g, (_match, name) => {
    if (!Object.prototype.hasOwnProperty.call(params || {}, name)) {
      throw new Error(`Missing SQL parameter: ${name}`);
    }
    values.push(params[name]);
    return `$${values.length}`;
  });
  return { text, values };
}

function createDatabase({ dataDir, netlify = false, remote = false, connectionString }) {
  let sqlite;
  let pool;
  const usePostgres = netlify || remote;
  const ready = (async () => {
    if (usePostgres) {
      if (remote && !connectionString) {
        const error = new Error("Missing required environment variable NETLIFY_DATABASE_URL for Vercel.");
        error.status = 503;
        throw error;
      }
      const { getDatabase } = await import("@netlify/database");
      pool = (connectionString ? getDatabase({ connectionString }) : getDatabase()).pool;
      await pool.query("SELECT 1");
      return;
    }

    const { DatabaseSync } = require("node:sqlite");
    fs.mkdirSync(dataDir, { recursive: true });
    sqlite = new DatabaseSync(path.join(dataDir, "lumora.sqlite"));
    sqlite.exec("PRAGMA journal_mode = WAL");
    sqlite.exec(localSchema);
    ensureColumn("partners", "enabled", "INTEGER NOT NULL DEFAULT 1");
    ensureColumn("partners", "sort_order", "INTEGER NOT NULL DEFAULT 0");
    ensureColumn("gallery", "title", "TEXT NOT NULL DEFAULT ''");
    ensureColumn("gallery", "sort_order", "INTEGER NOT NULL DEFAULT 0");
  })();

  function ensureColumn(table, column, definition) {
    const columns = sqlite.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some(item => item.name === column)) sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }

  function localQuery(method, sql, params) {
    const localSql = method === "run" ? sql.replace(/\s+RETURNING\s+id\s*$/i, "") : sql;
    const statement = sqlite.prepare(localSql);
    if (params === undefined) return statement[method]();
    if (Array.isArray(params)) return statement[method](...params);
    return statement[method](params);
  }

  function query(client, method, sql, params) {
    if (!usePostgres) {
      const result = localQuery(method, sql, params);
      if (method === "run") {
        return { changes: result.changes, lastInsertRowid: result.lastInsertRowid };
      }
      return result;
    }

    const { text, values } = bindPostgres(sql, params);
    return client.query(text, values).then(result => {
      if (method === "get") return result.rows[0];
      if (method === "all") return result.rows;
      return { changes: result.rowCount, lastInsertRowid: result.rows[0]?.id };
    });
  }

  function methods(client = pool) {
    return {
      get: async (sql, params) => {
        await ready;
        return query(client, "get", sql, params);
      },
      all: async (sql, params) => {
        await ready;
        return query(client, "all", sql, params);
      },
      run: async (sql, params) => {
        await ready;
        return query(client, "run", sql, params);
      },
    };
  }

  return {
    ready,
    ...methods(),
    async close() {
      await ready;
      if (usePostgres) {
        await pool.end();
        return;
      }
      sqlite.close();
    },
    async transaction(callback) {
      await ready;
      if (!usePostgres) {
        sqlite.exec("BEGIN IMMEDIATE");
        try {
          const result = await callback(methods(sqlite));
          sqlite.exec("COMMIT");
          return result;
        } catch (error) {
          sqlite.exec("ROLLBACK");
          throw error;
        }
      }

      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await callback(methods(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}

module.exports = { bindPostgres, createDatabase };
