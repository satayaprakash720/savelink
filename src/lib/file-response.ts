import fs from "node:fs";
import { Readable } from "node:stream";
import { contentDispositionAttachment, parseRangeHeader } from "@/lib/file-policy";

type DownloadMeta = {
  name: string;
  mimeType?: string | null;
};

/**
 * Streams a file directly from disk with HTTP Range support and no intentional
 * throttling. File contents are never buffered fully in memory.
 */
export function buildFileDownloadResponse(
  request: Request,
  filePath: string,
  meta: DownloadMeta,
): Response {
  const stat = fs.statSync(filePath);
  const size = stat.size;
  const range = parseRangeHeader(request.headers.get("range"), size);
  const baseHeaders: Record<string, string> = {
    "Content-Type": meta.mimeType || "application/octet-stream",
    "Content-Disposition": contentDispositionAttachment(meta.name),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  };

  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${size}` },
    });
  }

  const start = range ? range.start : 0;
  const end = range ? range.end : Math.max(0, size - 1);
  const length = size === 0 ? 0 : end - start + 1;
  const headers: Record<string, string> = {
    ...baseHeaders,
    "Content-Length": String(length),
  };
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;

  if (request.method === "HEAD" || size === 0) {
    return new Response(null, { status: range ? 206 : 200, headers });
  }

  const nodeStream = fs.createReadStream(filePath, { start, end });
  const body = Readable.toWeb(nodeStream) as unknown as ReadableStream;
  return new Response(body, { status: range ? 206 : 200, headers });
}
