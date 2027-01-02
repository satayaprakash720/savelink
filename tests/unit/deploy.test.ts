import { spawnSync, type SpawnSyncReturns } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { GET as healthGET } from "@/app/api/health/route";

const REPO_ROOT = process.cwd();
const DEPLOY_DIR = path.join(REPO_ROOT, "deploy");
const TOOL_PATH = path.join(DEPLOY_DIR, "scripts", "savelink-db-tool.cjs");
const BACKUP_SCRIPT = path.join(DEPLOY_DIR, "scripts", "savelink-backup");
const RESTORE_CHECK_SCRIPT = path.join(DEPLOY_DIR, "scripts", "savelink-restore-check");
const RESTORE_SCRIPT = path.join(DEPLOY_DIR, "scripts", "savelink-restore");

const SMALL_A = "11111111-1111-4111-8111-111111111111.bin";
const SMALL_B = "22222222-2222-4222-8222-222222222222.bin";
const LARGE_LIVE = "33333333-3333-4333-8333-333333333333.bin";
const LARGE_NO_EXPIRY = "44444444-4444-4444-8444-444444444444.bin";
const LARGE_EXPIRED = "55555555-5555-4555-8555-555555555555.bin";
const UPLOADING = "66666666-6666-4666-8666-666666666666.bin";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function readText(relativePath: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8").replace(/\r\n/g, "\n");
}

