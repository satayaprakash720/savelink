#!/usr/bin/env node
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS helper run directly by Node from systemd/install scripts */
"use strict";

/**
 * SaveLink backup helper.
 *
 * Runs on the Oracle VM (and in unit tests) with the app's own
 * better-sqlite3 module. It does the SQLite- and filesystem-aware parts of the
 * backup pipeline so the shell scripts stay small:
 *
 *   stage         Take a consistent online snapshot of linknest.db, classify
 *                 uploaded files into "permanent" (<= threshold) and "live
 *                 large" (> threshold and not expired), hardlink them into a
 *                 staging tree and write a manifest per stream.
 *   verify        Check a restored database + manifest (PRAGMA integrity_check,
 *                 SHA-256 of the DB file, every table's row count, manifest vs
 *                 shared_files consistency) and compare restored sample files
 *                 against the live copies by SHA-256.
 *   pick-samples  Deterministically pick a few files to include in the weekly
 *                 restore drill (bounded by count and bytes).
 *   snapshot-id   Read `restic snapshots --json` from stdin and print the id.
 */

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");

const DEFAULT_THRESHOLD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
const DEFAULT_SAMPLE_FILES = 5;
const DEFAULT_SAMPLE_MAX_BYTES = 512 * 1024 * 1024; // 512 MB
const DB_FILE_NAME = "linknest.db";
const MANIFEST_FILE_NAME = "manifest.json";

const TABLES_SQL =
  "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name";
const COMPLETE_FILES_SQL =
  "SELECT id, user_id, name, size_bytes, storage_name, share_token, expires_at " +
  "FROM shared_files WHERE status = 'complete' ORDER BY id";

class ToolError extends Error {}

function fail(message) {
  throw new ToolError(message);
}

function loadBetterSqlite3() {
  const candidates = [
    process.env.SAVELINK_APP_DIR &&
      path.join(process.env.SAVELINK_APP_DIR, "node_modules", "better-sqlite3"),
    "/srv/savelink/app/node_modules/better-sqlite3",
    path.resolve(__dirname, "..", "..", "node_modules", "better-sqlite3"),
    "better-sqlite3",
  ].filter(Boolean);
  const errors = [];
  for (const candidate of candidates) {
    try {
      const requireFrom =
        candidate === "better-sqlite3"
          ? require
          : createRequire(path.join(path.resolve(candidate, ".."), "savelink-noop.js"));
      return requireFrom(candidate);
    } catch (error) {
      errors.push(`${candidate}: ${error.message}`);
    }
  }
  fail(`Could not load better-sqlite3 (run under the app's Node install).\n${errors.join("\n")}`);
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const args = { _: [] };
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (token === "--expect") {
      const value = rest[i + 1];
      if (!value) fail("--expect requires a file name");
      (args.expect ||= []).push(value);
      i += 1;
      continue;
    }
    if (token.startsWith("--")) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        args[body.slice(0, eq)] = body.slice(eq + 1);
        continue;
      }
      const next = rest[i + 1];
      if (next === undefined || next.startsWith("--")) {
        args[body] = true;
      } else {
        args[body] = next;
        i += 1;
      }
      continue;
    }
    args._.push(token);
  }
  return { command, args };
}

function requireArg(args, name) {
  const value = args[name];
  if (typeof value !== "string" || value.length === 0) fail(`Missing required --${name}`);
  return value;
}

function parseInteger(value, fallback, name, { min = 0 } = {}) {
  if (value === undefined) return fallback;
  const parsed = typeof value === "number" ? value : Number(String(value));
  if (!Number.isSafeInteger(parsed) || parsed < min) {
    fail(`--${name} must be an integer >= ${min} (got ${JSON.stringify(value)})`);
  }
  return parsed;
}

function assertSafeStorageName(storageName) {
  if (
    typeof storageName !== "string" ||
    storageName.length === 0 ||
    storageName.length > 255 ||
    storageName === "." ||
    storageName === ".." ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(storageName)
  ) {
    fail(`Refusing unsafe storage_name in shared_files: ${JSON.stringify(storageName)}`);
  }
  return storageName;
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.allocUnsafe(4 * 1024 * 1024);
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (read === 0) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function writeJsonFile(filePath, value) {
  const temp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temp, filePath);
}

