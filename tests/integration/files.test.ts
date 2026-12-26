import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { buildFileDownloadResponse } from "@/lib/file-response";
import {
  cleanupExpiredFiles,
  completeFileUpload,
  createFileRecord,
  createShareTokenForFile,
  deleteFileForUser,
  getFileForUser,
  getFileWithChunksForUser,
  getOwnerFileDownload,
  getSharedFileByToken,
  getSharedFileDownload,
  listFilesForUser,
  writeFileChunk,
  writeFileChunkFromStream,
} from "@/lib/files";
import type { PublicUser } from "@/lib/types";
import { expectAppError, setupTempDb, type TempDb } from "./helpers";

const THRESHOLD = 150_000;
const CHUNK = 65_536; // minimum configurable chunk size (64 KiB)
const BIG_SIZE = 200_000;
const TTL_MS = 3 * 24 * 60 * 60 * 1000;

let db: TempDb;
let owner: PublicUser;
let other: PublicUser;
let originalThreshold: string | undefined;
let originalChunk: string | undefined;
let originalStorage: string | undefined;

function makeBytes(size: number, seed = 7): Buffer {
  const buffer = Buffer.alloc(size);
  for (let index = 0; index < size; index += 1) {
    buffer[index] = (index * 31 + seed) % 251;
  }
  return buffer;
}

beforeAll(async () => {
  db = setupTempDb();
  originalThreshold = process.env.LARGE_FILE_THRESHOLD_BYTES;
  originalChunk = process.env.UPLOAD_CHUNK_SIZE_BYTES;
  originalStorage = process.env.FILE_STORAGE_DIR;
  process.env.LARGE_FILE_THRESHOLD_BYTES = String(THRESHOLD);
  process.env.UPLOAD_CHUNK_SIZE_BYTES = String(CHUNK);
  process.env.FILE_STORAGE_DIR = path.join(db.dir, "files");
  delete process.env.LARGE_FILE_TTL_MS;

  owner = await createUser({
    name: "File Owner",
    username: "fileowner",
    email: "file-owner@test.local",
    password: "password123",
  });
  other = await createUser({
    name: "Other User",
    email: "file-other@test.local",
    password: "password123",
  });
});

afterAll(() => {
  if (originalThreshold === undefined) delete process.env.LARGE_FILE_THRESHOLD_BYTES;
  else process.env.LARGE_FILE_THRESHOLD_BYTES = originalThreshold;
  if (originalChunk === undefined) delete process.env.UPLOAD_CHUNK_SIZE_BYTES;
  else process.env.UPLOAD_CHUNK_SIZE_BYTES = originalChunk;
  if (originalStorage === undefined) delete process.env.FILE_STORAGE_DIR;
  else process.env.FILE_STORAGE_DIR = originalStorage;
  db.cleanup();
});

function streamFromBytes(...parts: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
}

async function expectFileError(promise: Promise<unknown>, status: number, pattern?: RegExp) {
  try {
    await promise;
  } catch (error) {
    expectAppError(error, status, pattern);
    return;
  }
  throw new Error(`Expected rejection with status ${status}`);
}

function expectFileErrorSync(fn: () => unknown, status: number, pattern?: RegExp) {
  try {
    fn();
  } catch (error) {
    expectAppError(error, status, pattern);
    return;
  }
  throw new Error(`Expected error with status ${status}`);
}

