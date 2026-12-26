import { describe, expect, it } from "vitest";
import {
  DEFAULT_CHUNK_SIZE_BYTES,
  DEFAULT_LARGE_FILE_THRESHOLD_BYTES,
  DEFAULT_LARGE_FILE_TTL_MS,
  DEFAULT_UPLOAD_CONCURRENCY,
  FILE_POLICY_NOTICE,
  computeExpiresAt,
  contentDispositionAttachment,
  expectedChunkSize,
  formatBytes,
  formatCountdown,
  formatEta,
  formatSpeed,
  isLargeFile,
  parseRangeHeader,
  totalChunkCount,
  uploadedBytesForChunks,
} from "@/lib/file-policy";
import { buildBookmarklet, parseTagInput } from "@/lib/share";

const GiB = 1024 * 1024 * 1024;

describe("large file expiry policy", () => {
  it("treats only files strictly larger than 2GB as expiring", () => {
    expect(DEFAULT_LARGE_FILE_THRESHOLD_BYTES).toBe(2 * GiB);
    expect(isLargeFile(2 * GiB)).toBe(false);
    expect(isLargeFile(2 * GiB + 1)).toBe(true);
    expect(isLargeFile(3 * GiB)).toBe(true);
    expect(isLargeFile(2 * GiB, 2 * GiB)).toBe(false);
  });

  it("sets a 3-day expiry for large files and null for small files", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(DEFAULT_LARGE_FILE_TTL_MS).toBe(3 * 24 * 60 * 60 * 1000);
    const expires = computeExpiresAt(3 * GiB, { now });
    expect(expires).toBe("2026-01-04T00:00:00.000Z");
    expect(computeExpiresAt(2 * GiB, { now })).toBeNull();
    expect(computeExpiresAt(50 * 1024 * 1024, { now })).toBeNull();
  });

  it("keeps the required notice text exact", () => {
    expect(FILE_POLICY_NOTICE).toBe(
      "Files larger than 2GB automatically expire and delete after 3 days. Files 2GB or smaller and saved links/videos are kept permanently.",
    );
  });
});

describe("chunk math and formatting", () => {
  it("computes chunk counts, sizes and uploaded bytes", () => {
    expect(DEFAULT_CHUNK_SIZE_BYTES).toBe(32 * 1024 * 1024);
    expect(DEFAULT_UPLOAD_CONCURRENCY).toBe(8);
    const size = 8 * 1024 * 1024 + 123;
    const chunk = 4 * 1024 * 1024;
    expect(totalChunkCount(size, chunk)).toBe(3);
    expect(expectedChunkSize(0, size, chunk)).toBe(chunk);
    expect(expectedChunkSize(2, size, chunk)).toBe(123);
    expect(uploadedBytesForChunks(new Set([0, 2]), size, chunk, 3)).toBe(chunk + 123);
    expect(uploadedBytesForChunks(new Set([0, 1, 2]), size, chunk, 3)).toBe(size);
    expect(uploadedBytesForChunks(new Set([99]), size, chunk, 3)).toBe(0);
  });

  it("formats bytes, speed, ETA and countdowns", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(3 * GiB)).toBe("3 GB");
    expect(formatSpeed(0)).toBe("0.00 MB/s");
    expect(formatSpeed(25 * 1024 * 1024)).toBe("25.0 MB/s");
    expect(formatSpeed(120 * 1024 * 1024)).toBe("120 MB/s");
    expect(formatEta(null)).toBe("calculating");
    expect(formatEta(0.4)).toBe("<1s");
    expect(formatEta(75)).toBe("1m 15s");
    expect(formatEta(3 * 3600 + 25 * 60)).toBe("3h 25m");

    const now = Date.parse("2026-01-01T00:00:00.000Z");
    expect(formatCountdown("2026-01-03T14:00:00.000Z", now)).toBe("2d 14h 00m");
    expect(formatCountdown("2026-01-01T02:03:04.000Z", now)).toBe("2h 03m 04s");
    expect(formatCountdown("2026-01-01T00:05:09.000Z", now)).toBe("5m 09s");
    expect(formatCountdown("2025-12-31T23:59:59.000Z", now)).toBe("Expired");
  });
});

describe("HTTP Range parsing and download headers", () => {
  const size = 1000;

  it("parses normal, open-ended, suffix and clamped ranges", () => {
    expect(parseRangeHeader(null, size)).toBeNull();
    expect(parseRangeHeader("", size)).toBeNull();
    expect(parseRangeHeader("bytes=0-99", size)).toEqual({ start: 0, end: 99 });
    expect(parseRangeHeader("bytes=900-", size)).toEqual({ start: 900, end: 999 });
    expect(parseRangeHeader("bytes=950-5000", size)).toEqual({ start: 950, end: 999 });
    expect(parseRangeHeader("bytes=-100", size)).toEqual({ start: 900, end: 999 });
    expect(parseRangeHeader("bytes=-5000", size)).toEqual({ start: 0, end: 999 });
  });

  it("rejects malformed and unsatisfiable ranges", () => {
    expect(parseRangeHeader("bytes=1000-1001", size)).toBe("invalid");
    expect(parseRangeHeader("bytes=50-10", size)).toBe("invalid");
    expect(parseRangeHeader("bytes=-0", size)).toBe("invalid");
    expect(parseRangeHeader("bytes=-", size)).toBe("invalid");
    expect(parseRangeHeader("bytes=0-1,4-5", size)).toBe("invalid");
    expect(parseRangeHeader("items=0-10", size)).toBe("invalid");
    expect(parseRangeHeader("bytes=0-10", 0)).toBe("invalid");
  });

  it("builds an RFC 6266 attachment header with unicode fallback", () => {
    expect(contentDispositionAttachment("report.pdf")).toBe(
      "attachment; filename=\"report.pdf\"; filename*=UTF-8''report.pdf",
    );
    const unicode = contentDispositionAttachment("မြန်မာ film.mp4");
    expect(unicode).toContain("attachment; filename=\"");
    expect(unicode).toContain("filename*=UTF-8''");
    expect(unicode).toContain(encodeURIComponent("မြန်မာ film.mp4"));
    expect(contentDispositionAttachment('a"b\r\n.txt')).not.toContain("\n");
  });
});

describe("share helpers", () => {
  it("builds a bookmarklet that opens /save with url and title", () => {
    const code = buildBookmarklet("https://linknest.example/");
    expect(code.startsWith("javascript:")).toBe(true);
    expect(code).toContain("https://linknest.example/save?autosave=1&url=");
    expect(code).toContain("encodeURIComponent(location.href)");
    expect(code).toContain("encodeURIComponent(document.title)");
  });

  it("normalizes comma, semicolon and hash separated tags", () => {
    expect(parseTagInput("Study, #ai; study ,  recipe ,,")).toEqual(["Study", "ai", "recipe"]);
    expect(parseTagInput("")).toEqual([]);
  });
});