function readManifest(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    fail(`Cannot read manifest ${filePath}: ${error.message}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch (error) {
    fail(`Manifest ${filePath} is not valid JSON: ${error.message}`);
  }
  if (!manifest || manifest.version !== 1 || !Array.isArray(manifest.files)) {
    fail(`Manifest ${filePath} has an unexpected shape`);
  }
  return manifest;
}

function normalizeExpiresAt(value) {
  return value === null || value === undefined || value === "" ? null : String(value);
}

function isLiveLargeFile(entry, nowMs) {
  if (entry.expires_at === null) return true;
  const expires = Date.parse(entry.expires_at);
  return Number.isFinite(expires) && expires > nowMs;
}

function tableRowCounts(db) {
  const tables = db.prepare(TABLES_SQL).all().map((row) => row.name);
  const counts = {};
  for (const table of tables) {
    const quoted = `"${String(table).replace(/"/g, '""')}"`;
    counts[table] = db.prepare(`SELECT COUNT(*) AS count FROM ${quoted}`).get().count;
  }
  return { tables, counts };
}

function sqliteIntegrityCheck(db) {
  const rows = db.pragma("integrity_check");
  const ok =
    Array.isArray(rows) &&
    rows.length === 1 &&
    rows[0] &&
    (rows[0].integrity_check === "ok" || rows[0].integrity_check === 1);
  return { ok, details: rows };
}

/* ------------------------------------------------------------------ stage */

async function stage(args) {
  const dbPath = path.resolve(requireArg(args, "db"));
  const filesDir = path.resolve(requireArg(args, "files-dir"));
  const stageRoot = path.resolve(requireArg(args, "stage-root"));
  const threshold = parseInteger(args.threshold, DEFAULT_THRESHOLD_BYTES, "threshold", { min: 1 });

  if (!fs.existsSync(dbPath)) fail(`Database not found: ${dbPath}`);
  if (!fs.existsSync(filesDir)) fail(`Files directory not found: ${filesDir}`);

  const permanentDir = path.join(stageRoot, "permanent");
  const largeDir = path.join(stageRoot, "large");
  fs.mkdirSync(stageRoot, { recursive: true });
  for (const dir of [permanentDir, largeDir]) {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, "files"), { recursive: true });
  }

  const Database = loadBetterSqlite3();
  const snapshotDbPath = path.join(permanentDir, DB_FILE_NAME);

  // better-sqlite3's backup() wraps SQLite's online backup API: the copy is
  // transactionally consistent even while the live server keeps writing.
  const live = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    live.pragma("busy_timeout = 30000");
    await live.backup(snapshotDbPath);
  } finally {
    live.close();
  }

  // Normalize the snapshot to rollback-journal mode so it is a single
  // standalone file with no -wal/-shm companions, then inspect it.
  let rowCounts;
  let rows;
  let snapshotIntegrity;
  {
    const snapshot = new Database(snapshotDbPath);
    try {
      snapshot.pragma("journal_mode = DELETE");
      snapshotIntegrity = sqliteIntegrityCheck(snapshot);
      if (!snapshotIntegrity.ok) {
        fail(
          `Snapshot failed PRAGMA integrity_check: ${JSON.stringify(snapshotIntegrity.details)}`,
        );
      }
      const stats = tableRowCounts(snapshot);
      rowCounts = stats.counts;
      rows = stats.tables.includes("shared_files")
        ? snapshot.prepare(COMPLETE_FILES_SQL).all()
        : [];
    } finally {
      snapshot.close();
    }
  }
  for (const suffix of ["-wal", "-shm", "-journal"]) {
    fs.rmSync(`${snapshotDbPath}${suffix}`, { force: true });
  }

  const nowMs = Date.now();
  const permanentFiles = [];
  const largeFiles = [];
  let permanentBytes = 0;
  let largeBytes = 0;

  for (const row of rows) {
    const storageName = assertSafeStorageName(row.storage_name);
    const sizeBytes = row.size_bytes;
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
      fail(`Invalid size_bytes for file ${row.id}: ${JSON.stringify(sizeBytes)}`);
    }
    const entry = {
      id: row.id,
      user_id: row.user_id,
      name: row.name,
      size_bytes: sizeBytes,
      storage_name: storageName,
      share_token: row.share_token ?? null,
      expires_at: normalizeExpiresAt(row.expires_at),
    };

    const source = path.join(filesDir, storageName);
    let stat;
    try {
      stat = fs.lstatSync(source);
    } catch {
      fail(`Uploaded file missing from disk for complete shared_files row ${row.id}: ${source}`);
    }
    if (!stat.isFile()) {
      fail(`Uploaded file is not a regular file for shared_files row ${row.id}: ${source}`);
    }
    if (stat.size !== sizeBytes) {
      fail(
        `Uploaded file size mismatch for ${storageName}: DB says ${sizeBytes} bytes, disk has ${stat.size}`,
      );
    }

    const isLarge = sizeBytes > threshold;
    if (isLarge && !isLiveLargeFile(entry, nowMs)) {
      // Expired large file: excluded from new backups so the history purge can
      // reclaim it. The app's cleanup worker deletes the bytes separately.
      continue;
    }

    const destDir = isLarge ? largeDir : permanentDir;
    const dest = path.join(destDir, "files", storageName);
    try {
      // Hardlinks make every 5-minute run cheap (no 5+ GB copy) and keep the
      // bytes readable for restic even if the live file is deleted mid-backup.
      fs.linkSync(source, dest);
    } catch (error) {
      if (error && error.code === "EXDEV") {
        process.stderr.write(
          `warning: staging directory is on a different filesystem than ${filesDir}; copying ${storageName}\n`,
        );
        fs.copyFileSync(source, dest);
      } else {
        throw error;
      }
    }

    if (isLarge) {
      largeFiles.push(entry);
      largeBytes += sizeBytes;
    } else {
      permanentFiles.push(entry);
      permanentBytes += sizeBytes;
    }
  }

  const generatedAt = new Date(nowMs).toISOString();
  const dbSha256 = sha256File(snapshotDbPath);
  const dbSizeBytes = fs.statSync(snapshotDbPath).size;

  const permanentManifest = {
    version: 1,
    kind: "permanent",
    generated_at: generatedAt,
    threshold_bytes: threshold,
    db: {
      file: DB_FILE_NAME,
      sha256: dbSha256,
      size_bytes: dbSizeBytes,
      integrity_check: "ok",
      row_counts: rowCounts,
    },
    files: permanentFiles,
  };
  writeJsonFile(path.join(permanentDir, MANIFEST_FILE_NAME), permanentManifest);

  const largeManifest = {
    version: 1,
    kind: "large",
    generated_at: generatedAt,
    threshold_bytes: threshold,
    files: largeFiles,
  };
  writeJsonFile(path.join(largeDir, MANIFEST_FILE_NAME), largeManifest);

  const summary = {
    ok: true,
    generated_at: generatedAt,
    threshold_bytes: threshold,
    permanent: {
      files: permanentFiles.length,
      bytes: permanentBytes,
      db_sha256: dbSha256,
      db_bytes: dbSizeBytes,
      tables: Object.keys(rowCounts).length,
      rows: Object.values(rowCounts).reduce((sum, count) => sum + count, 0),
    },
    large: {
      files: largeFiles.length,
      bytes: largeBytes,
    },
  };
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

