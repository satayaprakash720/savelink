import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { aiEmbedMany, isAiConfigured } from "@/lib/ai";
import { getDb, nowIso } from "@/lib/db";
import { getFilesStorageDir } from "@/lib/file-storage";

/**
 * Text extraction + passage indexing for uploaded files ("Ask Your Nest").
 *
 * Only completed uploads are considered. Extraction is bounded by size, page
 * and character caps so a single large upload can never exhaust memory, and
 * indexing never blocks or fails the upload itself: any error simply marks the
 * file as non-searchable in `file_index_status`.
 */

export const MAX_INDEXABLE_FILE_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_PDF_PAGES = 400;
export const MAX_INDEX_CHARS = 500_000;
export const MAX_PASSAGES_PER_FILE = 800;
export const MAX_EMBEDDED_PASSAGES = 400;
export const PASSAGE_TARGET_CHARS = 1000;
export const PASSAGE_OVERLAP_CHARS = 150;
export const EMBED_BATCH_SIZE = 64;

const TEXT_READ_LIMIT_BYTES = 4 * 1024 * 1024; // enough for MAX_INDEX_CHARS of UTF-8
const PROCESSING_STALE_MS = 10 * 60 * 1000;
const MAX_ERROR_CHARS = 300;
const DEFAULT_WORKER_INTERVAL_MS = 15_000;

const TEXT_EXTENSIONS = new Set([
  "txt", "text", "md", "markdown", "mdx", "rst", "org", "log", "csv", "tsv",
  "json", "jsonl", "ndjson", "xml", "yaml", "yml", "toml", "ini", "cfg", "conf",
  "properties", "html", "htm", "css", "scss", "less", "js", "mjs", "cjs", "jsx",
  "ts", "tsx", "py", "java", "kt", "kts", "c", "h", "cc", "cpp", "hpp", "cs",
  "go", "rs", "rb", "php", "sh", "bash", "zsh", "ps1", "bat", "sql", "graphql",
  "gql", "srt", "vtt", "tex", "gradle",
]);

const TEXT_MIME_TYPES = new Set([
  "application/json",
  "application/x-ndjson",
  "application/jsonl",
  "application/xml",
  "application/javascript",
  "application/x-javascript",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/sql",
  "application/x-sh",
  "application/graphql",
  "application/x-subrip",
]);

export type ExtractKind = "pdf" | "text" | "unsupported";
export type FileIndexStatus =
  | "pending"
  | "processing"
  | "ready"
  | "partial"
  | "unsupported"
  | "failed";

export type EmbedTexts = (texts: string[]) => Promise<Array<number[] | null>>;

export type ExtractedPage = {
  /** 1-based PDF page number, or null for non-paginated text files. */
  page: number | null;
  text: string;
};

export type ExtractionResult = {
  kind: "pdf" | "text";
  pages: ExtractedPage[];
  totalPages: number;
  indexedPages: number;
  charCount: number;
  partial: boolean;
};

export type PassageDraft = {
  page: number | null;
  chunkIndex: number;
  content: string;
};

export type FileIndexRecord = {
  fileId: string;
  userId: string;
  status: FileIndexStatus;
  mimeType: string | null;
  pageCount: number;
  indexedPages: number;
  charCount: number;
  chunkCount: number;
  embeddedCount: number;
  error: string | null;
  updatedAt: string;
};

type FileRow = {
  id: string;
  user_id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  status: string;
  storage_name: string;
  expires_at: string | null;
};

type FileIndexRow = {
  file_id: string;
  user_id: string;
  status: FileIndexStatus;
  mime_type: string | null;
  page_count: number;
  indexed_pages: number;
  char_count: number;
  chunk_count: number;
  embedded_count: number;
  error: string | null;
  created_at: string;
  updated_at: string;
};

type IndexGlobal = typeof globalThis & {
  __linknestIndexRunning?: boolean;
  __linknestIndexKickTimer?: ReturnType<typeof setTimeout>;
  __linknestIndexTimer?: ReturnType<typeof setInterval>;
};

