/**
 * Builds a self-contained Linux x64 bundle for AlwaysData Free.
 *
 * Run from the project root (on Windows, macOS or Linux):
 *
 *   npm run deploy:alwaysdata:bundle
 *
 * The script runs `next build` with SAVELINK_STANDALONE=1 (so next.config.ts
 * emits .next/standalone) and packages:
 *   - the traced Next.js standalone server and its minimal node_modules,
 *   - .next/static and public assets,
 *   - alwaysdata-server.cjs (maps IP/PORT env vars and picks the native SQLite build),
 *   - backup.cjs (consistent VACUUM INTO backup for an AlwaysData scheduled task),
 *   - native better-sqlite3 binaries for Linux x64 on Node.js 22, 24 and 26.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const standalone = path.join(root, ".next", "standalone");

const nextBin = path.join(root, "node_modules", "next", "dist", "bin", "next");
if (!fs.existsSync(nextBin)) {
  console.error("Next.js is not installed. Run `npm install` first.");
  process.exit(1);
}

console.log("Building standalone production bundle...");
fs.rmSync(path.join(root, ".next"), { recursive: true, force: true });
execFileSync(process.execPath, [nextBin, "build"], {
  cwd: root,
  env: { ...process.env, SAVELINK_STANDALONE: "1" },
  stdio: "inherit",
});

if (!fs.existsSync(path.join(standalone, "server.js"))) {
  console.error(
    "No standalone build found at .next/standalone/server.js. The SAVELINK_STANDALONE=1 build did not emit output.",
  );
  process.exit(1);
}

const outRoot = path.join(root, "deploy", "alwaysdata", "dist");
const stage = path.join(outRoot, "savelink");
const archive = path.join(outRoot, "savelink-alwaysdata.tar.gz");

console.log("Preparing bundle directory...");
fs.rmSync(outRoot, { recursive: true, force: true });
fs.mkdirSync(outRoot, { recursive: true });
fs.cpSync(standalone, stage, { recursive: true });

for (const [from, to] of [
  [".next/static", ".next/static"],
  ["public", "public"],
]) {
  const source = path.join(root, from);
  if (!fs.existsSync(source)) {
    console.error(`Missing build asset: ${from}`);
    process.exit(1);
  }
  fs.cpSync(source, path.join(stage, to), { recursive: true });
}

fs.copyFileSync(
  path.join(root, "deploy", "alwaysdata", "alwaysdata-server.cjs"),
  path.join(stage, "alwaysdata-server.cjs"),
);
fs.copyFileSync(
  path.join(root, "deploy", "alwaysdata", "backup.cjs"),
  path.join(stage, "backup.cjs"),
);

// The standalone trace can pick up the local database and env files; never ship those.
for (const unwanted of ["data", ".env", ".env.local", ".env.production", ".env.production.local"]) {
  fs.rmSync(path.join(stage, unwanted), { recursive: true, force: true });
}

const sqlitePackage = path.join(root, "node_modules", "better-sqlite3", "package.json");
const sqliteVersion = JSON.parse(fs.readFileSync(sqlitePackage, "utf8")).version;
const nativeDir = path.join(stage, "native", "sqlite");
fs.mkdirSync(nativeDir, { recursive: true });

const abiTargets = [
  { node: "22", abi: "127" },
  { node: "24", abi: "137" },
  { node: "26", abi: "147" },
];

for (const target of abiTargets) {
  const asset = `better-sqlite3-v${sqliteVersion}-node-v${target.abi}-linux-x64.tar.gz`;
  const url = `https://github.com/WiseLibs/better-sqlite3/releases/download/v${sqliteVersion}/${asset}`;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "savelink-alwaysdata-"));
  const download = path.join(temp, asset);
  const extract = path.join(temp, "extract");
  fs.mkdirSync(extract, { recursive: true });
  try {
    console.log(`Downloading ${asset} ...`);
    execFileSync(process.platform === "win32" ? "curl.exe" : "curl", [
      "-fSL",
      "--retry",
      "2",
      "--max-time",
      "240",
      "-o",
      download,
      url,
    ], { stdio: "inherit" });
    execFileSync("tar", ["-xzf", download, "-C", extract], { stdio: "inherit" });
    const binary = path.join(extract, "build", "Release", "better_sqlite3.node");
    if (!fs.existsSync(binary)) {
      throw new Error(`Native binary not found in ${asset}`);
    }
    fs.copyFileSync(binary, path.join(nativeDir, `better_sqlite3-v${target.abi}.node`));
    if (target.abi === "127") {
      // Replace the host-built binary in the bundle with the Linux Node 22 build.
      fs.copyFileSync(
        binary,
        path.join(stage, "node_modules", "better-sqlite3", "build", "Release", "better_sqlite3.node"),
      );
    }
    console.log(`  bundled SQLite for Node.js ${target.node} (ABI ${target.abi})`);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

console.log("Creating archive...");
execFileSync("tar", ["-czf", archive, "-C", outRoot, "savelink"], { stdio: "inherit" });

const sizeMb = (fs.statSync(archive).size / (1024 * 1024)).toFixed(1);
console.log(`Bundle ready: ${path.relative(root, archive)} (${sizeMb} MB)`);