/* ----------------------------------------------------------------- verify */

function verify(args) {
  const dbPath = path.resolve(requireArg(args, "db"));
  const manifestPath = path.resolve(requireArg(args, "manifest"));
  const restoredFilesDir = args["restored-files-dir"]
    ? path.resolve(String(args["restored-files-dir"]))
    : null;
  const liveFilesDir = args["live-files-dir"] ? path.resolve(String(args["live-files-dir"])) : null;
  const expects = Array.isArray(args.expect) ? args.expect : [];
  const allFiles = args["all-files"] === true;
  const manifest = readManifest(manifestPath);

  if (manifest.kind !== "permanent") fail(`Expected a permanent manifest, got kind=${manifest.kind}`);
  if (!manifest.db || typeof manifest.db.sha256 !== "string" || !manifest.db.row_counts) {
    fail("Manifest is missing database metadata");
  }
  if (!fs.existsSync(dbPath)) fail(`Restored database not found: ${dbPath}`);

  const dbSha256 = sha256File(dbPath);
  if (dbSha256 !== manifest.db.sha256) {
    fail(
      `Database SHA-256 mismatch: manifest has ${manifest.db.sha256}, restored file has ${dbSha256}`,
    );
  }

  const Database = loadBetterSqlite3();
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  let integrity;
  let tables;
  let counts;
  let completeRows;
  try {
    db.pragma("busy_timeout = 5000");
    integrity = sqliteIntegrityCheck(db);
    if (!integrity.ok) {
      fail(`Restored database failed PRAGMA integrity_check: ${JSON.stringify(integrity.details)}`);
    }
    const stats = tableRowCounts(db);
    tables = stats.tables;
    counts = stats.counts;
    completeRows = tables.includes("shared_files") ? db.prepare(COMPLETE_FILES_SQL).all() : [];
  } finally {
    db.close();
  }

  const expectedCounts = manifest.db.row_counts;
  const rowMismatches = [];
  for (const [table, expected] of Object.entries(expectedCounts)) {
    if (!(table in counts)) {
      rowMismatches.push({ table, expected, actual: null });
    } else if (counts[table] !== expected) {
      rowMismatches.push({ table, expected, actual: counts[table] });
    }
  }
  for (const table of tables) {
    if (!(table in expectedCounts)) {
      rowMismatches.push({ table, expected: null, actual: counts[table] });
    }
  }
  if (rowMismatches.length > 0) {
    fail(`Table row counts do not match the manifest: ${JSON.stringify(rowMismatches)}`);
  }

  const filesByStorage = new Map();
  for (const entry of manifest.files) {
    assertSafeStorageName(entry.storage_name);
    if (!Number.isSafeInteger(entry.size_bytes) || entry.size_bytes < 0) {
      fail(`Manifest file has invalid size: ${entry.storage_name}`);
    }
    if (entry.size_bytes > manifest.threshold_bytes) {
      fail(
        `Manifest lists a large file in the permanent stream: ${entry.storage_name} (${entry.size_bytes} bytes > ${manifest.threshold_bytes})`,
      );
    }
    filesByStorage.set(entry.storage_name, entry);
  }

  // Every permanent file in the manifest must still have its row in the DB
  // snapshot (consistency between linknest.db and the files copied beside it).
  const dbRowsByStorage = new Map(completeRows.map((row) => [row.storage_name, row]));
  const missingDbRows = [];
  const mismatchedRows = [];
  for (const entry of manifest.files) {
    const row = dbRowsByStorage.get(entry.storage_name);
    if (!row) {
      missingDbRows.push(entry.storage_name);
      continue;
    }
    if (
      row.id !== entry.id ||
      row.user_id !== entry.user_id ||
      row.size_bytes !== entry.size_bytes ||
      normalizeExpiresAt(row.expires_at) !== normalizeExpiresAt(entry.expires_at)
    ) {
      mismatchedRows.push(entry.storage_name);
    }
  }
  if (missingDbRows.length > 0) {
    fail(`Manifest files missing from restored database: ${JSON.stringify(missingDbRows.slice(0, 10))}`);
  }
  if (mismatchedRows.length > 0) {
    fail(`Manifest files disagree with restored database rows: ${JSON.stringify(mismatchedRows.slice(0, 10))}`);
  }

  const namesToCheck = allFiles
    ? manifest.files.map((entry) => entry.storage_name)
    : expects.slice();
  for (const name of namesToCheck) {
    assertSafeStorageName(name);
    if (!filesByStorage.has(name)) fail(`Sample file is not in the manifest: ${name}`);
  }
  if (namesToCheck.length > 0 && !restoredFilesDir) {
    fail("--restored-files-dir is required when verifying files");
  }

  const verified = [];
  let liveCompared = 0;
  let liveMissing = 0;
  let liveMismatchSkipped = 0;
  for (const name of namesToCheck) {
    const entry = filesByStorage.get(name);
    const restoredPath = path.join(restoredFilesDir, entry.storage_name);
    let stat;
    try {
      stat = fs.lstatSync(restoredPath);
    } catch {
      fail(`Restored file missing: ${restoredPath}`);
    }
    if (!stat.isFile()) fail(`Restored file is not a regular file: ${restoredPath}`);
    if (stat.size !== entry.size_bytes) {
      fail(
        `Restored file size mismatch for ${entry.storage_name}: manifest ${entry.size_bytes}, restored ${stat.size}`,
      );
    }
    const restoredSha256 = sha256File(restoredPath);
    let liveSha256 = null;
    let liveState = "not-checked";
    if (liveFilesDir) {
      const livePath = path.join(liveFilesDir, entry.storage_name);
      if (fs.existsSync(livePath) && fs.lstatSync(livePath).isFile()) {
        liveSha256 = sha256File(livePath);
        if (liveSha256 !== restoredSha256) {
          fail(
            `SHA-256 mismatch for ${entry.storage_name}: restored ${restoredSha256}, live ${liveSha256}`,
          );
        }
        liveState = "match";
        liveCompared += 1;
      } else {
        liveState = "missing-live";
        liveMissing += 1;
      }
    } else {
      liveMismatchSkipped += 1;
    }
    verified.push({
      storage_name: entry.storage_name,
      size_bytes: entry.size_bytes,
      sha256: restoredSha256,
      live_state: liveState,
      live_sha256: liveSha256,
    });
  }

  const summary = {
    ok: true,
    integrity_check: "ok",
    db_sha256: dbSha256,
    tables: tables.length,
    rows: Object.values(counts).reduce((sum, count) => sum + count, 0),
    files_in_manifest: manifest.files.length,
    files_checked: verified.length,
    live_hash_matches: liveCompared,
    live_hash_missing: liveMissing,
    live_compare_skipped: liveMismatchSkipped,
    verified,
  };
  process.stdout.write(`${JSON.stringify(summary)}\n`);
}

