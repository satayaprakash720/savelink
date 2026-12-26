/**
 * Shared (server + browser) rules for large file transfers.
 * Nothing here touches Node APIs, so it is safe to import in client components.
 */

export const DEFAULT_LARGE_FILE_THRESHOLD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB
export const DEFAULT_LARGE_FILE_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 3 days
export const DEFAULT_CHUNK_SIZE_BYTES = 32 * 1024 * 1024; // 32 MB
export const DEFAULT_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024 * 1024; // 25 GB
export const DEFAULT_UPLOAD_CONCURRENCY = 8;

export const FILE_POLICY_NOTICE =
  "Files larger than 2GB automatically expire and delete after 3 days. Files 2GB or smaller and saved links/videos are kept permanently.";

export type ExpiryOptions = {
  thresholdBytes?: number;
  ttlMs?: number;
  now?: Date;
};

/** Only files strictly larger than the threshold (2 GB by default) expire. */
export function isLargeFile(
  sizeBytes: number,
  thresholdBytes: number = DEFAULT_LARGE_FILE_THRESHOLD_BYTES,
): boolean {
  return sizeBytes > thresholdBytes;
}

/** Returns an ISO expiry timestamp for large files, or null for permanent files. */
export function computeExpiresAt(sizeBytes: number, options: ExpiryOptions = {}): string | null {
  const threshold = options.thresholdBytes ?? DEFAULT_LARGE_FILE_THRESHOLD_BYTES;
  const ttl = options.ttlMs ?? DEFAULT_LARGE_FILE_TTL_MS;
  const now = options.now ?? new Date();
  if (!isLargeFile(sizeBytes, threshold)) return null;
  return new Date(now.getTime() + ttl).toISOString();
}

export function expectedChunkSize(index: number, sizeBytes: number, chunkSize: number): number {
  return Math.max(0, Math.min(chunkSize, sizeBytes - index * chunkSize));
}

export function totalChunkCount(sizeBytes: number, chunkSize: number): number {
  return Math.ceil(sizeBytes / chunkSize);
}

export function uploadedBytesForChunks(
  uploaded: ReadonlySet<number>,
  sizeBytes: number,
  chunkSize: number,
  totalChunks: number,
): number {
  let total = 0;
  for (const index of uploaded) {
    if (index < 0 || index >= totalChunks) continue;
    total += expectedChunkSize(index, sizeBytes, chunkSize);
  }
  return Math.min(sizeBytes, total);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  if (unit === 0) return `${Math.round(value)} B`;
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const formatted = value.toFixed(digits).replace(/\.?0+$/, "");
  return `${formatted || "0"} ${units[unit]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return "0.00 MB/s";
  const mb = bytesPerSecond / (1024 * 1024);
  const digits = mb >= 100 ? 0 : mb >= 10 ? 1 : 2;
  return `${mb.toFixed(digits)} MB/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "calculating";
  if (seconds < 1) return "<1s";
  const total = Math.ceil(seconds);
  if (total < 60) return `${total}s`;
  if (total < 3600) return `${Math.floor(total / 60)}m ${total % 60}s`;
  if (total < 86400) return `${Math.floor(total / 3600)}h ${Math.floor((total % 3600) / 60)}m`;
  return `${Math.floor(total / 86400)}d ${Math.floor((total % 86400) / 3600)}h`;
}

/** Compact live countdown, e.g. "2d 14h 05m" or "12m 08s". */
export function formatCountdown(expiresAt: string | Date, nowMs: number = Date.now()): string {
  const target = expiresAt instanceof Date ? expiresAt.getTime() : Date.parse(expiresAt);
  if (!Number.isFinite(target)) return "Expired";
  const diff = target - nowMs;
  if (diff <= 0) return "Expired";
  const total = Math.floor(diff / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}d ${String(hours).padStart(2, "0")}h ${String(minutes).padStart(2, "0")}m`;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(seconds).padStart(2, "0")}s`;
  if (minutes > 0) return `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

export type ByteRange = { start: number; end: number };

/**
 * Parses a single HTTP Range header. Returns null when no Range was sent,
 * "invalid" for malformed/unsatisfiable ranges, or the inclusive byte range.
 */
export function parseRangeHeader(
  header: string | null | undefined,
  totalSize: number,
): ByteRange | null | "invalid" {
  if (!header) return null;
  const value = header.trim();
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match) return "invalid";
  if (totalSize <= 0) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";

  if (!rawStart) {
    // Suffix range: last N bytes.
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return "invalid";
    const start = Math.max(0, totalSize - suffix);
    return { start, end: totalSize - 1 };
  }

  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) return "invalid";
  if (!rawEnd) return { start, end: totalSize - 1 };
  const requestedEnd = Number(rawEnd);
  if (!Number.isSafeInteger(requestedEnd) || requestedEnd < start) return "invalid";
  return { start, end: Math.min(requestedEnd, totalSize - 1) };
}

/** RFC 6266 attachment header with an ASCII fallback and UTF-8 filename*. */
export function contentDispositionAttachment(filename: string): string {
  const cleaned = filename.replace(/[\r\n]/g, " ").trim() || "download";
  const asciiFallback =
    cleaned
      .replace(/[^\x20-\x7e]/g, "_")
      .replace(/["\\]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_+|_+$/g, "") || "download";
  const encoded = encodeURIComponent(cleaned).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}