function sha256File(filePath: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function toPosixPath(filePath: string): string {
  if (process.platform !== "win32") return filePath;
  return filePath
    .replace(/\\/g, "/")
    .replace(/^([A-Za-z]):\//, (_match, drive: string) => `/${drive.toLowerCase()}/`);
}

function findBash(): string | null {
  if (process.platform === "win32") {
    for (const candidate of [
      "C:\\Program Files\\Git\\bin\\bash.exe",
      "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
    ]) {
      if (fs.existsSync(candidate)) return candidate;
    }
  }
  const probe = spawnSync("bash", ["--version"], { encoding: "utf8" });
  return probe.status === 0 ? "bash" : null;
}

const bashPath = findBash();

type SeededFile = {
  id: string;
  storage: string;
  content: Buffer;
  sizeBytes: number;
  status: "complete" | "uploading";
  expiresAt: string | null;
};

type DataFixture = {
  root: string;
  dataDir: string;
  filesDir: string;
  dbPath: string;
  stageRoot: string;
  files: Record<string, SeededFile>;
};

function createDb(dbPath: string): Database.Database {
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS shared_files (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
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
  `);
  return db;
}

function insertFileRow(
  db: Database.Database,
  file: {
    id: string;
    storage: string;
    sizeBytes: number;
    status: "complete" | "uploading";
    expiresAt: string | null;
  },
): void {
  db.prepare(
    `INSERT INTO shared_files
      (id, user_id, name, mime_type, size_bytes, chunk_size, total_chunks, uploaded_bytes,
       status, storage_name, share_token, expires_at, created_at, completed_at)
     VALUES (?, 'user-1', ?, 'application/octet-stream', ?, 33554432, 1, ?, ?, ?, NULL, ?, ?, ?)`,
  ).run(
    file.id,
    `${file.id}.bin`,
    file.sizeBytes,
    file.status === "complete" ? file.sizeBytes : 0,
    file.status,
    file.storage,
    file.expiresAt,
    new Date("2026-01-01T00:00:00.000Z").toISOString(),
    file.status === "complete" ? new Date("2026-01-01T00:00:00.000Z").toISOString() : null,
  );
}

/**
 * Builds a small SaveLink-like data directory:
 *  - SMALL_A (5 bytes) + SMALL_B (7 bytes): permanent
 *  - LARGE_LIVE (20 bytes, expires in 1 day): live large
 *  - LARGE_NO_EXPIRY (12 bytes, expires_at NULL): live large
 *  - LARGE_EXPIRED (30 bytes, expired): excluded from backups
 *  - UPLOADING (50 bytes, status=uploading): excluded from backups
 * Threshold used by tests: 10 bytes.
 */
function createDataFixture(): DataFixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "savelink-deploy-test-"));
  tempDirs.push(root);
  const dataDir = path.join(root, "data");
  const filesDir = path.join(dataDir, "files");
  const dbPath = path.join(dataDir, "linknest.db");
  const stageRoot = path.join(root, "backup-stage");
  fs.mkdirSync(filesDir, { recursive: true });
  fs.mkdirSync(path.join(root, "tmp"), { recursive: true });

  const now = Date.now();
  const defs: Array<Omit<SeededFile, "sizeBytes">> = [
    { id: "file-small", storage: SMALL_A, content: Buffer.from("hello"), status: "complete", expiresAt: null },
    {
      id: "file-second",
      storage: SMALL_B,
      content: Buffer.from("second!"),
      status: "complete",
      expiresAt: null,
    },
    {
      id: "file-large-live",
      storage: LARGE_LIVE,
      content: Buffer.alloc(20, 0x41),
      status: "complete",
      expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
    },
    {
      id: "file-large-no-expiry",
      storage: LARGE_NO_EXPIRY,
      content: Buffer.alloc(12, 0x42),
      status: "complete",
      expiresAt: null,
    },
    {
      id: "file-large-expired",
      storage: LARGE_EXPIRED,
      content: Buffer.alloc(30, 0x43),
      status: "complete",
      expiresAt: new Date(now - 60 * 1000).toISOString(),
    },
    {
      id: "file-uploading",
      storage: UPLOADING,
      content: Buffer.alloc(50, 0x44),
      status: "uploading",
      expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
    },
  ];

  const files: Record<string, SeededFile> = {};
  const db = createDb(dbPath);
  try {
    db.prepare("INSERT INTO users (id, name) VALUES ('user-1', 'Harry'), ('user-2', 'Aung')").run();
    for (const def of defs) {
      const seeded: SeededFile = { ...def, sizeBytes: def.content.length };
      files[def.id] = seeded;
      fs.writeFileSync(path.join(filesDir, seeded.storage), seeded.content);
      insertFileRow(db, seeded);
    }
  } finally {
    db.close();
  }

  return { root, dataDir, filesDir, dbPath, stageRoot, files };
}

function runTool(args: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [TOOL_PATH, ...args], {
    encoding: "utf8",
    env: { ...process.env },
  });
}

function stageFixture(fixture: DataFixture, threshold = 10): SpawnSyncReturns<string> {
  return runTool([
    "stage",
    "--db",
    fixture.dbPath,
    "--files-dir",
    fixture.filesDir,
    "--stage-root",
    fixture.stageRoot,
    "--threshold",
    String(threshold),
  ]);
}

function copyPermanentAsRestored(fixture: DataFixture): {
  restoredDir: string;
  restoredDb: string;
  restoredManifest: string;
  restoredFiles: string;
  manifest: {
    files: Array<{ storage_name: string; size_bytes: number; [key: string]: unknown }>;
    db: { sha256: string; row_counts: Record<string, number>; [key: string]: unknown };
  };
} {
  const restoredDir = path.join(fixture.root, "restored-permanent");
  fs.cpSync(path.join(fixture.stageRoot, "permanent"), restoredDir, { recursive: true });
  const restoredDb = path.join(restoredDir, "linknest.db");
  const restoredManifestPath = path.join(restoredDir, "manifest.json");
  return {
    restoredDir,
    restoredDb,
    restoredManifest: restoredManifestPath,
    restoredFiles: path.join(restoredDir, "files"),
    manifest: JSON.parse(fs.readFileSync(restoredManifestPath, "utf8")),
  };
}

/* ====================================================================== */

describe("SaveLink deployment files", () => {
  it("ships systemd units, Litestream config, env templates and installer", () => {
    const savelinkService = readText("deploy/systemd/savelink.service");
    expect(savelinkService).toContain("User=savelink");
    expect(savelinkService).toContain("EnvironmentFile=/etc/savelink/savelink.env");
    expect(savelinkService).toContain("-H 127.0.0.1 -p 3000");
    expect(savelinkService).toContain("Restart=always");
    expect(savelinkService).toContain("ReadWritePaths=/srv/savelink/data");
    expect(savelinkService).not.toMatch(/User=root/);

    const litestreamService = readText("deploy/systemd/litestream.service");
    expect(litestreamService).toContain("EnvironmentFile=/etc/savelink/backup.env");
    expect(litestreamService).toContain(
      "ExecStart=/usr/local/bin/litestream replicate -config /etc/litestream.yml",
    );
    expect(litestreamService).toContain("Restart=always");

    const backupService = readText("deploy/systemd/savelink-backup.service");
    expect(backupService).toContain("Type=oneshot");
    expect(backupService).toContain("EnvironmentFile=/etc/savelink/backup.env");
    expect(backupService).toContain("ExecStart=/usr/local/bin/savelink-backup");

    const backupTimer = readText("deploy/systemd/savelink-backup.timer");
    expect(backupTimer).toContain("OnUnitActiveSec=5min");
    expect(backupTimer).toContain("Persistent=true");
    expect(backupTimer).toContain("Unit=savelink-backup.service");
    expect(backupTimer).toContain("WantedBy=timers.target");

    const restoreService = readText("deploy/systemd/savelink-restore-check.service");
    expect(restoreService).toContain("Type=oneshot");
    expect(restoreService).toContain("ExecStart=/usr/local/bin/savelink-restore-check");

    const restoreTimer = readText("deploy/systemd/savelink-restore-check.timer");
    expect(restoreTimer).toContain("OnCalendar=Sun *-*-* 04:00:00");
    expect(restoreTimer).toContain("Persistent=true");
    expect(restoreTimer).toContain("Unit=savelink-restore-check.service");

    const litestreamYml = readText("deploy/litestream.yml");
    expect(litestreamYml).toContain("type: s3");
    expect(litestreamYml).toContain("path: /srv/savelink/data/linknest.db");
    expect(litestreamYml).toContain("bucket: ${LITESTREAM_BUCKET}");
    expect(litestreamYml).toContain("path: ${LITESTREAM_PATH}");
    expect(litestreamYml).toContain("endpoint: ${LITESTREAM_ENDPOINT}");
    expect(litestreamYml).toContain("access-key-id: ${LITESTREAM_ACCESS_KEY_ID}");
    expect(litestreamYml).toContain("force-path-style: true");

    const appEnv = readText("deploy/env/savelink.env.example");
    for (const key of [
      "DATABASE_PATH=/srv/savelink/data/linknest.db",
      "FILE_STORAGE_DIR=/srv/savelink/data/files",
      "OAUTH_BASE_URL=",
      "COOKIE_SECURE=true",
      "GOOGLE_CLIENT_ID=",
      "GOOGLE_CLIENT_SECRET=",
      "GITHUB_CLIENT_ID=",
      "GITHUB_CLIENT_SECRET=",
    ]) {
      expect(appEnv).toContain(key);
    }
    expect(appEnv).not.toMatch(/^ALLOW_PRIVATE_URLS=true/m);
    expect(appEnv).not.toMatch(/^NEXT_PUBLIC_DEMO_ENABLED=true/m);

    const backupEnv = readText("deploy/env/backup.env.example");
    for (const key of [
      "LITESTREAM_ACCESS_KEY_ID=",
      "LITESTREAM_SECRET_ACCESS_KEY=",
      "LITESTREAM_BUCKET=",
      "LITESTREAM_ENDPOINT=",
      "LITESTREAM_PATH=",
      "RESTIC_PASSWORD_FILE=/etc/savelink/restic-password",
      "RESTIC_B2_REPOSITORY=",
      "RESTIC_B2_ACCESS_KEY_ID=",
      "RESTIC_B2_SECRET_ACCESS_KEY=",
      "RESTIC_R2_REPOSITORY=",
      "RESTIC_R2_ACCESS_KEY_ID=",
      "RESTIC_R2_SECRET_ACCESS_KEY=",
      "RESTIC_R2_REGION=auto",
      "HEALTHCHECKS_BACKUP_PING_URL=",
      "HEALTHCHECKS_RESTORE_PING_URL=",
      "SAVELINK_BACKUP_PROVIDERS=b2,r2",
    ]) {
      expect(backupEnv).toContain(key);
    }

    const installer = readText("deploy/scripts/install.sh");
    expect(installer).toContain("apt-get install -y");
    expect(installer).toContain("deb.nodesource.com/setup_22.x");
    expect(installer).toContain("litestream/releases/download");
    expect(installer).toContain("tailscale.com/install.sh");
    expect(installer).toContain("npm ci");
    expect(installer).toContain("npm run build");
    expect(installer).toContain("/usr/local/bin/savelink-backup");
    expect(installer).toContain("/usr/local/bin/savelink-restore-check");
    expect(installer).toContain("/usr/local/bin/savelink-db-tool.cjs");
    expect(installer).toContain("/etc/litestream.yml");
    expect(installer).toContain("openssl rand -base64 32 > \"$ETC_DIR/restic-password\"");
    expect(installer).toContain("tailscale funnel --bg 3000");
    expect(installer).toContain("systemctl enable --now litestream savelink");
    expect(installer).toContain("systemctl enable --now savelink-backup.timer savelink-restore-check.timer");
    // Existing configuration and data directories must never be overwritten.
    expect(installer).toContain("if [ ! -f \"$ETC_DIR/savelink.env\" ]");
    expect(installer).toContain("if [ ! -f \"$ETC_DIR/backup.env\" ]");
    expect(installer).toContain("if [ ! -f \"$ETC_DIR/restic-password\" ]");
    expect(installer).not.toContain("--delete /srv/savelink/data");
  });

  it("encodes the backup policy and retention in the scripts", () => {
    const backup = readText("deploy/scripts/savelink-backup");
    expect(backup).toContain("--tag permanent");
    expect(backup).toContain("--keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune");
    expect(backup).toContain("--tag large");
    expect(backup).toContain("--keep-last 2 --prune");
    expect(backup).toContain("HEALTHCHECKS_BACKUP_PING_URL");
    expect(backup).toContain('ping_url "$PING_URL" "fail"');
    expect(backup).toContain('ping_url "$PING_URL" "start"');
    expect(backup).toContain("flock -n 9");
    expect(backup).toContain("--init");

    const lib = readText("deploy/scripts/savelink-backup-lib.sh");
    expect(lib).toContain("RESTIC_B2_REPOSITORY");
    expect(lib).toContain("RESTIC_R2_REPOSITORY");
    expect(lib).toContain("AWS_DEFAULT_REGION");
    expect(lib).toContain("curl -fsS -m 15 --retry 2");
    expect(lib).toContain("snapshot-id");

    const restoreCheck = readText("deploy/scripts/savelink-restore-check");
    expect(restoreCheck).toContain("HEALTHCHECKS_RESTORE_PING_URL");
    expect(restoreCheck).toContain("pick-samples");
    expect(restoreCheck).toContain("verify");
    expect(restoreCheck).toContain("--live-files-dir");
    expect(restoreCheck).toContain("--include");

    const restore = readText("deploy/scripts/savelink-restore");
    expect(restore).toContain("restore --verify");
    expect(restore).toContain("--all-files");
    expect(restore).toContain("--force");
    expect(restore).toContain(".retired-");
    expect(restore).toContain("LITESTREAM_PATH=linknest/recovered-");
    expect(restore).toContain("systemctl stop savelink.service litestream.service");
  });

  it("documents the Oracle/Tailscale/Litestream/restic runbook", () => {
    const doc = readText("DEPLOY.md");
    for (const needle of [
      "Oracle Cloud",
      "Always Free",
      "Ampere A1",
      "Ubuntu 24.04",
      "Tailscale",
      "Funnel",
      "Litestream",
      "Backblaze B2",
      "Cloudflare R2",
      "restic",
      "every 5 minutes",
      "7 daily",
      "4 weekly",
      "6 monthly",
      "2 GB",
      "PRAGMA integrity_check",
      "row count",
      "SHA-256",
      "Weekly restore drill",
      "restore drill",
      "Healthchecks.io",
      "UptimeRobot",
      "Boot Volume",
      "Oracle volume backups",
      "Recovery kit",
      "point-in-time",
      "/api/health",
      "savelink-restore",
      "$0",
    ]) {
      expect(doc.toLowerCase()).toContain(needle.toLowerCase());
    }
  });

  it("documents Railway Free without a card and avoids deprecated Config as Code", () => {
    const doc = readText("DEPLOY.md");
    for (const needle of [
      "Railway Free",
      "No Visa or credit/debit card",
      "no credit card required",
      "Credit card validation",
      "skip this option if you have no card",
      "railway.com/verify",
      "Limited Trial",
      "Downgrade to Free",
      "DATABASE_PATH=/data/linknest.db",
      "NEXT_TELEMETRY_DISABLED=1",
      "Generate Domain",
      "railway ssh",
      "railway volume files",
      "Config as Code",
      "deprecated",
      "railway.toml",
      "$5",
      "$1",
      "Hobby",
      "VACUUM INTO",
      "Pro/Enterprise",
      "Option D",
      "section 0B",
      "Still not verified live",
    ]) {
      expect(doc.toLowerCase()).toContain(needle.toLowerCase());
    }
    // The fallback runbook lives in section 0B; old section 0.9/0A.9 links
    // should not survive the Railway/AlwaysData renumbering.
    expect(doc).not.toMatch(/section 0\.9\b|section 0A\.9\b/);
    // Railway deprecated Config as Code (new services cannot opt in), so no
    // railway.toml/railway.json should be committed; .nvmrc pins Node for Railpack.
    expect(fs.existsSync(path.join(REPO_ROOT, "railway.toml"))).toBe(false);
    expect(fs.existsSync(path.join(REPO_ROOT, "railway.json"))).toBe(false);
    expect(readText(".nvmrc").trim()).toBe("22.12.0");
  });

  it("exposes a lightweight unauthenticated health endpoint", async () => {
    const response = healthGET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { ok: boolean; service: string };
    expect(body).toEqual({ ok: true, service: "savelink" });
  });

  it("keeps README in sync with OAuth, the extension and deployment docs", () => {
    const readme = readText("README.md");
    for (const needle of [
      "Continue with Google",
      "Continue with GitHub",
      "GOOGLE_CLIENT_ID",
      "GITHUB_CLIENT_ID",
      "OAUTH_BASE_URL",
      "SaveLink Saver",
      "extension/dist/firefox",
      "Ctrl+Shift+S",
      "Just me",
      "Save page to SaveLink",
      "Save link to SaveLink",
      "DEPLOY.md",
      "extension:build",
      "Railway Free",
      "NEXT_TELEMETRY_DISABLED",
      "DATABASE_PATH=/data/linknest.db",
      "credit/debit card",
      "section 0B",
      "not yet verified",
    ]) {
      expect(readme).toContain(needle);
    }
  });
});

/* ====================================================================== */

describe("SaveLink backup helper (savelink-db-tool.cjs)", () => {
  it("stages a consistent SQLite snapshot and separates permanent vs live large files", () => {
    const fixture = createDataFixture();
    const result = stageFixture(fixture);
    expect(result.status, result.stderr).toBe(0);
    const summary = JSON.parse(result.stdout);
    expect(summary.ok).toBe(true);
    expect(summary.permanent.files).toBe(2);
    expect(summary.permanent.tables).toBe(2);
    expect(summary.permanent.rows).toBe(8); // 2 users + 6 shared_files rows
    expect(summary.permanent.db_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(summary.large.files).toBe(2); // live large + no-expiry large

    const permanentDir = path.join(fixture.stageRoot, "permanent");
    const largeDir = path.join(fixture.stageRoot, "large");
    expect(fs.readdirSync(path.join(permanentDir, "files")).sort()).toEqual([SMALL_A, SMALL_B].sort());
    expect(fs.readdirSync(path.join(largeDir, "files")).sort()).toEqual(
      [LARGE_LIVE, LARGE_NO_EXPIRY].sort(),
    );

    const snapshotPath = path.join(permanentDir, "linknest.db");
    expect(fs.existsSync(`${snapshotPath}-wal`)).toBe(false);
    expect(fs.existsSync(`${snapshotPath}-shm`)).toBe(false);
    expect(fs.existsSync(`${snapshotPath}-journal`)).toBe(false);
    expect(sha256File(snapshotPath)).toBe(summary.permanent.db_sha256);

    const permanentManifest = JSON.parse(
      fs.readFileSync(path.join(permanentDir, "manifest.json"), "utf8"),
    );
    expect(permanentManifest.version).toBe(1);
    expect(permanentManifest.kind).toBe("permanent");
    expect(permanentManifest.threshold_bytes).toBe(10);
    expect(permanentManifest.db.sha256).toBe(summary.permanent.db_sha256);
    expect(permanentManifest.db.row_counts).toEqual({ shared_files: 6, users: 2 });
    expect(permanentManifest.files.map((f: { storage_name: string }) => f.storage_name).sort()).toEqual(
      [SMALL_A, SMALL_B].sort(),
    );
    expect(permanentManifest.files[0]).toMatchObject({
      user_id: "user-1",
      expires_at: null,
    });

    const largeManifest = JSON.parse(fs.readFileSync(path.join(largeDir, "manifest.json"), "utf8"));
    expect(largeManifest.kind).toBe("large");
    expect(largeManifest.files.map((f: { storage_name: string }) => f.storage_name).sort()).toEqual(
      [LARGE_LIVE, LARGE_NO_EXPIRY].sort(),
    );

    const snapshot = new Database(snapshotPath, { readonly: true });
    try {
      expect(snapshot.pragma("integrity_check", { simple: true })).toBe("ok");
      expect(snapshot.pragma("journal_mode", { simple: true })).toBe("delete");
      expect((snapshot.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c).toBe(2);
      expect(
        (snapshot.prepare("SELECT COUNT(*) AS c FROM shared_files").get() as { c: number }).c,
      ).toBe(6);
    } finally {
      snapshot.close();
    }

    // The snapshot is a standalone copy: later writes to the live DB do not
    // change it.
    const live = new Database(fixture.dbPath);
    try {
      live.prepare("INSERT INTO users (id, name) VALUES ('user-3', 'Later')").run();
    } finally {
      live.close();
    }
    const snapshotAgain = new Database(snapshotPath, { readonly: true });
    try {
      expect((snapshotAgain.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c).toBe(2);
    } finally {
      snapshotAgain.close();
    }
  });

  it("refuses complete rows with missing or mismatched files and unsafe storage names", () => {
    const fixture = createDataFixture();
    fs.rmSync(path.join(fixture.filesDir, SMALL_A));
    const missing = stageFixture(fixture);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toContain("missing from disk");

    const fixture2 = createDataFixture();
    fs.writeFileSync(path.join(fixture2.filesDir, SMALL_B), Buffer.from("short"));
    const mismatch = stageFixture(fixture2);
    expect(mismatch.status).not.toBe(0);
    expect(mismatch.stderr).toContain("size mismatch");

    const fixture3 = createDataFixture();
    const db = new Database(fixture3.dbPath);
    try {
      db.prepare("DELETE FROM shared_files").run();
      insertFileRow(db, {
        id: "evil",
        storage: "../escape.bin",
        sizeBytes: 5,
        status: "complete",
        expiresAt: null,
      });
    } finally {
      db.close();
    }
    const unsafe = stageFixture(fixture3);
    expect(unsafe.status).not.toBe(0);
    expect(unsafe.stderr).toContain("unsafe storage_name");
  });

  it("verifies restored DB integrity, row counts, manifest consistency and sample hashes", () => {
    const fixture = createDataFixture();
    expect(stageFixture(fixture).status).toBe(0);
    const restored = copyPermanentAsRestored(fixture);

    const ok = runTool([
      "verify",
      "--db",
      restored.restoredDb,
      "--manifest",
      restored.restoredManifest,
      "--restored-files-dir",
      restored.restoredFiles,
      "--live-files-dir",
      fixture.filesDir,
      "--expect",
      SMALL_A,
      "--expect",
      SMALL_B,
    ]);
    expect(ok.status, ok.stderr).toBe(0);
    const summary = JSON.parse(ok.stdout);
    expect(summary.ok).toBe(true);
    expect(summary.integrity_check).toBe("ok");
    expect(summary.db_sha256).toBe(restored.manifest.db.sha256);
    expect(summary.tables).toBe(2);
    expect(summary.rows).toBe(8);
    expect(summary.files_in_manifest).toBe(2);
    expect(summary.files_checked).toBe(2);
    expect(summary.live_hash_matches).toBe(2);
    expect(summary.live_hash_missing).toBe(0);
    expect(summary.verified[0]).toMatchObject({
      storage_name: SMALL_A,
      size_bytes: 5,
      live_state: "match",
    });

    // --all-files checks every permanent file without --expect flags.
    const all = runTool([
      "verify",
      "--db",
      restored.restoredDb,
      "--manifest",
      restored.restoredManifest,
      "--restored-files-dir",
      restored.restoredFiles,
      "--live-files-dir",
      fixture.filesDir,
      "--all-files",
    ]);
    expect(all.status, all.stderr).toBe(0);
    expect(JSON.parse(all.stdout).files_checked).toBe(2);

    // A deleted live file is reported but does not fail the drill.
    fs.rmSync(path.join(fixture.filesDir, SMALL_B));
    const deletedLive = runTool([
      "verify",
      "--db",
      restored.restoredDb,
      "--manifest",
      restored.restoredManifest,
      "--restored-files-dir",
      restored.restoredFiles,
      "--live-files-dir",
      fixture.filesDir,
      "--expect",
      SMALL_B,
    ]);
    expect(deletedLive.status, deletedLive.stderr).toBe(0);
    expect(JSON.parse(deletedLive.stdout).live_hash_missing).toBe(1);
  });

  it("fails verification on tampered restored files, live files, DB hash and row counts", () => {
    const build = () => {
      const fixture = createDataFixture();
      expect(stageFixture(fixture).status).toBe(0);
      return { fixture, ...copyPermanentAsRestored(fixture) };
    };
    const baseArgs = (ctx: ReturnType<typeof build>) => [
      "verify",
      "--db",
      ctx.restoredDb,
      "--manifest",
      ctx.restoredManifest,
      "--restored-files-dir",
      ctx.restoredFiles,
      "--live-files-dir",
      ctx.fixture.filesDir,
      "--expect",
      SMALL_A,
    ];

    {
      const ctx = build();
      fs.writeFileSync(path.join(ctx.restoredFiles, SMALL_A), Buffer.from("HELLO"));
      const res = runTool(baseArgs(ctx));
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("SHA-256 mismatch");
    }
    {
      const ctx = build();
      fs.writeFileSync(path.join(ctx.restoredFiles, SMALL_A), Buffer.from("hell"));
      const res = runTool(baseArgs(ctx));
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("size mismatch");
    }
    {
      const ctx = build();
      fs.writeFileSync(path.join(ctx.fixture.filesDir, SMALL_A), Buffer.from("HELLO"));
      const res = runTool(baseArgs(ctx));
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("SHA-256 mismatch");
    }
    {
      const ctx = build();
      fs.appendFileSync(ctx.restoredDb, Buffer.from([0]));
      const res = runTool(baseArgs(ctx));
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("Database SHA-256 mismatch");
    }
    {
      const ctx = build();
      const tampered = new Database(ctx.restoredDb);
      try {
        tampered.prepare("DELETE FROM users WHERE id = 'user-2'").run();
      } finally {
        tampered.close();
      }
      // Re-stamp the DB hash in the manifest so the row-count check is what trips.
      const manifest = JSON.parse(fs.readFileSync(ctx.restoredManifest, "utf8"));
      manifest.db.sha256 = sha256File(ctx.restoredDb);
      fs.writeFileSync(ctx.restoredManifest, JSON.stringify(manifest, null, 2));
      const res = runTool(baseArgs(ctx));
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("Table row counts do not match the manifest");
    }
    {
      const ctx = build();
      const manifest = JSON.parse(fs.readFileSync(ctx.restoredManifest, "utf8"));
      manifest.files[0].size_bytes += 1;
      fs.writeFileSync(ctx.restoredManifest, JSON.stringify(manifest, null, 2));
      const res = runTool([
        "verify",
        "--db",
        ctx.restoredDb,
        "--manifest",
        ctx.restoredManifest,
        "--restored-files-dir",
        ctx.restoredFiles,
        "--live-files-dir",
        ctx.fixture.filesDir,
        "--all-files",
      ]);
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("disagree with restored database rows");
    }
    {
      const ctx = build();
      const res = runTool([
        "verify",
        "--db",
        ctx.restoredDb,
        "--manifest",
        ctx.restoredManifest,
        "--restored-files-dir",
        ctx.restoredFiles,
        "--expect",
        LARGE_EXPIRED,
      ]);
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain("not in the manifest");
    }
  });

  it("picks deterministic, bounded sample files and reads restic snapshot ids", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "savelink-samples-test-"));
    tempDirs.push(root);
    const manifestPath = path.join(root, "manifest.json");
    const files = Array.from({ length: 20 }, (_value, index) => ({
      id: `f-${index}`,
      storage_name: `file-${String(index).padStart(2, "0")}.bin`,
      size_bytes: (index + 1) * 10,
      expires_at: null,
      user_id: "user-1",
      name: `file-${index}`,
      share_token: null,
    }));
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        kind: "permanent",
        generated_at: new Date().toISOString(),
        threshold_bytes: 2 * 1024 * 1024 * 1024,
        db: { sha256: "x", row_counts: {} },
        files,
      }),
    );

    const first = runTool(["pick-samples", "--manifest", manifestPath, "--max-files", "5"]);
    expect(first.status, first.stderr).toBe(0);
    const names = first.stdout.trim().split("\n");
    expect(names).toHaveLength(5);
    expect(new Set(names).size).toBe(5);
    expect(names).toContain("file-00.bin"); // smallest
    expect(names).toContain("file-19.bin"); // largest
    const second = runTool(["pick-samples", "--manifest", manifestPath, "--max-files", "5"]);
    expect(second.stdout).toBe(first.stdout);

    const tiny = runTool([
      "pick-samples",
      "--manifest",
      manifestPath,
      "--max-files",
      "5",
      "--max-bytes",
      "15",
    ]);
    expect(tiny.status, tiny.stderr).toBe(0);
    expect(tiny.stdout.trim()).toBe("file-00.bin"); // at least one file, then budget stops

    const single = runTool(["pick-samples", "--manifest", manifestPath, "--max-files", "1"]);
    expect(single.stdout.trim()).toBe("file-00.bin");

    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        kind: "permanent",
        generated_at: new Date().toISOString(),
        threshold_bytes: 100,
        db: { sha256: "x", row_counts: {} },
        files: [],
      }),
    );
    expect(runTool(["pick-samples", "--manifest", manifestPath]).stdout).toBe("");

    const idOk = spawnSync(process.execPath, [TOOL_PATH, "snapshot-id"], {
      input: JSON.stringify([{ id: "abc123", short_id: "abc123" }]),
      encoding: "utf8",
    });
    expect(idOk.status, idOk.stderr).toBe(0);
    expect(idOk.stdout.trim()).toBe("abc123");

    const idEmpty = spawnSync(process.execPath, [TOOL_PATH, "snapshot-id"], {
      input: "[]",
      encoding: "utf8",
    });
    expect(idEmpty.status).not.toBe(0);
    expect(idEmpty.stderr).toContain("no matching restic snapshot");
  });
});

/* ====================================================================== */

describe("SaveLink backup shell scripts", () => {
  const bashIt = bashPath ? it : it.skip;

  bashIt("all shell scripts pass bash -n", () => {
    const scripts = [
      "deploy/scripts/install.sh",
      "deploy/scripts/savelink-backup-lib.sh",
      "deploy/scripts/savelink-backup",
      "deploy/scripts/savelink-restore-check",
      "deploy/scripts/savelink-restore",
    ];
    for (const relative of scripts) {
      const result = spawnSync(bashPath!, ["-n", toPosixPath(path.join(REPO_ROOT, relative))], {
        encoding: "utf8",
      });
      expect(result.status, `${relative}: ${result.stderr}`).toBe(0);
    }
  });

  bashIt(
    "runs backup, restore drill and restore end to end with fake restic/curl",
    { timeout: 120000 },
    () => {
      const fixture = createDataFixture();
      const fakeBin = path.join(fixture.root, "fake-bin");
      fs.mkdirSync(fakeBin, { recursive: true });
      const tmpDir = path.join(fixture.root, "tmp");
      const resticLog = path.join(fixture.root, "restic.log");
      const curlLog = path.join(fixture.root, "curl.log");
      const runWrapper = path.join(fixture.root, "run.sh");

      const fakeRestic = `#!/usr/bin/env bash
set -u
printf 'repo=%s\\tauth=%s\\tregion=%s\\targs=%s\\n' "\${RESTIC_REPOSITORY:-}" "\${AWS_ACCESS_KEY_ID:-}:\${AWS_SECRET_ACCESS_KEY:-}" "\${AWS_DEFAULT_REGION:-}" "$*" >> "$FAKE_RESTIC_LOG"
if [ -n "\${FAKE_RESTIC_FAIL_MATCH:-}" ]; then
  case "$*" in
    *"$FAKE_RESTIC_FAIL_MATCH"*) echo "fake restic: simulated failure for $*" >&2; exit 1 ;;
  esac
fi
case "\${RESTIC_REPOSITORY:-}" in
  *b2*) repo_root="\${FAKE_REPO_B2:-}" ;;
  *r2*) repo_root="\${FAKE_REPO_R2:-}" ;;
  *) repo_root="\${FAKE_REPO_B2:-}" ;;
