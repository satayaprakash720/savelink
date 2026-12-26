/**
 * Starts a production build of SaveLink for Playwright end-to-end tests.
 *
 * - Recreates a throwaway SQLite database at data/e2e.db on every run.
 * - Forces AI off (empty OPENAI_API_KEY) so the local summarizer is exercised.
 * - Allows private/local URLs so the test fixture routes can be fetched.
 * - Uses non-secure cookies because the server runs on plain HTTP locally.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

const buildId = path.join(root, ".next", "BUILD_ID");
if (!fs.existsSync(buildId)) {
  console.error("No production build found. Run `npm run build` first.");
  process.exit(1);
}

const port = Number(process.env.E2E_PORT ?? 3100);
const host = "127.0.0.1";
const dbRelative = process.env.E2E_DATABASE_PATH ?? "./data/e2e.db";
const dbAbsolute = path.isAbsolute(dbRelative) ? dbRelative : path.join(root, dbRelative);

if (!dbAbsolute.startsWith(root) && process.env.E2E_ALLOW_EXTERNAL_DB !== "true") {
  console.error(`Refusing to reset a database outside the project: ${dbAbsolute}`);
  process.exit(1);
}

fs.mkdirSync(path.dirname(dbAbsolute), { recursive: true });
for (const suffix of ["", "-wal", "-shm", "-journal"]) {
  fs.rmSync(`${dbAbsolute}${suffix}`, { force: true });
}

// Isolated upload storage for E2E runs, recreated from scratch every time.
const storageRelative = process.env.E2E_FILE_STORAGE_DIR ?? "./data/e2e-files";
const storageAbsolute = path.isAbsolute(storageRelative)
  ? storageRelative
  : path.join(root, storageRelative);
if (!storageAbsolute.startsWith(root) && process.env.E2E_ALLOW_EXTERNAL_DB !== "true") {
  console.error(`Refusing to reset storage outside the project: ${storageAbsolute}`);
  process.exit(1);
}
fs.rmSync(storageAbsolute, { recursive: true, force: true });
fs.mkdirSync(storageAbsolute, { recursive: true });

const env = {
  ...process.env,
  NODE_ENV: "production",
  DATABASE_PATH: dbRelative,
  FILE_STORAGE_DIR: storageRelative,
  // Keep E2E files small but still exercise multi-chunk uploads, expiring
  // "large" files and permanent files using the real production code paths.
  LARGE_FILE_THRESHOLD_BYTES: process.env.E2E_LARGE_FILE_THRESHOLD_BYTES ?? "1048576",
  UPLOAD_CHUNK_SIZE_BYTES: process.env.E2E_UPLOAD_CHUNK_SIZE_BYTES ?? "262144",
  LARGE_FILE_TTL_MS: process.env.E2E_LARGE_FILE_TTL_MS ?? "259200000",
  ALLOW_PRIVATE_URLS: "true",
  OPENAI_API_KEY: "",
  ASSISTANT_WEB_SEARCH: "false",
  COOKIE_SECURE: "false",
  NEXT_TELEMETRY_DISABLED: "1",
  PORT: String(port),
};
delete env.OPENAI_BASE_URL;

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
if (!fs.existsSync(nextBin)) {
  console.error("Next.js is not installed. Run `npm install` first.");
  process.exit(1);
}

console.log(`[e2e] Starting SaveLink on http://${host}:${port} with database ${dbRelative}`);
const child = spawn(process.execPath, [nextBin, "start", "-H", host, "-p", String(port)], {
  cwd: root,
  env,
  stdio: "inherit",
});

let stopping = false;
function stop(signal) {
  if (stopping) return;
  stopping = true;
  if (!child.killed) child.kill(signal);
}

for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK"]) {
  process.on(signal, () => stop(signal));
}

child.on("error", (error) => {
  console.error("[e2e] Failed to start Next.js:", error);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.exit(0);
  }
  process.exit(code ?? 0);
});
