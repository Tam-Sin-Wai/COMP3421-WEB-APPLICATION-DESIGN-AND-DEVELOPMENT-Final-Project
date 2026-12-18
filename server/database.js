const fs = require("fs");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { postgresSql } = require("./sql");

const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const isSupabase = Boolean(supabaseUrl && supabaseKey);
const isPostgres = Boolean(!isSupabase && process.env.DATABASE_URL);
let supabase = null;
let sqlite = null;
let pool = null;
let sqliteQueue = Promise.resolve();

if (isSupabase) {
  const { createClient } = require("@supabase/supabase-js");
  supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
} else if (isPostgres) {
  const { Pool, types } = require("pg");
  types.setTypeParser(20, value => Number(value));
  pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.VERCEL ? 1 : 5
  });
} else {
  const Database = require("better-sqlite3");
  const dbPath = process.env.DB_PATH
    ? path.resolve(process.cwd(), process.env.DB_PATH)
    : path.join(__dirname, "..", "database", "app.db");
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
}

function withSqliteLock(work) {
  const previous = sqliteQueue;
  let release;
  sqliteQueue = new Promise(resolve => {
    release = resolve;
  });
  return previous.then(work).finally(release);
}

function createExecutor(client) {
  return {
    async get(sql, params = []) {
      if (isPostgres) {
        const result = await client.query(postgresSql(sql), params);
        return result.rows[0] || null;
      }
      return client.prepare(sql).get(...params) || null;
    },
    async all(sql, params = []) {
      if (isPostgres) {
        const result = await client.query(postgresSql(sql), params);
        return result.rows;
      }
      return client.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      if (isPostgres) return client.query(postgresSql(sql), params);
      return client.prepare(sql).run(...params);
    }
  };
}

const sqliteExecutor = sqlite ? createExecutor(sqlite) : null;

const db = {
  isPostgres,
  isSupabase,
  forUpdate: isPostgres ? " FOR UPDATE" : "",

  async get(sql, params = []) {
    if (isPostgres) return createExecutor(pool).get(sql, params);
    return withSqliteLock(() => sqliteExecutor.get(sql, params));
  },

  async all(sql, params = []) {
    if (isPostgres) return createExecutor(pool).all(sql, params);
    return withSqliteLock(() => sqliteExecutor.all(sql, params));
  },

  async run(sql, params = []) {
    if (isPostgres) return createExecutor(pool).run(sql, params);
    return withSqliteLock(() => sqliteExecutor.run(sql, params));
  },

  async transaction(work) {
    if (isPostgres) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await work(createExecutor(client));
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }

    return withSqliteLock(async () => {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const result = await work(sqliteExecutor);
        sqlite.exec("COMMIT");
        return result;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    });
  },

  async close() {
    if (pool) await pool.end();
    if (sqlite) sqlite.close();
  }
};

async function initializeDatabase() {
  if (isSupabase) {
    const { error } = await supabase.from("users").select("id").limit(1);
    if (error) {
      throw new Error(
        `Supabase database check failed: ${error.message}. Confirm the project URL and server-side secret key, then apply database/schema.postgres.sql in the Supabase SQL Editor.`
      );
    }
    return;
  }

  if (isPostgres) {
    const schema = fs.readFileSync(
      path.join(__dirname, "..", "database", "schema.postgres.sql"),
      "utf8"
    );
    await pool.query(schema);
    return;
  }

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL DEFAULT 'student',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      capacity INTEGER NOT NULL CHECK (capacity > 0),
      equipment TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1))
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reservations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      room_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      purpose TEXT NOT NULL,
      attendees INTEGER NOT NULL CHECK (attendees > 0),
      status TEXT NOT NULL DEFAULT 'confirmed'
        CHECK (status IN ('confirmed','cancelled','completed')),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mail_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      reservation_id INTEGER,
      to_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (reservation_id) REFERENCES reservations(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_reservations_room_date
      ON reservations(room_id, date, start_time, end_time);
  `);

  const roomColumns = new Set(sqlite.pragma("table_info(rooms)").map(column => column.name));
  for (const column of ["building", "floor"]) {
    if (roomColumns.has(column)) sqlite.exec(`ALTER TABLE rooms DROP COLUMN ${column}`);
  }
}

module.exports = { db, initializeDatabase, supabase };
