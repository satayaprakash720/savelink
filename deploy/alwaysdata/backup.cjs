#!/usr/bin/env node
"use strict";

/**
 * Consistent SQLite backup for SaveLink on AlwaysData (or any Linux host).
 *
 * Usage (from the deployed savelink directory):
 *   node backup.cjs [--keep 7] [--out /home/<account>/savelink-backups]
 *
 * - Reads DATABASE_PATH env, or falls back to ~/savelink-data/linknest.db.
 * - Uses SQLite VACUUM INTO to write a transactionally consistent copy even
 *   while the site is running in WAL mode.
 * - Verifies the copy with PRAGMA quick_check before rotating old backups.
 * - Keeps the newest --keep copies (default 7) and prunes older ones.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

function argValue(flag, fallback) {
  const index = process.argv.indexOf(flag);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  return fallback;
}

const keep = Math.max(1, Number.parseInt(argValue("--keep", "7"), 10) || 7);
const databasePath = path.resolve(
  process.env.DATABASE_PATH || path.join(os.homedir(), "savelink-data", "linknest.db"),
);
const outDir = path.resolve(
  argValue("--out", process.env.BACKUP_DIR || path.join(os.homedir(), "savelink-backups")),
);

if (!fs.existsSync(databasePath)) {
  console.error(`[backup] Database not found: ${databasePath}`);
  process.exit(1);
}

function openDatabase() {
  const Database = require("better-sqlite3");
  const nativeBinding = path.join(
    __dirname,
    "native",
    "sqlite",
    `better_sqlite3-v${process.versions.modules}.node`,
  );
  if (fs.existsSync(nativeBinding)) {
    return new Database(databasePath, { nativeBinding });
  }
  return new Database(databasePath);
}

fs.mkdirSync(outDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const destination = path.join(outDir, `linknest-${stamp}.db`);
if (fs.existsSync(destination)) {
  console.error(`[backup] Destination already exists: ${destination}`);
  process.exit(1);
}

let db;
try {
  db = openDatabase();
  db.pragma("busy_timeout = 10000");
  db.prepare("VACUUM INTO ?").run(destination);
} catch (error) {
  console.error(`[backup] Snapshot failed: ${error.message}`);
  process.exit(1);
} finally {
  db?.close();
}

const check = openDatabaseAt(destination);
function openDatabaseAt(file) {
  const Database = require("better-sqlite3");
  const nativeBinding = path.join(
    __dirname,
    "native",
    "sqlite",
    `better_sqlite3-v${process.versions.modules}.node`,
  );
  if (fs.existsSync(nativeBinding)) {
    return new Database(file, { readonly: true, nativeBinding });
  }
  return new Database(file, { readonly: true });
}

let quickCheck = "unknown";
let itemCount = "?";
try {
  quickCheck = String(check.pragma("quick_check", { simple: true }));
  try {
    itemCount = String(check.prepare("SELECT COUNT(*) AS c FROM items").get().c);
  } catch {
    itemCount = "n/a";
  }
} finally {
  check.close();
}

if (quickCheck !== "ok") {
  fs.rmSync(destination, { force: true });
  console.error(`[backup] Snapshot failed quick_check (${quickCheck}); removed ${destination}`);
  process.exit(1);
}

const backups = fs
  .readdirSync(outDir)
  .filter((name) => /^linknest-.*\.db$/.test(name))
  .sort()
  .reverse();
for (const old of backups.slice(keep)) {
  fs.rmSync(path.join(outDir, old), { force: true });
}

const bytes = fs.statSync(destination).size;
console.log(
  `[backup] Wrote ${destination} (${(bytes / 1024).toFixed(0)} KiB, ${itemCount} items, quick_check ok); keeping ${Math.min(backups.length, keep)} snapshot(s).`,
);