esac
if [ -n "\${FAKE_RESTIC_INIT_NEEDED:-}" ]; then
  case "$*" in
    *"cat config"*)
      marker="$FAKE_INIT_MARKER"
      if [ ! -f "$marker" ]; then exit 1; fi ;;
  esac
fi
case " $* " in
  *" init "*)
    [ -n "\${FAKE_INIT_MARKER:-}" ] && touch "$FAKE_INIT_MARKER"
    echo "created restic repository"
    exit 0 ;;
  *" snapshots "*)
    if [ -f "$repo_root/.no-snapshots" ]; then echo '[]'; else echo '[{"id":"snap123","short_id":"snap123"}]'; fi
    exit 0 ;;
  *" backup "*)
    last="\${!#}"
    dest="$repo_root$last"
    mkdir -p "$dest"
    cp -a "$last/." "$dest/"
    echo "snapshot snap123 saved"
    exit 0 ;;
  *" restore "*)
    target=""
    includes=()
    args=("$@")
    i=0
    while [ $i -lt \${#args[@]} ]; do
      case "\${args[$i]}" in
        --target) i=$((i+1)); target="\${args[$i]}" ;;
        --include) i=$((i+1)); includes+=("\${args[$i]}") ;;
      esac
      i=$((i+1))
    done
    [ -n "$target" ] || { echo "fake restic: missing --target" >&2; exit 1; }
    mkdir -p "$target"
    if [ "\${#includes[@]}" -eq 0 ]; then
      [ -d "$repo_root" ] || { echo "fake restic: no repo at $repo_root" >&2; exit 1; }
      cp -a "$repo_root/." "$target/"
    else
      for inc in "\${includes[@]}"; do
        rel="\${inc#/}"
        src="$repo_root/$rel"
        [ -e "$src" ] || { echo "fake restic: missing $src" >&2; exit 1; }
        mkdir -p "$target/$(dirname "$rel")"
        cp -a "$src" "$target/$rel"
      done
    fi
    exit 0 ;;
  *" forget "*|*" cat config "*)
    echo "ok"
    exit 0 ;;
  *)
    echo "fake restic: unhandled args: $*" >&2
    exit 0 ;;