/** Picks the extractor for a file based on its extension and MIME type. */
export function classifyFileForIndex(name: string, mimeType: string | null | undefined): ExtractKind {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  const mime = (mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (ext === "pdf" || mime === "application/pdf") return "pdf";
  if (TEXT_EXTENSIONS.has(ext)) return "text";
  if (mime.startsWith("text/") || TEXT_MIME_TYPES.has(mime)) return "text";
  return "unsupported";
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/\u0000/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function findChunkBreak(text: string, start: number, targetEnd: number): number {
  const hardEnd = Math.min(text.length, targetEnd);
  const lower = Math.min(hardEnd, start + Math.max(120, Math.floor((hardEnd - start) * 0.55)));
  const windowText = text.slice(lower, hardEnd);
  for (const separator of ["\n\n", "\n", ". ", "? ", "! ", "; ", " "]) {
    const index = windowText.lastIndexOf(separator);
    if (index >= 0) {
      return lower + index + (separator === " " ? 0 : separator.length);
    }
  }
  return hardEnd;
}

/**
 * Splits text into overlapping passages of roughly `targetChars` characters,
 * preferring paragraph, line, sentence and word boundaries in that order.
 */
export function chunkText(
  raw: string,
  options: { targetChars?: number; overlapChars?: number } = {},
): string[] {
  const target = Math.max(120, Math.floor(options.targetChars ?? PASSAGE_TARGET_CHARS));
  const overlap = Math.max(
    0,
    Math.min(Math.floor(options.overlapChars ?? PASSAGE_OVERLAP_CHARS), Math.floor(target / 3)),
  );
  const cleaned = raw.replace(/\r\n?/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!cleaned) return [];

  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    const end =
      start + target >= cleaned.length ? cleaned.length : findChunkBreak(cleaned, start, start + target);
    const chunk = cleaned.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= cleaned.length) break;

    let next = Math.max(end - overlap, start + 1);
    if (next > 0 && next < end && !/\s/.test(cleaned[next - 1] ?? "")) {
      const space = cleaned.indexOf(" ", next);
      const newline = cleaned.indexOf("\n", next);
      const candidates = [space, newline].filter((index) => index >= 0 && index < end - 40);
      if (candidates.length > 0) next = Math.min(...candidates) + 1;
    }
    start = Math.max(next, start + 1);
  }
  return chunks;
}

/** Converts extracted pages into ordered, page-tagged passages (capped). */
export function buildPassages(result: ExtractionResult): { passages: PassageDraft[]; truncated: boolean } {
  const passages: PassageDraft[] = [];
  for (const page of result.pages) {
    for (const content of chunkText(page.text)) {
      if (passages.length >= MAX_PASSAGES_PER_FILE) {
        return { passages, truncated: true };
      }
      passages.push({ page: page.page, chunkIndex: passages.length, content });
    }
  }
  return { passages, truncated: false };
}

function looksLikeBinaryText(sample: string): boolean {
  if (!sample.trim()) return true;
  const nulCount = (sample.match(/\u0000/g) ?? []).length;
  const replacementCount = (sample.match(/\uFFFD/g) ?? []).length;
  return nulCount > sample.length * 0.01 || replacementCount > sample.length * 0.05;
}

/**
 * Reads at most the first TEXT_READ_LIMIT_BYTES and decodes UTF-8. Returns null
 * when the file is empty or appears to be binary despite its text label.
 */
export async function extractTextFile(
  fullPath: string,
  sizeBytes: number,
): Promise<ExtractionResult | null> {
  const readBytes = Math.max(0, Math.min(sizeBytes, TEXT_READ_LIMIT_BYTES));
  if (readBytes === 0) return null;

  const handle = await fs.promises.open(fullPath, "r");
  let buffer: Buffer;
  let bytesRead = 0;
  try {
    const target = Buffer.alloc(readBytes);
    const result = await handle.read(target, 0, readBytes, 0);
    bytesRead = result.bytesRead;
    buffer = target.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }

  const decoded = new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  if (looksLikeBinaryText(decoded.slice(0, 20_000))) return null;

  let partial = sizeBytes > bytesRead;
  let text = normalizeExtractedText(decoded);
  if (text.length > MAX_INDEX_CHARS) {
    const sliced = text.slice(0, MAX_INDEX_CHARS);
    const lastBreak = sliced.lastIndexOf("\n");
    text = (lastBreak > MAX_INDEX_CHARS * 0.8 ? sliced.slice(0, lastBreak) : sliced).trim();
    partial = true;
  }
  if (!text) return null;

  return {
    kind: "text",
    pages: [{ page: null, text }],
    totalPages: 1,
    indexedPages: 1,
    charCount: text.length,
    partial,
  };
}

