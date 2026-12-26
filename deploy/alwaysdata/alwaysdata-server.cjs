#!/usr/bin/env node
"use strict";

/**
 * SaveLink launcher for AlwaysData Node.js sites.
 *
 * AlwaysData starts the site process with the IP/HOST it must bind to and a
 * PORT in the environment, while Next.js' standalone server reads HOSTNAME and
 * PORT. This wrapper maps those variables, defaults SQLite to a persistent
 * directory under the account home, swaps in the native better-sqlite3 build
 * matching the running Node.js ABI, and then boots Next.js' server.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = __dirname;

const alwaysDataHost = process.env.IP || process.env.HOST;
process.env.HOSTNAME = alwaysDataHost || "0.0.0.0";
if (!process.env.PORT) {
  process.env.PORT = alwaysDataHost ? "8100" : "3000";
}
process.env.NODE_ENV = "production";

if (!process.env.DATABASE_PATH) {
  const dataDir = path.join(os.homedir(), "savelink-data");
  fs.mkdirSync(dataDir, { recursive: true });
  process.env.DATABASE_PATH = path.join(dataDir, "linknest.db");
}

if (process.platform === "linux" && process.arch === "x64") {
  const abi = process.versions.modules;
  const native = path.join(root, "native", "sqlite", `better_sqlite3-v${abi}.node`);
  const target = path.join(
    root,
    "node_modules",
    "better-sqlite3",
    "build",
    "Release",
    "better_sqlite3.node",
  );
  if (!fs.existsSync(native)) {
    console.error(
      `[alwaysdata] Missing native SQLite binary for Node ABI ${abi}. Use Node.js 22, 24 or 26.`,
    );
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(native, target);
}

require("./server.js");
