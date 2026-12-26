/**
 * Repairs better-sqlite3 when npm could not download its prebuilt native
 * binary (for example on networks where Node's HTTPS client times out while
 * curl still works).
 *
 * Usage:
 *   npm install --ignore-scripts
 *   npm run sqlite:prebuild
 */
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loads() {
  const probe = spawnSync(
    process.execPath,
    [
      "-e",
      "const Database = require('better-sqlite3'); const db = new Database(':memory:'); db.exec('create table t (a)'); db.prepare('insert into t values (?)').run(1); db.close();",
    ],
    { cwd: root, stdio: "ignore" },
  );
  return probe.status === 0;
}

if (loads()) {
  console.log("better-sqlite3 is already working. Nothing to download.");
  process.exit(0);
}

let version;
try {
  const packageJsonPath = path.join(root, "node_modules", "better-sqlite3", "package.json");
  version = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")).version;
} catch {
  console.error("better-sqlite3 is not installed. Run `npm install --ignore-scripts` first.");
  process.exit(1);
}

const asset = `better-sqlite3-v${version}-node-v${process.versions.modules}-${process.platform}-${process.arch}.tar.gz`;
const url = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${version}/${asset}`;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "linknest-sqlite-"));
const archive = path.join(tempDir, asset);

console.log(`Downloading ${asset} ...`);
console.log(url);
try {
  execFileSync(process.platform === "win32" ? "curl.exe" : "curl", [
    "-fSL",
    "--retry",
    "2",
    "--max-time",
    "240",
    "-o",
    archive,
    url,
  ], { stdio: "inherit" });
} catch {
  fs.rmSync(tempDir, { recursive: true, force: true });
  console.error(
    "Download failed. Check your connection, or install the prebuild manually from the URL above into node_modules/better-sqlite3/build/Release/better_sqlite3.node.",
  );
  process.exit(1);
}

try {
  execFileSync("tar", ["-xzf", archive, "-C", path.join(root, "node_modules", "better-sqlite3")], {
    stdio: "inherit",
  });
} catch {
  fs.rmSync(tempDir, { recursive: true, force: true });
  console.error("Extracting the archive failed. Make sure `tar` is available on your PATH.");
  process.exit(1);
}
fs.rmSync(tempDir, { recursive: true, force: true });

if (!loads()) {
  console.error(
    "The prebuilt binary was extracted, but better-sqlite3 still does not load. Check that your Node.js version matches the downloaded prebuild.",
  );
  process.exit(1);
}

console.log(`better-sqlite3 ${version} is working now.`);