/**
 * Extracts text page-by-page from a PDF using unpdf (bounded pages/characters).
 * Returns null when the document has no extractable text (e.g. a scan).
 */
export async function extractPdfFile(
  fullPath: string,
  sizeBytes: number,
): Promise<ExtractionResult | null> {
  if (sizeBytes > MAX_INDEXABLE_FILE_BYTES) {
    throw new Error("File is too large to index.");
  }
  const buffer = await fs.promises.readFile(fullPath);
  if (buffer.byteLength === 0) return null;

  const { getDocumentProxy, extractText } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(buffer), { maxImageSize: 16_777_216 });
  try {
    const totalPages = pdf.numPages ?? 0;
    if (totalPages <= 0) return null;
    const pageCount = Math.min(totalPages, MAX_PDF_PAGES);
    const pageNumbers = Array.from({ length: pageCount }, (_, index) => index + 1);
    const extracted = await extractText(pdf, { pages: pageNumbers });
    const rawPages = Array.isArray(extracted.text) ? extracted.text : [extracted.text];

    const pages: ExtractedPage[] = [];
    let chars = 0;
    let partial = totalPages > pageCount;
    for (let index = 0; index < rawPages.length; index += 1) {
      const pageText = normalizeExtractedText(rawPages[index] ?? "");
      if (!pageText) continue;
      if (chars + pageText.length > MAX_INDEX_CHARS) {
        const remaining = MAX_INDEX_CHARS - chars;
        if (remaining > 0) {
          pages.push({
            page: pageNumbers[index],
            text: pageText.slice(0, remaining).trim(),
          });
          chars += remaining;
        }
        partial = true;
        break;
      }
      pages.push({ page: pageNumbers[index], text: pageText });
      chars += pageText.length;
    }

    if (pages.length === 0) return null;
    return {
      kind: "pdf",
      pages,
      totalPages,
      indexedPages: pages.length,
      charCount: chars,
      partial,
    };
  } finally {
    try {
      await pdf.loadingTask.destroy();
    } catch {
      // The document proxy may already be closed after a parse error.
    }
  }
}

// ---------------------------------------------------------------------------
// Database helpers
// ---------------------------------------------------------------------------

function getOwnedFileRow(fileId: string, userId: string): FileRow | undefined {
  return getDb()
    .prepare(
      `SELECT id, user_id, name, mime_type, size_bytes, status, storage_name, expires_at
       FROM shared_files WHERE id = ? AND user_id = ?`,
    )
    .get(fileId, userId) as FileRow | undefined;
}

function isRowExpired(row: Pick<FileRow, "expires_at">, nowMs: number = Date.now()): boolean {
  return Boolean(row.expires_at && Date.parse(row.expires_at) <= nowMs);
}

function rowToIndexRecord(row: FileIndexRow): FileIndexRecord {
  return {
    fileId: row.file_id,
    userId: row.user_id,
    status: row.status,
    mimeType: row.mime_type,
    pageCount: row.page_count,
    indexedPages: row.indexed_pages,
    charCount: row.char_count,
    chunkCount: row.chunk_count,
    embeddedCount: row.embedded_count,
    error: row.error,
    updatedAt: row.updated_at,
  };
}

export function getFileIndexStatusForUser(
  fileId: string,
  userId: string,
): FileIndexRecord | null {
  const row = getDb()
    .prepare("SELECT * FROM file_index_status WHERE file_id = ? AND user_id = ?")
    .get(fileId, userId) as FileIndexRow | undefined;
  return row ? rowToIndexRecord(row) : null;
}