esac
`;
      const fakeCurl = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$FAKE_CURL_LOG"
exit 0
`;
      fs.writeFileSync(path.join(fakeBin, "restic"), fakeRestic);
      fs.writeFileSync(path.join(fakeBin, "curl"), fakeCurl);
      fs.chmodSync(path.join(fakeBin, "restic"), 0o755);
      fs.chmodSync(path.join(fakeBin, "curl"), 0o755);
      fs.writeFileSync(
        runWrapper,
        `#!/usr/bin/env bash
export PATH="$FAKE_BIN:/usr/bin:/mingw64/bin:/bin:$PATH"
exec "$@"
`,
      );
      fs.chmodSync(runWrapper, 0o755);

      const baseEnv: Record<string, string> = {
        FAKE_BIN: toPosixPath(fakeBin),
        FAKE_RESTIC_LOG: toPosixPath(resticLog),
        FAKE_CURL_LOG: toPosixPath(curlLog),
        FAKE_REPO_B2: toPosixPath(path.join(fixture.root, "repo-b2")),
        FAKE_REPO_R2: toPosixPath(path.join(fixture.root, "repo-r2")),
        FAKE_INIT_MARKER: toPosixPath(path.join(fixture.root, "init.marker")),
        RESTIC_PASSWORD: "test-restic-password",
        RESTIC_CACHE_DIR: toPosixPath(path.join(fixture.root, "cache")),
        RESTIC_B2_REPOSITORY: "s3:https://b2.example/bucket/savelink",
        RESTIC_B2_ACCESS_KEY_ID: "b2-key-id",
        RESTIC_B2_SECRET_ACCESS_KEY: "b2-secret",
        RESTIC_R2_REPOSITORY: "s3:https://r2.example/bucket/savelink",
        RESTIC_R2_ACCESS_KEY_ID: "r2-key-id",
        RESTIC_R2_SECRET_ACCESS_KEY: "r2-secret",
        RESTIC_R2_REGION: "auto",
        HEALTHCHECKS_BACKUP_PING_URL: "https://hc.example/backup-uuid",
        HEALTHCHECKS_RESTORE_PING_URL: "https://hc.example/restore-uuid",
        SAVELINK_DATA_DIR: toPosixPath(fixture.dataDir),
        SAVELINK_BACKUP_STAGE: toPosixPath(fixture.stageRoot),
        LARGE_FILE_THRESHOLD_BYTES: "10",
        SAVELINK_BACKUP_PROVIDERS: "b2,r2",
        SAVELINK_BACKUP_LOCK_FILE: toPosixPath(path.join(fixture.root, "backup.lock")),
        TMPDIR: toPosixPath(tmpDir),
      };
      // RESTIC_PASSWORD_FILE must stay unset so RESTIC_PASSWORD is used.
      const childEnv = { ...process.env, ...baseEnv };
      delete (childEnv as Record<string, string | undefined>).RESTIC_PASSWORD_FILE;

      const runScript = (
        scriptPath: string,
        args: string[] = [],
        extraEnv: Record<string, string> = {},
      ) =>
        spawnSync(bashPath!, [toPosixPath(runWrapper), toPosixPath(scriptPath), ...args], {
          encoding: "utf8",
          env: { ...childEnv, ...extraEnv },
          timeout: 60000,
        });

      // --- 1. --init initialises missing repositories ---------------------
      const initRes = runScript(BACKUP_SCRIPT, ["--init"], { FAKE_RESTIC_INIT_NEEDED: "1" });
      expect(initRes.status, initRes.stderr).toBe(0);
      const initLog = fs.readFileSync(resticLog, "utf8");
      expect(initLog).toContain("args=cat config");
      expect(initLog).toContain("args=init");
      expect(initLog).toContain("s3:https://b2.example/bucket/savelink");
      expect(initLog).toContain("s3:https://r2.example/bucket/savelink");
      fs.rmSync(resticLog);
      fs.rmSync(path.join(fixture.root, "init.marker"));

      // --- 2. backup succeeds, pings start + success, correct retention ---
      const backupRes = runScript(BACKUP_SCRIPT);
      expect(backupRes.status, `${backupRes.stderr}\n${backupRes.stdout}`).toBe(0);
      expect(backupRes.stderr).toContain("SaveLink backup OK");
      const log = fs.readFileSync(resticLog, "utf8");
      const logLines = log.trim().split("\n");
      expect(logLines).toHaveLength(8); // 4 restic commands x 2 providers
      expect(log).toContain("repo=s3:https://b2.example/bucket/savelink\tauth=b2-key-id:b2-secret\tregion=\targs=backup --host savelink --tag permanent");
      expect(log).toContain("repo=s3:https://r2.example/bucket/savelink\tauth=r2-key-id:r2-secret\tregion=auto\targs=backup --host savelink --tag permanent");
      expect(log).toContain("args=forget --tag permanent --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune");
      expect(log).toContain("args=backup --host savelink --tag large");
      expect(log).toContain("args=forget --tag large --keep-last 2 --prune");
      expect(fs.existsSync(path.join(fixture.stageRoot, "permanent", "manifest.json"))).toBe(true);
      expect(fs.existsSync(path.join(fixture.stageRoot, "large", "manifest.json"))).toBe(true);
      const curlAfterBackup = fs.readFileSync(curlLog, "utf8");
      expect(curlAfterBackup).toContain("https://hc.example/backup-uuid/start");
      expect(curlAfterBackup).toContain("https://hc.example/backup-uuid");
      expect(curlAfterBackup).not.toContain("backup-uuid/fail");

      // --- 3. backup failure pings /fail ----------------------------------
      fs.rmSync(resticLog);
      fs.rmSync(curlLog);
      const failedBackup = runScript(BACKUP_SCRIPT, [], { FAKE_RESTIC_FAIL_MATCH: "backup" });
      expect(failedBackup.status).not.toBe(0);
      expect(failedBackup.stderr).toContain("backup FAILED");
      expect(fs.readFileSync(curlLog, "utf8")).toContain("https://hc.example/backup-uuid/fail");

      // --- 4. weekly restore drill succeeds for both providers ------------
      fs.rmSync(curlLog);
      const drillRes = runScript(RESTORE_CHECK_SCRIPT);
      expect(drillRes.status, `${drillRes.stderr}\n${drillRes.stdout}`).toBe(0);
      expect(drillRes.stderr).toContain("[b2] verified:");
      expect(drillRes.stderr).toContain("[r2] verified:");
      expect(drillRes.stderr).toContain("restore drill PASSED");
      expect(drillRes.stderr).toContain("integrity_check");
      expect(drillRes.stderr).toContain("live_hash_matches");
      const drillCurl = fs.readFileSync(curlLog, "utf8");
      expect(drillCurl).toContain("https://hc.example/restore-uuid/start");
      expect(drillCurl).toContain("restore drill PASSED");
      expect(drillCurl).not.toContain("restore-uuid/fail");

      // --- 5. a corrupted live file makes the drill fail + ping /fail -----
      fs.writeFileSync(path.join(fixture.filesDir, SMALL_A), Buffer.from("HELLO"));
      fs.rmSync(curlLog);
      const corruptDrill = runScript(RESTORE_CHECK_SCRIPT);
      expect(corruptDrill.status).not.toBe(0);
      expect(corruptDrill.stderr).toContain("SHA-256 mismatch");
      const corruptCurl = fs.readFileSync(curlLog, "utf8");
      expect(corruptCurl).toContain("https://hc.example/restore-uuid/fail");
      fs.writeFileSync(path.join(fixture.filesDir, SMALL_A), Buffer.from("hello"));

      // --- 6. a missing snapshot fails the drill --------------------------
      fs.writeFileSync(path.join(fixture.root, "repo-r2", ".no-snapshots"), "");
      fs.rmSync(curlLog);
      const missingDrill = runScript(RESTORE_CHECK_SCRIPT);
      expect(missingDrill.status).not.toBe(0);
      expect(missingDrill.stderr).toContain("no permanent restic snapshot found");
      expect(fs.readFileSync(curlLog, "utf8")).toContain("https://hc.example/restore-uuid/fail");
      fs.rmSync(path.join(fixture.root, "repo-r2", ".no-snapshots"));

      // --- 7. full restore into a fresh target ----------------------------
      const target = path.join(fixture.root, "restored-data");
      const restoreRes = runScript(RESTORE_SCRIPT, [
        "--provider",
        "b2",
        "--target",
        toPosixPath(target),
      ]);
      expect(restoreRes.status, `${restoreRes.stderr}\n${restoreRes.stdout}`).toBe(0);
      expect(restoreRes.stderr).toContain("restore complete");
      expect(restoreRes.stderr).toContain("LITESTREAM_PATH=linknest/recovered-");
      expect(fs.existsSync(path.join(target, "linknest.db"))).toBe(true);
      expect(fs.existsSync(path.join(target, "restore-manifest.json"))).toBe(true);
      expect(fs.readdirSync(path.join(target, "files")).sort()).toEqual([SMALL_A, SMALL_B].sort());
      expect(fs.readFileSync(path.join(target, "files", SMALL_A), "utf8")).toBe("hello");
      const restoredDb = new Database(path.join(target, "linknest.db"), { readonly: true });
      try {
        expect(restoredDb.pragma("integrity_check", { simple: true })).toBe("ok");
        expect((restoredDb.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c).toBe(
          2,
        );
        expect((restoredDb.prepare("SELECT COUNT(*) AS c FROM shared_files").get() as { c: number }).c).toBe(
          6,
        );
      } finally {
        restoredDb.close();
      }

      // --- 8. existing data requires --force and is moved aside -----------
      const blocked = runScript(RESTORE_SCRIPT, ["--provider", "b2", "--target", toPosixPath(target)]);
      expect(blocked.status).not.toBe(0);
      expect(blocked.stderr).toContain("already contains SaveLink data");
      const forced = runScript(RESTORE_SCRIPT, [
        "--provider",
        "r2",
        "--target",
        toPosixPath(target),
        "--force",
      ]);
      expect(forced.status, `${forced.stderr}\n${forced.stdout}`).toBe(0);
      expect(forced.stderr).toContain("moved existing data aside");
      const retired = fs
        .readdirSync(fixture.root)
        .filter((name) => name.startsWith("restored-data.retired-"));
      expect(retired).toHaveLength(1);
      expect(fs.existsSync(path.join(fixture.root, retired[0], "linknest.db"))).toBe(true);
      expect(fs.existsSync(path.join(fixture.root, retired[0], "files", SMALL_A))).toBe(true);
    },
  );
});
