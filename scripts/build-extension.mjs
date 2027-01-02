/*
 * Builds browser-ready copies of the SaveLink Saver extension from the single
 * source in extension/:
 *
 *   extension/dist/chrome/    Chrome & Edge (Manifest V3 service worker)
 *   extension/dist/firefox/   Firefox (Manifest V3 event page + gecko id)
 *   extension/dist/*.zip      Optional store-upload archives (--zip)
 *   public/extension/*.zip    Copies for the free /install download page (--zip)
 *
 * Source files stay in extension/ and can be loaded directly as an unpacked
 * Chrome/Edge extension. Run with `npm run extension:build`.
 */
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceDir = path.join(root, "extension");
const distDir = path.join(sourceDir, "dist");
const chromeDir = path.join(distDir, "chrome");
const firefoxDir = path.join(distDir, "firefox");
const wantZip = process.argv.includes("--zip");

const FILES = [
  "manifest.json",
  "background.js",
  "api.js",
  "shared.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "options.html",
  "options.css",
  "options.js",
  "icons",
];

async function copySource(targetDir) {
  await rm(targetDir, { recursive: true, force: true });
  await mkdir(targetDir, { recursive: true });
  for (const file of FILES) {
    await cp(path.join(sourceDir, file), path.join(targetDir, file), { recursive: true });
  }
}

function firefoxManifest(base) {
  const manifest = structuredClone(base);
  manifest.background = {
    scripts: ["api.js", "shared.js", "background.js"],
  };
  // Firefox uses the "menus" permission for the contextMenus API alias.
  manifest.permissions = base.permissions.map((permission) =>
    permission === "contextMenus" ? "menus" : permission,
  );
  manifest.browser_specific_settings = {
    gecko: {
      id: "savelink-saver@savelink.app",
      strict_min_version: "140.0",
      data_collection_permissions: {
        required: ["none"],
      },
    },
  };
  return manifest;
}

function validateSource(base) {
  const required = [
    "manifest_version",
    "name",
    "version",
    "action",
    "background",
    "permissions",
    "commands",
  ];
  for (const key of required) {
    if (!(key in base)) throw new Error(`manifest.json is missing "${key}"`);
  }
  if (base.manifest_version !== 3) throw new Error("manifest.json must be Manifest V3");
  if (base.background.service_worker !== "background.js") {
    throw new Error("Chrome manifest must use background.service_worker = background.js");
  }
  const command = base.commands["save-current-page"];
  const defaultKey = command && command.suggested_key && command.suggested_key.default;
  if (defaultKey !== "Ctrl+Shift+S") {
    throw new Error("Default shortcut must be Ctrl+Shift+S");
  }
  if (command.suggested_key.mac !== "Command+Shift+S") {
    throw new Error("Mac shortcut must be Command+Shift+S");
  }
  for (const host of ["https://*/*", "http://localhost/*", "http://127.0.0.1/*"]) {
    if (!base.optional_host_permissions.includes(host)) {
      throw new Error(`optional_host_permissions is missing ${host}`);
    }
  }
}

function zipDirectory(sourceDirPath, zipPath) {
  if (process.platform === "win32") {
    // bsdtar (built into Windows 10+) writes forward-slash ZIP paths that the
    // Chrome Web Store and Firefox Add-ons accept; Compress-Archive is a fallback.
    try {
      execFileSync("tar.exe", ["-a", "-c", "-f", zipPath, ...FILES], {
        cwd: sourceDirPath,
        stdio: "inherit",
      });
      return;
    } catch {
      // Fall back to PowerShell's Compress-Archive.
    }
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `Compress-Archive -Path '${sourceDirPath}\\*' -DestinationPath '${zipPath}' -Force`,
      ],
      { stdio: "inherit" },
    );
    return;
  }
  execFileSync("zip", ["-qr", zipPath, "."], { cwd: sourceDirPath, stdio: "inherit" });
}

const baseManifest = JSON.parse(await readFile(path.join(sourceDir, "manifest.json"), "utf8"));
validateSource(baseManifest);

await mkdir(distDir, { recursive: true });
await copySource(chromeDir);
await copySource(firefoxDir);

const ffManifest = firefoxManifest(baseManifest);
await writeFile(path.join(firefoxDir, "manifest.json"), JSON.stringify(ffManifest, null, 2) + "\n");
// Keep the generated Firefox manifest next to the other platform files for reference.
console.log("built extension/dist/chrome  (Chrome + Edge)");
console.log("built extension/dist/firefox (Firefox 140+ desktop)");

if (wantZip) {
  const version = baseManifest.version;
  const chromeZip = path.join(distDir, `savelink-saver-chrome-${version}.zip`);
  const firefoxZip = path.join(distDir, `savelink-saver-firefox-${version}.zip`);
  await rm(chromeZip, { force: true });
  await rm(firefoxZip, { force: true });
  zipDirectory(chromeDir, chromeZip);
  zipDirectory(firefoxDir, firefoxZip);
  console.log("packaged " + path.relative(root, chromeZip));
  console.log("packaged " + path.relative(root, firefoxZip));

  // Keep the public downloads used by the /install page in sync with the packages.
  const publicDir = path.join(root, "public", "extension");
  await rm(publicDir, { recursive: true, force: true });
  await mkdir(publicDir, { recursive: true });
  await cp(chromeZip, path.join(publicDir, path.basename(chromeZip)));
  await cp(firefoxZip, path.join(publicDir, path.basename(firefoxZip)));
  console.log("copied downloads to " + path.relative(root, publicDir));
}