/**
 * Records that a completed upload should be text-indexed. Idempotent; the
 * actual work happens in the background worker or on the next question.
 */
export function enqueueFileIndexing(userId: string, fileId: string): void {
  const row = getOwnedFileRow(fileId, userId);
  if (!row || row.status !== "complete" || isRowExpired(row)) return;
  const now = nowIso();
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO file_index_status
         (file_id, user_id, status, mime_type, created_at, updated_at)
       VALUES (?, ?, 'pending', ?, ?, ?)`,
    )
    .run(fileId, userId, row.mime_type, now, now);
}

/** Queues every completed, non-expired file of one user that has no status row yet. */
export function ensureUserFilesQueued(userId: string): void {
  const now = nowIso();
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO file_index_status
         (file_id, user_id, status, mime_type, created_at, updated_at)
       SELECT f.id, f.user_id, 'pending', f.mime_type, ?, ?
       FROM shared_files f
       WHERE f.user_id = ?
         AND f.status = 'complete'
         AND (f.expires_at IS NULL OR f.expires_at > ?)`,
    )
    .run(now, now, userId, now);
}

/** Backfills every user's completed files (used by the background scheduler). */
export function ensureAllFilesQueued(): void {
  const now = nowIso();
  getDb()
    .prepare(
      `INSERT OR IGNORE INTO file_index_status
         (file_id, user_id, status, mime_type, created_at, updated_at)
       SELECT f.id, f.user_id, 'pending', f.mime_type, ?, ?
       FROM shared_files f
       WHERE f.status = 'complete'
         AND (f.expires_at IS NULL OR f.expires_at > ?)`,
    )
    .run(now, now, now);
}

/** Removes all extracted passages and status for a file (delete/expiry). */
export function deleteFileIndexData(fileId: string): void {
  const db = getDb();
  db.prepare("DELETE FROM file_passages WHERE file_id = ?").run(fileId);
  db.prepare("DELETE FROM file_index_status WHERE file_id = ?").run(fileId);
}