/* ----------------------------------------------------------- pick-samples */

function pickSamples(args) {
  const manifest = readManifest(path.resolve(requireArg(args, "manifest")));
  if (manifest.kind !== "permanent") fail(`Expected a permanent manifest, got kind=${manifest.kind}`);
  const maxFiles = parseInteger(args["max-files"], DEFAULT_SAMPLE_FILES, "max-files", { min: 1 });
  const maxBytes = parseInteger(args["max-bytes"], DEFAULT_SAMPLE_MAX_BYTES, "max-bytes", {
    min: 1,
  });

  const files = manifest.files
    .slice()
    .sort(
      (a, b) =>
        a.size_bytes - b.size_bytes || String(a.storage_name).localeCompare(String(b.storage_name)),
    );
  if (files.length === 0) return;

  // Deterministic picks: smallest, largest, then evenly spaced middle files.
  const candidateIndexes = [];
  const addIndex = (index) => {
    if (index >= 0 && index < files.length && !candidateIndexes.includes(index)) {
      candidateIndexes.push(index);
    }
  };
  addIndex(0);
  addIndex(files.length - 1);
  const middleSlots = Math.max(0, maxFiles - candidateIndexes.length);
  for (let slot = 1; slot <= middleSlots; slot += 1) {
    addIndex(Math.floor((slot * files.length) / (middleSlots + 1)));
  }

  const selected = [];
  let totalBytes = 0;
  for (const index of candidateIndexes) {
    if (selected.length >= maxFiles) break;
    const entry = files[index];
    const size = entry.size_bytes;
    // Always take at least one file (even if it exceeds the soft byte budget).
    if (selected.length > 0 && totalBytes + size > maxBytes) continue;
    selected.push(entry);
    totalBytes += size;
  }
  process.stdout.write(selected.map((entry) => entry.storage_name).join("\n"));
  if (selected.length > 0) process.stdout.write("\n");
}

