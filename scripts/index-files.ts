/**
 * Manual/system-cron entry point for indexing uploaded documents so
 * "Ask Your Nest" can search them. Usage: npm run index:files
 * The web server also runs the same queue worker periodically on its own.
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
  const { drainFileIndexQueue, ensureAllFilesQueued } = await import("../src/lib/file-index");
  const { closeAllDbs, getDb } = await import("../src/lib/db");
  try {
    ensureAllFilesQueued();
    let processed = 0;
    for (let round = 0; round < 1000; round += 1) {
      const count = await drainFileIndexQueue(10);
      processed += count;
      if (count === 0) break;
    }
    const rows = getDb()
      .prepare("SELECT status, COUNT(*) AS count FROM file_index_status GROUP BY status")
      .all() as Array<{ status: string; count: number }>;
    const summary = rows
      .sort((a, b) => a.status.localeCompare(b.status))
      .map((row) => `${row.status}=${row.count}`)
      .join(", ");
    console.log(
      `[file-index] Processed ${processed} file(s). Status counts: ${summary || "none"}.`,
    );
  } finally {
    closeAllDbs();
  }
}

main().catch((error) => {
  console.error("[file-index] Indexing failed:", error);
  process.exitCode = 1;
});
