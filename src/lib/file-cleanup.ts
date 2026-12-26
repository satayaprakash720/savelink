import { cleanupExpiredFiles } from "@/lib/files";

type CleanupGlobal = typeof globalThis & {
  __linknestFileCleanupTimer?: ReturnType<typeof setInterval>;
  __linknestFileCleanupRunning?: boolean;
};

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

function cleanupIntervalMs(): number {
  const raw = Number(process.env.FILE_CLEANUP_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : DEFAULT_INTERVAL_MS;
}

async function runCleanup(globalState: CleanupGlobal): Promise<void> {
  if (globalState.__linknestFileCleanupRunning) return;
  globalState.__linknestFileCleanupRunning = true;
  try {
    const result = await cleanupExpiredFiles();
    if (result.removed > 0) {
      console.log(
        `[file-cleanup] Permanently removed ${result.removed} expired large file(s) (${result.freedBytes} bytes).`,
      );
    }
  } catch (error) {
    console.error("[file-cleanup] Scheduled cleanup failed:", error);
  } finally {
    globalState.__linknestFileCleanupRunning = false;
  }
}

/**
 * Starts the in-process periodic cleanup worker once per server process.
 * The timer is unref'd so it never keeps scripts or tests alive.
 */
export function startFileCleanupScheduler(): void {
  const globalState = globalThis as CleanupGlobal;
  if (globalState.__linknestFileCleanupTimer) return;

  const interval = cleanupIntervalMs();
  globalState.__linknestFileCleanupTimer = setInterval(() => {
    void runCleanup(globalState);
  }, interval);
  globalState.__linknestFileCleanupTimer.unref?.();

  const firstRun = setTimeout(() => {
    void runCleanup(globalState);
  }, 1500);
  firstRun.unref?.();
}
