/**
 * Next.js instrumentation hook: starts the periodic large-file cleanup worker
 * and the document text-indexing worker when the Node.js server boots (both
 * `next dev` and `next start`).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startFileCleanupScheduler } = await import("./lib/file-cleanup");
    startFileCleanupScheduler();
    const { startFileIndexScheduler } = await import("./lib/file-index");
    startFileIndexScheduler();
  }
}
