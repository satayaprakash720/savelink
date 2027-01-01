import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS groups (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invite_code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('owner', 'member')),
  joined_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);

CREATE TABLE IF NOT EXISTS friendships (
  user_low_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('pending', 'accepted')),
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  PRIMARY KEY (user_low_id, user_high_id),
  CHECK (user_low_id < user_high_id),
  CHECK (requested_by_id IN (user_low_id, user_high_id))
);
CREATE INDEX IF NOT EXISTS idx_friendships_high ON friendships(user_high_id, status);
CREATE INDEX IF NOT EXISTS idx_friendships_requested_by ON friendships(requested_by_id, status);

CREATE TABLE IF NOT EXISTS items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  group_id TEXT REFERENCES groups(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'website',
  kind TEXT NOT NULL DEFAULT 'page',
  title TEXT NOT NULL,
  creator TEXT,
  description TEXT,
  thumbnail_url TEXT,
  transcript TEXT,
  transcript_source TEXT,
  transcript_language TEXT,
  transcript_en TEXT,
  transcript_my TEXT,
  summary TEXT,
  summary_en TEXT,
  summary_my TEXT,
  key_points TEXT NOT NULL DEFAULT '[]',
  key_points_my TEXT NOT NULL DEFAULT '[]',
  action_steps TEXT NOT NULL DEFAULT '[]',
  action_steps_my TEXT NOT NULL DEFAULT '[]',
  keywords TEXT NOT NULL DEFAULT '[]',
  language TEXT,
  note TEXT,
  embedding TEXT,
  status TEXT NOT NULL DEFAULT 'processing',
  status_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_group ON items(group_id);
CREATE INDEX IF NOT EXISTS idx_items_user ON items(user_id);
CREATE INDEX IF NOT EXISTS idx_items_canonical ON items(canonical_url);
CREATE INDEX IF NOT EXISTS idx_items_created ON items(created_at);

CREATE TABLE IF NOT EXISTS link_cache (
  canonical_url TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  creator TEXT,
  description TEXT,
  thumbnail_url TEXT,
  transcript TEXT,
  transcript_source TEXT,
  transcript_language TEXT,
  transcript_en TEXT,
  transcript_my TEXT,
  summary TEXT,
  summary_en TEXT,
  summary_my TEXT,
  key_points TEXT NOT NULL DEFAULT '[]',
  key_points_my TEXT NOT NULL DEFAULT '[]',
  action_steps TEXT NOT NULL DEFAULT '[]',
  action_steps_my TEXT NOT NULL DEFAULT '[]',
  keywords TEXT NOT NULL DEFAULT '[]',
  language TEXT,
  embedding TEXT,
  status TEXT NOT NULL,
  status_message TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shared_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  chunk_size INTEGER NOT NULL,
  total_chunks INTEGER NOT NULL,
  uploaded_bytes INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'uploading' CHECK(status IN ('uploading', 'complete')),
  storage_name TEXT NOT NULL UNIQUE,
  client_key TEXT,
  share_token TEXT UNIQUE,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_files_user ON shared_files(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_expires ON shared_files(expires_at);

CREATE TABLE IF NOT EXISTS file_chunks (
  file_id TEXT NOT NULL REFERENCES shared_files(id) ON DELETE CASCADE,
  chunk_index INTEGER NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_at TEXT NOT NULL,
  PRIMARY KEY (file_id, chunk_index)
);

CREATE TABLE IF NOT EXISTS file_index_status (
  file_id TEXT PRIMARY KEY REFERENCES shared_files(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK(status IN ('pending', 'processing', 'ready', 'partial', 'unsupported', 'failed')),
  mime_type TEXT,
  page_count INTEGER NOT NULL DEFAULT 0,
  indexed_pages INTEGER NOT NULL DEFAULT 0,
  char_count INTEGER NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  embedded_count INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_file_index_user ON file_index_status(user_id, status);
CREATE INDEX IF NOT EXISTS idx_file_index_status ON file_index_status(status, created_at);

CREATE TABLE IF NOT EXISTS file_passages (
  id TEXT PRIMARY KEY,
  file_id TEXT NOT NULL REFERENCES shared_files(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page INTEGER,
  chunk_index INTEGER NOT NULL,
  content TEXT NOT NULL,
  embedding TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(file_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_file_passages_user ON file_passages(user_id);
CREATE INDEX IF NOT EXISTS idx_file_passages_file ON file_passages(file_id);

CREATE TABLE IF NOT EXISTS oauth_accounts (
  provider TEXT NOT NULL CHECK(provider IN ('google', 'github')),
  provider_account_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT,
  created_at TEXT NOT NULL,
  PRIMARY KEY (provider, provider_account_id)
);
CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user ON oauth_accounts(user_id);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK(provider IN ('google', 'github')),
  code_verifier TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  next_path TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);
`;

export function usernameBaseFromIdentifier(value: string): string {
  let base = value
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "")
    .replace(/^[^a-z0-9]+/, "");
  if (base.length < 3) base = `user${base}`;
  return base.slice(0, 30);
}

/**
 * Builds a readable username from a display name: "Aung Myat" -> "aungmyat",
 * "José" -> "jose". Names without usable Latin characters fall back to "user"
 * (the caller appends a number when that is taken).
 */
export function usernameBaseFromName(value: string): string {
  const base = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "")
    .replace(/^[^a-z0-9]+/, "");
  if (base.length < 3) return "user";
  return base.slice(0, 30);
}

export const SEED_SOURCE_URLS = {
  deepWork: "https://www.calnewport.com/books/deep-work/",
  readingHabits:
    "https://my.wikipedia.org/wiki/%E1%80%85%E1%80%AC%E1%80%96%E1%80%90%E1%80%BA%E1%80%81%E1%80%BC%E1%80%84%E1%80%BA%E1%80%B8",
  validateIdea: "https://paulgraham.com/ds.html",
} as const;

const LEGACY_SEED_URLS: Array<[string, string]> = [
  ["https://example.com/focus-notes/deep-work", SEED_SOURCE_URLS.deepWork],
  ["https://example.com/myanmar/reading-habits", SEED_SOURCE_URLS.readingHabits],
  ["https://example.com/startup/validate-idea-weekend", SEED_SOURCE_URLS.validateIdea],
];

/**
 * Older seed databases pointed sample items at example.com, which is an IANA
 * documentation placeholder and shows an unrelated notice page. Rewrite those
 * exact sample URLs to real source pages when the database opens.
 */
function migrateSeedUrls(db: Database.Database): void {
  const update = db.prepare(
    "UPDATE items SET url = ?, canonical_url = ? WHERE url = ? OR canonical_url = ?",
  );
  for (const [legacy, real] of LEGACY_SEED_URLS) {
    update.run(real, real, legacy, legacy);
  }
}

/**
 * Adds the username column to databases created before usernames existed and
 * gives every existing account a unique username derived from its email.
 */
function migrateUsers(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(users)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "username")) {
    db.exec("ALTER TABLE users ADD COLUMN username TEXT");
  }
  const rows = db.prepare("SELECT id, email, username FROM users").all() as Array<{
    id: string;
    email: string;
    username: string | null;
  }>;
  const used = new Set(
    rows
      .map((row) => row.username?.toLowerCase())
      .filter((value): value is string => Boolean(value)),
  );
  const update = db.prepare("UPDATE users SET username = ? WHERE id = ?");
  for (const row of rows) {
    if (row.username) continue;
    const base = usernameBaseFromIdentifier(row.email);
    let candidate = base;
    let suffix = 1;
    while (used.has(candidate)) {
      const tail = `-${suffix}`;
      candidate = `${base.slice(0, 30 - tail.length)}${tail}`;
      suffix += 1;
    }
    used.add(candidate);
    update.run(candidate, row.id);
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users(username)");
}

/**
 * Adds the idempotency key to upload reservations created before network
 * retries existed, so a retried upload-init request returns the same file.
 */
function migrateSharedFiles(db: Database.Database): void {
  const columns = db.prepare("PRAGMA table_info(shared_files)").all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === "client_key")) {
    db.exec("ALTER TABLE shared_files ADD COLUMN client_key TEXT");
  }
  db.exec(
    "CREATE UNIQUE INDEX IF NOT EXISTS idx_files_client_key ON shared_files(user_id, client_key) WHERE client_key IS NOT NULL",
  );
}

/**
 * Adds the automatic-translation columns to databases created before English
 * and Burmese versions were stored alongside the original item.
 */
function migrateTranslations(db: Database.Database): void {
  const columns: Array<[string, string]> = [
    ["transcript_en", "TEXT"],
    ["transcript_my", "TEXT"],
    ["summary_my", "TEXT"],
    ["key_points_my", "TEXT NOT NULL DEFAULT '[]'"],
    ["action_steps_my", "TEXT NOT NULL DEFAULT '[]'"],
  ];
  for (const table of ["items", "link_cache"]) {
    const existing = new Set(
      (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map(
        (column) => column.name,
      ),
    );
    for (const [name, type] of columns) {
      if (!existing.has(name)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
      }
    }
  }
}

type DbGlobal = typeof globalThis & {
  __linknestDbs?: Map<string, Database.Database>;
};

const dbGlobal = globalThis as DbGlobal;

export function getDbPath(): string {
  const configured = process.env.DATABASE_PATH;
  if (!configured) {
    return path.join(process.cwd(), "data", "linknest.db");
  }
  return path.isAbsolute(configured)
    ? configured
    : path.join(process.cwd(), configured);
}

export function getDb(): Database.Database {
  const dbPath = getDbPath();
  if (!dbGlobal.__linknestDbs) {
    dbGlobal.__linknestDbs = new Map();
  }
  const existing = dbGlobal.__linknestDbs.get(dbPath);
  if (existing) return existing;

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  migrateUsers(db);
  migrateSharedFiles(db);
  migrateTranslations(db);
  migrateSeedUrls(db);
  dbGlobal.__linknestDbs.set(dbPath, db);
  return db;
}

export function closeAllDbs(): void {
  if (!dbGlobal.__linknestDbs) return;
  for (const db of dbGlobal.__linknestDbs.values()) {
    db.close();
  }
  dbGlobal.__linknestDbs.clear();
}

export function nowIso(): string {
  return new Date().toISOString();
}