/* ------------------------------------------------------------ snapshot-id */

function snapshotId() {
  let input = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    input += chunk;
  });
  process.stdin.on("end", () => {
    let parsed;
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      process.stderr.write(`error: invalid restic snapshots JSON: ${error.message}\n`);
      process.exit(1);
    }
    const id = Array.isArray(parsed) && parsed[0] && (parsed[0].id || parsed[0].short_id);
    if (!id) {
      process.stderr.write("error: no matching restic snapshot found\n");
      process.exit(1);
    }
    process.stdout.write(`${id}\n`);
  });
  process.stdin.resume();
}

/* ------------------------------------------------------------------- main */

async function main() {
  const { command, args } = parseArgs(process.argv.slice(2));
  if (!command || command === "--help" || command === "-h") {
    process.stderr.write(
      "usage: savelink-db-tool.cjs <stage|verify|pick-samples|snapshot-id> [options]\n",
    );
    process.exit(command ? 0 : 2);
  }
  switch (command) {
    case "stage":
      await stage(args);
      break;
    case "verify":
      verify(args);
      break;
    case "pick-samples":
      pickSamples(args);
      break;
    case "snapshot-id":
      snapshotId();
      break;
    default:
      fail(`Unknown command: ${command}`);
  }
}

main().catch((error) => {
  const message = error instanceof ToolError ? error.message : error && error.stack ? error.stack : String(error);
  process.stderr.write(`error: ${message}\n`);
  process.exit(1);
});