describe("file uploads, expiry and sharing", () => {
  let bigId = "";
  let smallId = "";
  let bigBytes: Buffer = Buffer.alloc(0);
  let shareToken = "";

  it("reserves large files with a 3-day expiry and small files permanently", async () => {
    const before = Date.now();
    const big = await createFileRecord(owner.id, {
      name: "conference-recording.mp4",
      sizeBytes: BIG_SIZE,
      mimeType: "video/mp4",
    });
    bigId = big.id;
    expect(big.status).toBe("uploading");
    expect(big.chunkSize).toBe(CHUNK);
    expect(big.totalChunks).toBe(4);
    expect(big.expiresAt).toBeTruthy();
    const expiryMs = Date.parse(big.expiresAt as string);
    expect(expiryMs).toBeGreaterThanOrEqual(before + TTL_MS - 5000);
    expect(expiryMs).toBeLessThanOrEqual(Date.now() + TTL_MS + 5000);

    const small = await createFileRecord(owner.id, {
      name: "notes.txt",
      sizeBytes: 1000,
      mimeType: "text/plain",
    });
    smallId = small.id;
    expect(small.expiresAt).toBeNull();
    expect(small.totalChunks).toBe(1);

    const storedPath = path.join(db.dir, "files", `${big.id}.bin`);
    expect(fs.existsSync(storedPath)).toBe(true);
    expect(fs.statSync(storedPath).size).toBe(BIG_SIZE);

    expect(listFilesForUser(owner.id).map((file) => file.id).sort()).toEqual([bigId, smallId].sort());
    expect(listFilesForUser(other.id)).toEqual([]);
    expect(getFileForUser(bigId, other.id)).toBeNull();
  });

  it("validates file size and metadata limits", async () => {
    await expectFileError(
      createFileRecord(owner.id, { name: "empty.bin", sizeBytes: 0 }),
      400,
    );
    await expectFileError(
      createFileRecord(owner.id, { name: "bad.bin", sizeBytes: 1.5 }),
      400,
    );
    await expectFileError(
      createFileRecord(owner.id, { name: "huge.bin", sizeBytes: 26 * 1024 * 1024 * 1024 }),
      413,
    );
  });

  it("treats retried upload-init requests with the same client key as one reservation", async () => {
    const key = "retry-key-12345678";
    const first = await createFileRecord(owner.id, {
      name: "retry-upload.bin",
      sizeBytes: 1000,
      clientKey: key,
    });
    const again = await createFileRecord(owner.id, {
      name: "retry-upload.bin",
      sizeBytes: 1000,
      clientKey: key,
    });
    expect(again.id).toBe(first.id);
    expect(listFilesForUser(owner.id).filter((file) => file.name === "retry-upload.bin")).toHaveLength(1);

    // Concurrent retries of the same init request also resolve to one file.
    const [a, b] = await Promise.all([
      createFileRecord(owner.id, {
        name: "race.bin",
        sizeBytes: 1000,
        clientKey: "race-key-12345678",
      }),
      createFileRecord(owner.id, {
        name: "race.bin",
        sizeBytes: 1000,
        clientKey: "race-key-12345678",
      }),
    ]);
    expect(a.id).toBe(b.id);
    expect(listFilesForUser(owner.id).filter((file) => file.name === "race.bin")).toHaveLength(1);

    // Keys are scoped per user, and malformed keys are rejected.
    const otherFile = await createFileRecord(other.id, {
      name: "retry-upload.bin",
      sizeBytes: 1000,
      clientKey: key,
    });
    expect(otherFile.id).not.toBe(first.id);
    await expectFileError(
      createFileRecord(owner.id, { name: "bad.bin", sizeBytes: 1000, clientKey: "x" }),
      400,
    );

    // Cleanup from an abandoned upload card never removes a completed file.
    await writeFileChunk(owner.id, first.id, 0, makeBytes(1000));
    expect(completeFileUpload(owner.id, first.id).status).toBe("complete");
    deleteFileForUser(owner.id, first.id, { incompleteOnly: true });
    expect(getFileForUser(first.id, owner.id)?.status).toBe("complete");

    deleteFileForUser(owner.id, first.id);
    deleteFileForUser(owner.id, a.id);
    deleteFileForUser(other.id, otherFile.id);
  });

  it("accepts concurrent/out-of-order chunks, counts duplicates once and verifies completion", async () => {
    bigBytes = makeBytes(BIG_SIZE, 3);
    const slices = [0, 1, 2, 3].map((index) =>
      bigBytes.subarray(index * CHUNK, Math.min(BIG_SIZE, (index + 1) * CHUNK)),
    );
    expect(slices.map((slice) => slice.length)).toEqual([CHUNK, CHUNK, CHUNK, BIG_SIZE - 3 * CHUNK]);

    // Strangers can't write chunks.
    await expectFileError(writeFileChunk(other.id, bigId, 0, slices[0]), 404);

    // Out-of-range index and wrong chunk length are rejected.
    await expectFileError(writeFileChunk(owner.id, bigId, 4, slices[0]), 400);
    await expectFileError(writeFileChunk(owner.id, bigId, 0, Buffer.alloc(10)), 400);

    // Short streaming uploads are rejected without being recorded.
    await expectFileError(
      writeFileChunkFromStream(
        owner.id,
        bigId,
        1,
        streamFromBytes(new Uint8Array(slices[1].subarray(0, 10))),
      ),
      400,
      /should be 65536 bytes, received 10/,
    );
    await expectFileError(writeFileChunkFromStream(owner.id, bigId, 1, null), 400);

    // Upload chunk 2 via a multi-part request stream, then 0, duplicate 0,
    // and chunk 3 in parallel.
    const first = await writeFileChunkFromStream(
      owner.id,
      bigId,
      2,
      streamFromBytes(
        new Uint8Array(slices[2].subarray(0, 1024)),
        new Uint8Array(slices[2].subarray(1024)),
      ),
    );
    expect(first.uploadedBytes).toBe(CHUNK);
    const parallel = await Promise.all([
      writeFileChunk(owner.id, bigId, 0, slices[0]),
      writeFileChunk(owner.id, bigId, 0, slices[0]),
      writeFileChunk(owner.id, bigId, 3, slices[3]),
    ]);
    expect(parallel.some((result) => result.alreadyUploaded)).toBe(true);

    const partial = getFileWithChunksForUser(bigId, owner.id);
    expect(partial?.file.status).toBe("uploading");
    expect(partial?.uploadedChunks).toEqual([0, 2, 3]);
    expect(partial?.file.uploadedBytes).toBe(2 * CHUNK + (BIG_SIZE - 3 * CHUNK));

    // Completion fails until every chunk is present.
    expectFileErrorSync(() => completeFileUpload(owner.id, bigId), 409);

    // Resume: the client can ask which chunks exist and send only missing ones.
    const missing = [0, 1, 2, 3].filter((index) => !partial?.uploadedChunks.includes(index));
    expect(missing).toEqual([1]);
    await writeFileChunk(owner.id, bigId, 1, slices[1]);

    const complete = completeFileUpload(owner.id, bigId);
    expect(complete.status).toBe("complete");
    expect(complete.uploadedBytes).toBe(BIG_SIZE);
    expect(complete.completedAt).toBeTruthy();
    expect(complete.expiresAt).toBe(partial?.file.expiresAt);
    expect(completeFileUpload(owner.id, bigId).status).toBe("complete");

    const storedBytes = fs.readFileSync(path.join(db.dir, "files", `${bigId}.bin`));
    expect(storedBytes.equals(bigBytes)).toBe(true);

    // Completed uploads reject further chunks.
    await expectFileError(writeFileChunk(owner.id, bigId, 1, slices[1]), 409);
  });

  it("streams downloads with byte ranges and no-store headers", async () => {
    const download = getOwnerFileDownload(owner.id, bigId);
    const full = buildFileDownloadResponse(
      new Request("http://localhost/api/files/x/download"),
      download.path,
      download.file,
    );
    expect(full.status).toBe(200);
    expect(full.headers.get("Content-Length")).toBe(String(BIG_SIZE));
    expect(full.headers.get("Accept-Ranges")).toBe("bytes");
    expect(full.headers.get("Content-Type")).toBe("video/mp4");
    expect(full.headers.get("Content-Disposition")).toContain("conference-recording.mp4");
    expect(full.headers.get("Cache-Control")).toContain("no-store");
    const fullBytes = Buffer.from(await full.arrayBuffer());
    expect(fullBytes.equals(bigBytes)).toBe(true);

    const partial = buildFileDownloadResponse(
      new Request("http://localhost/api/files/x/download", {
        headers: { Range: "bytes=65530-65550" },
      }),
      download.path,
      download.file,
    );
    expect(partial.status).toBe(206);
    expect(partial.headers.get("Content-Range")).toBe(`bytes 65530-65550/${BIG_SIZE}`);
    expect(partial.headers.get("Content-Length")).toBe("21");
    const partialBytes = Buffer.from(await partial.arrayBuffer());
    expect(partialBytes.equals(bigBytes.subarray(65530, 65551))).toBe(true);

    const suffix = buildFileDownloadResponse(
      new Request("http://localhost/api/files/x/download", {
        headers: { Range: "bytes=-100" },
      }),
      download.path,
      download.file,
    );
    expect(suffix.status).toBe(206);
    expect(Buffer.from(await suffix.arrayBuffer()).equals(bigBytes.subarray(BIG_SIZE - 100))).toBe(
      true,
    );

    const invalid = buildFileDownloadResponse(
      new Request("http://localhost/api/files/x/download", {
        headers: { Range: "bytes=999999-" },
      }),
      download.path,
      download.file,
    );
    expect(invalid.status).toBe(416);
    expect(invalid.headers.get("Content-Range")).toBe(`bytes */${BIG_SIZE}`);

    // Other users cannot use owner download accessors.
    expectFileErrorSync(() => getOwnerFileDownload(other.id, bigId), 404);

    // Incomplete files can't be downloaded.
    expectFileErrorSync(() => getOwnerFileDownload(owner.id, smallId), 409);
  });

  it("creates public share tokens that work without an account until expiry", async () => {
    // Incomplete uploads cannot be shared.
    expectFileErrorSync(() => createShareTokenForFile(owner.id, smallId), 409);

    shareToken = createShareTokenForFile(owner.id, bigId);
    expect(shareToken).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(createShareTokenForFile(owner.id, bigId)).toBe(shareToken);
    expectFileErrorSync(() => createShareTokenForFile(other.id, bigId), 404);

    const shared = getSharedFileByToken(shareToken);
    expect(shared?.name).toBe("conference-recording.mp4");
    expect(shared?.uploaderName).toBe("File Owner");
    expect(shared?.expiresAt).toBeTruthy();
    expect(shared).not.toHaveProperty("shareToken");
    expect(shared).not.toHaveProperty("storageName");

    const sharedDownload = getSharedFileDownload(shareToken);
    expect(sharedDownload).not.toBeNull();
    const response = buildFileDownloadResponse(
      new Request(`http://localhost/api/share/${shareToken}/download`, {
        headers: { Range: "bytes=0-9" },
      }),
      sharedDownload!.path,
      sharedDownload!.file,
    );
    expect(response.status).toBe(206);
    expect(Buffer.from(await response.arrayBuffer()).equals(bigBytes.subarray(0, 10))).toBe(true);

    expect(getSharedFileByToken("short")).toBeNull();
    expect(getSharedFileByToken("../etc/passwd")).toBeNull();
    expect(getSharedFileDownload("A".repeat(32))).toBeNull();

    // Expired large files vanish from public share APIs immediately.
    getDb()
      .prepare("UPDATE shared_files SET expires_at = ? WHERE id = ?")
      .run(new Date(Date.now() - 1000).toISOString(), bigId);
    expect(getSharedFileByToken(shareToken)).toBeNull();
    expect(getSharedFileDownload(shareToken)).toBeNull();
    expectFileErrorSync(() => getOwnerFileDownload(owner.id, bigId), 410);
    expectFileErrorSync(() => createShareTokenForFile(owner.id, bigId), 410);
    // Put the original expiry back for the cleanup test.
    getDb()
      .prepare("UPDATE shared_files SET expires_at = ? WHERE id = ?")
      .run(new Date(Date.now() + TTL_MS).toISOString(), bigId);
  });

  it("cleanup deletes only expired large files from disk and database", async () => {
    // Complete the small file so we can verify it survives cleanup.
    const smallBytes = makeBytes(1000, 5);
    await writeFileChunk(owner.id, smallId, 0, smallBytes);
    const small = completeFileUpload(owner.id, smallId);
    expect(small.expiresAt).toBeNull();

    // A freshly-uploaded large file isn't deleted before its 3-day expiry.
    const early = await cleanupExpiredFiles(new Date());
    expect(early.removed).toBe(0);
    expect(getFileForUser(bigId, owner.id)).not.toBeNull();

    // Even if a small file somehow had a past expiry timestamp, the size guard
    // makes sure it is never touched by the cleanup worker.
    getDb()
      .prepare("UPDATE shared_files SET expires_at = ? WHERE id = ?")
      .run("2000-01-01T00:00:00.000Z", smallId);
    const guarded = await cleanupExpiredFiles(new Date());
    expect(guarded.removed).toBe(0);
    expect(getFileForUser(smallId, owner.id)).not.toBeNull();
    getDb().prepare("UPDATE shared_files SET expires_at = NULL WHERE id = ?").run(smallId);

    // After the 3-day expiry the large file is removed from disk and DB.
    const future = new Date(Date.now() + TTL_MS + 60_000);
    const cleaned = await cleanupExpiredFiles(future);
    expect(cleaned.removed).toBe(1);
    expect(cleaned.names).toEqual(["conference-recording.mp4"]);
    expect(cleaned.freedBytes).toBe(BIG_SIZE);
    expect(getFileForUser(bigId, owner.id)).toBeNull();
    expect(getFileWithChunksForUser(bigId, owner.id)).toBeNull();
    expect(getSharedFileByToken(shareToken)).toBeNull();
    expect(fs.existsSync(path.join(db.dir, "files", `${bigId}.bin`))).toBe(false);

    // Small permanent file and its bytes remain.
    expect(getFileForUser(smallId, owner.id)?.status).toBe("complete");
    expect(fs.existsSync(path.join(db.dir, "files", `${smallId}.bin`))).toBe(true);

    // A second cleanup pass is a no-op.
    expect((await cleanupExpiredFiles(future)).removed).toBe(0);
  });

  it("manual delete removes both storage and database rows", async () => {
    deleteFileForUser(owner.id, smallId);
    expect(getFileForUser(smallId, owner.id)).toBeNull();
    expect(fs.existsSync(path.join(db.dir, "files", `${smallId}.bin`))).toBe(false);
    expectFileErrorSync(() => deleteFileForUser(owner.id, smallId), 404);
  });

  it("usernames work for login, and existing accounts get derived usernames", async () => {
    expect(owner.username).toBe("fileowner");
    expect(other.username).toBe("otheruser");
    const { authenticateUser } = await import("@/lib/auth");
    expect((await authenticateUser("fileowner", "password123"))?.id).toBe(owner.id);
    expect((await authenticateUser("@fileowner", "password123"))?.id).toBe(owner.id);
    expect((await authenticateUser("otheruser", "password123"))?.id).toBe(other.id);
    expect(await authenticateUser("fileowner", "wrong-password")).toBeNull();
  });
});