function countPendingForUser(userId: string): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS count FROM file_index_status
       WHERE user_id = ? AND status IN ('pending', 'processing')`,
    )
    .get(userId) as { count: number };
  return row.count;
}

export function countPendingFileIndexes(userId: string): number {
  return countPendingForUser(userId);
}

function recoverStaleProcessing(): void {
  const cutoff = new Date(Date.now() - PROCESSING_STALE_MS).toISOString();
  getDb()
    .prepare(
      `UPDATE file_index_status SET status = 'pending', updated_at = ?
       WHERE status = 'processing' AND updated_at <= ?`,
    )
    .run(nowIso(), cutoff);
}

type ClaimedFile = FileRow & { index_status: FileIndexStatus };

function claimNextPendingFile(): ClaimedFile | null {
  const db = getDb();
  const claim = db.transaction((): ClaimedFile | null => {
    const candidate = db
      .prepare(
        `SELECT f.id, f.user_id, f.name, f.mime_type, f.size_bytes, f.status,
                f.storage_name, f.expires_at
         FROM file_index_status s
         JOIN shared_files f ON f.id = s.file_id
         WHERE s.status = 'pending'
         ORDER BY s.created_at ASC, s.rowid ASC
         LIMIT 1`,
      )
      .get() as FileRow | undefined;
    if (!candidate) return null;

    const changed = db
      .prepare(
        `UPDATE file_index_status SET status = 'processing', updated_at = ?
         WHERE file_id = ? AND status = 'pending'`,
      )
      .run(nowIso(), candidate.id);
    if (changed.changes === 0) return null;
    return { ...candidate, index_status: "processing" };
  });
  return claim();
}

function finishUnsupported(fileId: string, mimeType: string, error: string | null): void {
  const db = getDb();
  const now = nowIso();
  db.transaction(() => {
    db.prepare("DELETE FROM file_passages WHERE file_id = ?").run(fileId);
    db.prepare(
      `UPDATE file_index_status
       SET status = 'unsupported', mime_type = ?, page_count = 0, indexed_pages = 0,
           char_count = 0, chunk_count = 0, embedded_count = 0, error = ?, updated_at = ?
       WHERE file_id = ?`,
    ).run(mimeType, error, now, fileId);
  })();
}

function markIndexFailed(fileId: string, error: unknown): void {
  const message =
    (error instanceof Error && error.message ? error.message : String(error ?? "Indexing failed"))
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, MAX_ERROR_CHARS) || "Indexing failed";
  try {
    getDb()
      .prepare(
        `UPDATE file_index_status SET status = 'failed', error = ?, updated_at = ?
         WHERE file_id = ?`,
      )
      .run(message, nowIso(), fileId);
  } catch {
    // The file may have been deleted while it was being processed.
  }
}

async function embedPassages(
  passages: PassageDraft[],
  embed: EmbedTexts | null,
): Promise<Array<number[] | null>> {
  const embeddings: Array<number[] | null> = new Array(passages.length).fill(null);
  if (!embed || passages.length === 0) return embeddings;

  const limit = Math.min(passages.length, MAX_EMBEDDED_PASSAGES);
  for (let offset = 0; offset < limit; offset += EMBED_BATCH_SIZE) {
    const batch = passages.slice(offset, Math.min(limit, offset + EMBED_BATCH_SIZE));
    try {
      const vectors = await embed(batch.map((passage) => passage.content));
      for (let index = 0; index < batch.length; index += 1) {
        const vector = vectors[index];
        if (Array.isArray(vector) && vector.length > 0) {
          embeddings[offset + index] = vector;
        }
      }
    } catch (error) {
      // Embeddings are an enhancement; keep the lexical index and stop trying
      // further batches so one API outage doesn't stall the queue.
      console.warn(
        "[file-index] Embedding batch failed, keeping keyword passages only:",
        (error as Error).message,
      );
      break;
    }
  }
  return embeddings;
}

function storagePathForRow(row: Pick<FileRow, "storage_name">): string {
  if (!/^[a-zA-Z0-9._-]+$/.test(row.storage_name)) {
    throw new Error("Invalid file storage name.");
  }
  return path.join(getFilesStorageDir(), row.storage_name);
}

async function processClaimedFile(row: ClaimedFile, embedOverride?: EmbedTexts): Promise<void> {
  const db = getDb();
  try {
    if (row.status !== "complete" || isRowExpired(row)) {
      finishUnsupported(row.id, row.mime_type, "The file is no longer available to index.");
      return;
    }

    const kind = classifyFileForIndex(row.name, row.mime_type);
    if (kind === "unsupported") {
      finishUnsupported(row.id, row.mime_type, null);
      return;
    }
    if (row.size_bytes > MAX_INDEXABLE_FILE_BYTES) {
      finishUnsupported(row.id, row.mime_type, "File is too large to index.");
      return;
    }

    const fullPath = storagePathForRow(row);
    if (!fs.existsSync(fullPath)) {
      throw new Error("The stored file is missing.");
    }
    const stat = await fs.promises.stat(fullPath);
    if (stat.size !== row.size_bytes) {
      throw new Error("The stored file is incomplete.");
    }

    const extracted =
      kind === "pdf"
        ? await extractPdfFile(fullPath, row.size_bytes)
        : await extractTextFile(fullPath, row.size_bytes);
    if (!extracted) {
      finishUnsupported(row.id, row.mime_type, "No readable text was found.");
      return;
    }

    const { passages, truncated } = buildPassages(extracted);
    if (passages.length === 0) {
      finishUnsupported(row.id, row.mime_type, "No readable text was found.");
      return;
    }

    const embed = embedOverride ?? (isAiConfigured() ? aiEmbedMany : null);
    const embeddings = await embedPassages(passages, embed);
    const embeddedCount = embeddings.filter((vector) => vector !== null).length;
    const partial = extracted.partial || truncated;
    const now = nowIso();

    db.transaction(() => {
      db.prepare("DELETE FROM file_passages WHERE file_id = ?").run(row.id);
      const insert = db.prepare(
        `INSERT INTO file_passages
           (id, file_id, user_id, page, chunk_index, content, embedding, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      passages.forEach((passage, index) => {
        const vector = embeddings[index] ?? null;
        insert.run(
          crypto.randomUUID(),
          row.id,
          row.user_id,
          passage.page,
          passage.chunkIndex,
          passage.content,
          vector ? JSON.stringify(vector) : null,
          now,
        );
      });
      db.prepare(
        `UPDATE file_index_status
         SET status = ?, mime_type = ?, page_count = ?, indexed_pages = ?, char_count = ?,
             chunk_count = ?, embedded_count = ?, error = NULL, updated_at = ?
         WHERE file_id = ?`,
      ).run(
        partial ? "partial" : "ready",
        row.mime_type,
        extracted.totalPages,
        extracted.indexedPages,
        extracted.charCount,
        passages.length,
        embeddedCount,
        now,
        row.id,
      );
    })();
  } catch (error) {
    markIndexFailed(row.id, error);
  }
}

