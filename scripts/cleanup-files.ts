/**
 * Manual/system-cron entry point for cleaning up expired large files.
 * Usage: npm run cleanup:files
 * The web server also runs the same cleanup worker periodically on its own.
 */
import fs from "node:fs";
import path from "node:path";

for (const file of [".env.local", ".env"]) {
  const full = path.join(process.cwd(), file);
  if (!fs.existsSync(full)) continue;
  try {
    process.loadEnvFile(full);
  } catch {
    // ignore unreadable env files
  }
  break;
}

async function main() {
  const { cleanupExpiredFiles } = await import("../src/lib/files");
  const { closeAllDbs } = await import("../src/lib/db");
  try {
    const result = await cleanupExpiredFiles();
    console.log(
      `[file-cleanup] Removed ${result.removed} expired large file(s), freed ${result.freedBytes} bytes.`,
    );
    if (result.names.length > 0) {
      console.log(`[file-cleanup] Deleted: ${result.names.join(", ")}`);
    }
  } finally {
    closeAllDbs();
  }
}

main().catch((error) => {
  console.error("[file-cleanup] Cleanup failed:", error);
  process.exitCode = 1;
});