/**
 * Processes up to `limit` pending files, one at a time. Returns how many files
 * were handled. Safe to call from routes, scripts and the background scheduler;
 * a process-wide flag prevents overlapping runs.
 */
export async function drainFileIndexQueue(
  limit = 5,
  options: { embed?: EmbedTexts } = {},
): Promise<number> {
  const globalState = globalThis as IndexGlobal;
  if (globalState.__linknestIndexRunning) return 0;
  globalState.__linknestIndexRunning = true;
  let processed = 0;
  try {
    recoverStaleProcessing();
    for (let index = 0; index < Math.max(1, limit); index += 1) {
      const row = claimNextPendingFile();
      if (!row) break;
      await processClaimedFile(row, options.embed);
      processed += 1;
    }
  } finally {
    globalState.__linknestIndexRunning = false;
  }
  return processed;
}

/**
 * Ensures the user's completed files are queued and waits briefly (up to
 * `timeoutMs`) for them to finish indexing so a question asked right after an
 * upload can see the file. Returns the number of files still pending/processing.
 */
export async function waitForUserIndexing(userId: string, timeoutMs = 2500): Promise<number> {
  ensureUserFilesQueued(userId);
  let remaining = countPendingForUser(userId);
  if (remaining === 0) return 0;

  const deadline = Date.now() + Math.max(0, timeoutMs);
  while (remaining > 0 && Date.now() < deadline) {
    const globalState = globalThis as IndexGlobal;
    if (!globalState.__linknestIndexRunning) {
      await drainFileIndexQueue(2);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    remaining = countPendingForUser(userId);
  }
  return remaining;
}

/** Schedules the background queue drain shortly (fire-and-forget). */
export function kickFileIndexWorker(): void {
  const globalState = globalThis as IndexGlobal;
  if (globalState.__linknestIndexKickTimer) return;
  const timer = setTimeout(() => {
    globalState.__linknestIndexKickTimer = undefined;
    void drainFileIndexQueue(5).catch((error) => {
      console.error("[file-index] Background drain failed:", error);
    });
  }, 25);
  timer.unref?.();
  globalState.__linknestIndexKickTimer = timer;
}

function indexIntervalMs(): number {
  const raw = Number(process.env.FILE_INDEX_INTERVAL_MS);
  return Number.isFinite(raw) && raw >= 1000 ? Math.floor(raw) : DEFAULT_WORKER_INTERVAL_MS;
}

/**
 * Starts the in-process indexing worker once per server process. It backfills
 * any completed files without a status row and drains pending work.
 */
export function startFileIndexScheduler(): void {
  const globalState = globalThis as IndexGlobal;
  if (globalState.__linknestIndexTimer) return;

  const run = async () => {
    try {
      ensureAllFilesQueued();
    } catch (error) {
      console.error("[file-index] Could not queue files:", error);
    }
    try {
      await drainFileIndexQueue(3);
    } catch (error) {
      console.error("[file-index] Scheduled drain failed:", error);
    }
  };

  globalState.__linknestIndexTimer = setInterval(() => {
    void run();
  }, indexIntervalMs());
  globalState.__linknestIndexTimer.unref?.();

  const firstRun = setTimeout(() => {
    void run();
  }, 2000);
  firstRun.unref?.();
}
