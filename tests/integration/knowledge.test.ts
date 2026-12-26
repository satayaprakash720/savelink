import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  createFileRecord,
  cleanupExpiredFiles,
  completeFileUpload,
  deleteFileForUser,
  getFileForUser,
  writeFileChunk,
} from "@/lib/files";
import {
  drainFileIndexQueue,
  ensureUserFilesQueued,
  getFileIndexStatusForUser,
} from "@/lib/file-index";
import { createGroup, joinGroupByCode } from "@/lib/groups";
import { insertItem } from "@/lib/items";
import { composeLocalAnswer, retrieveKnowledge } from "@/lib/knowledge";
import type { Analysis, PublicUser } from "@/lib/types";
import { makeTestPdf } from "../fixtures/pdf";
import { setupTempDb, type TempDb } from "./helpers";

let db: TempDb;
let owner: PublicUser;
let other: PublicUser;
let embedder: PublicUser;
let batchUser: PublicUser;
let skipper: PublicUser;
let deleter: PublicUser;

let originalThreshold: string | undefined;
let originalTtl: string | undefined;
let originalStorage: string | undefined;

beforeAll(async () => {
  db = setupTempDb();
  originalThreshold = process.env.LARGE_FILE_THRESHOLD_BYTES;
  originalTtl = process.env.LARGE_FILE_TTL_MS;
  originalStorage = process.env.FILE_STORAGE_DIR;
  delete process.env.LARGE_FILE_THRESHOLD_BYTES;
  delete process.env.LARGE_FILE_TTL_MS;
  process.env.FILE_STORAGE_DIR = path.join(db.dir, "files");
  process.env.OPENAI_API_KEY = "";

  const makeUser = (prefix: string) =>
    createUser({
      name: `Knowledge ${prefix}`,
      username: `knowledge-${prefix}`,
      email: `knowledge-${prefix}@test.local`,
      password: "password123",
    });
  owner = await makeUser("owner");
  other = await makeUser("other");
  embedder = await makeUser("embedder");
  batchUser = await makeUser("batch");
  skipper = await makeUser("skipper");
  deleter = await makeUser("deleter");
});

afterAll(() => {
  if (originalThreshold === undefined) delete process.env.LARGE_FILE_THRESHOLD_BYTES;
  else process.env.LARGE_FILE_THRESHOLD_BYTES = originalThreshold;
  if (originalTtl === undefined) delete process.env.LARGE_FILE_TTL_MS;
  else process.env.LARGE_FILE_TTL_MS = originalTtl;
  if (originalStorage === undefined) delete process.env.FILE_STORAGE_DIR;
  else process.env.FILE_STORAGE_DIR = originalStorage;
  db.cleanup();
});

async function uploadBuffer(
  userId: string,
  name: string,
  mimeType: string,
  buffer: Buffer,
) {
  const file = await createFileRecord(userId, {
    name,
    sizeBytes: buffer.byteLength,
    mimeType,
  });
  await writeFileChunk(userId, file.id, 0, buffer);
  return completeFileUpload(userId, file.id);
}

function uploadText(userId: string, name: string, content: string, mimeType = "text/plain") {
  return uploadBuffer(userId, name, mimeType, Buffer.from(content, "utf8"));
}

function countIndexRows(fileId: string): { status: number; passages: number } {
  const database = getDb();
  const status = database
    .prepare("SELECT COUNT(*) AS count FROM file_index_status WHERE file_id = ?")
    .get(fileId) as { count: number };
  const passages = database
    .prepare("SELECT COUNT(*) AS count FROM file_passages WHERE file_id = ?")
    .get(fileId) as { count: number };
  return { status: status.count, passages: passages.count };
}

function makeAnalysis(overrides: Partial<Analysis> = {}): Analysis {
  return {
    platform: "website",
    kind: "article",
    title: "A saved link",
    creator: null,
    description: null,
    thumbnailUrl: null,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    summary: null,
    summaryEn: null,
    keyPoints: [],
    actionSteps: [],
    keywords: [],
    language: "en",
    embedding: null,
    status: "ready",
    statusMessage: null,
    ...overrides,
  };
}

describe("Ask Your Nest indexing and retrieval", () => {
  it("indexes a completed text upload lazily on the first question and quotes it with a citation", async () => {
    const file = await uploadText(
      owner.id,
      "launch-checklist.txt",
      [
        "Launch checklist",
        "",
        "The beta invites go out on Monday morning. Remember to prepare the demo workspace and the feedback form.",
      ].join("\n"),
    );

    // Completion only queues indexing; the upload response never waits on it.
    expect(file.expiresAt).toBeNull();
    expect(getFileIndexStatusForUser(file.id, owner.id)?.status).toBe("pending");

    // Asking right after upload drains the queue, extracts passages and returns a
    // grounded extractive answer (OPENAI_API_KEY is empty in tests).
    const result = await retrieveKnowledge(owner.id, "When do the beta invites go out?");
    expect(result.passages.length).toBeGreaterThan(0);
    expect(result.passages[0]).toMatchObject({
      ref: "S1",
      kind: "file",
      sourceId: file.id,
      title: "launch-checklist.txt",
      page: null,
    });
    expect(result.passages[0].content).toContain("Monday morning");
    expect(result.passages[0].semanticScore).toBeNull();

    expect(result.sources[0]).toMatchObject({
      ref: "S1",
      kind: "file",
      title: "launch-checklist.txt",
      fileId: file.id,
      page: null,
      href: `/api/files/${file.id}/download`,
    });
    expect(result.sources[0].snippet).toContain("Monday morning");

    const status = getFileIndexStatusForUser(file.id, owner.id);
    expect(status?.status).toBe("ready");
    expect(status?.chunkCount).toBe(result.passages.length > 2 ? status?.chunkCount : 1);
    expect(status?.chunkCount).toBeGreaterThan(0);
    expect(status?.embeddedCount).toBe(0);
    expect(status?.error).toBeNull();

    const local = composeLocalAnswer("When do the beta invites go out?", result.passages);
    expect(local).toContain("Monday morning");
    expect(local).toContain("[S1]");
    expect(local).toContain("launch-checklist.txt");

    // Files are owner-only: another user cannot retrieve or cite them.
    const otherResult = await retrieveKnowledge(other.id, "When do the beta invites go out?", {
      includeLinks: false,
    });
    expect(otherResult.passages).toEqual([]);
    expect(otherResult.sources).toEqual([]);
    expect(getFileIndexStatusForUser(file.id, other.id)).toBeNull();
    expect(composeLocalAnswer("When do the beta invites go out?", []).toLowerCase()).toContain(
      "couldn't find",
    );

    // A question with no lexical overlap returns nothing rather than guessing.
    const unrelated = await retrieveKnowledge(owner.id, "What is the chocolate cake recipe?", {
      waitMs: 0,
      includeLinks: false,
    });
    expect(unrelated.passages).toEqual([]);
  });

  it("extracts PDF text page-by-page and cites the matching page", async () => {
    const pdf = makeTestPdf([
      "Alpha page explains the nectar collector calibration steps for new labs.",
      "Beta page lists the quarterly orchid watering schedule and misting routine.",
    ]);
    const file = await uploadBuffer(owner.id, "field-guide.pdf", "application/pdf", pdf);
    expect(getFileIndexStatusForUser(file.id, owner.id)?.status).toBe("pending");

    await ensureUserFilesQueued(owner.id);
    expect(await drainFileIndexQueue(10)).toBe(1);

    const status = getFileIndexStatusForUser(file.id, owner.id);
    expect(status?.status).toBe("ready");
    expect(status?.pageCount).toBe(2);
    expect(status?.indexedPages).toBe(2);
    expect(status?.error).toBeNull();

    const orchid = await retrieveKnowledge(owner.id, "What is the orchid watering schedule?", {
      waitMs: 0,
      includeLinks: false,
    });
    expect(orchid.passages.length).toBeGreaterThan(0);
    expect(orchid.passages[0]).toMatchObject({
      kind: "file",
      sourceId: file.id,
      title: "field-guide.pdf",
      page: 2,
    });
    expect(orchid.passages[0].content).toContain("orchid watering schedule");
    expect(orchid.sources[0]).toMatchObject({ page: 2, title: "field-guide.pdf" });
    expect(composeLocalAnswer("What is the orchid watering schedule?", orchid.passages)).toContain(
      "field-guide.pdf, p. 2",
    );

    const nectar = await retrieveKnowledge(owner.id, "What are the nectar collector calibration steps?", {
      waitMs: 0,
      includeLinks: false,
    });
    expect(nectar.passages[0]).toMatchObject({ sourceId: file.id, page: 1 });
    expect(nectar.passages[0].content).toContain("nectar collector calibration");
  });

  it("merges optional embeddings with keyword matches and falls back gracefully", async () => {
    const file = await uploadText(
      embedder.id,
      "resilience-handbook.txt",
      "The incident retro template lives in the operations wiki. Teams review outages every Friday afternoon.",
    );
    ensureUserFilesQueued(embedder.id);
    expect(
      await drainFileIndexQueue(10, { embed: async (texts) => texts.map(() => [1, 0, 0]) }),
    ).toBe(1);

    const status = getFileIndexStatusForUser(file.id, embedder.id);
    expect(status?.status).toBe("ready");
    expect(status?.embeddedCount).toBeGreaterThan(0);
    expect(status?.embeddedCount).toBe(status?.chunkCount);

    const stored = getDb()
      .prepare("SELECT embedding FROM file_passages WHERE file_id = ? ORDER BY chunk_index ASC")
      .all(file.id) as Array<{ embedding: string | null }>;
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every((row) => row.embedding !== null)).toBe(true);

    // Pure nonsense tokens find nothing when semantic retrieval is disabled...
    const lexicalOnly = await retrieveKnowledge(embedder.id, "xylophone zebra?", {
      waitMs: 0,
      includeLinks: false,
      useSemantic: false,
    });
    expect(lexicalOnly.passages).toEqual([]);

    // ...but a matching query embedding surfaces the passage semantically.
    const semantic = await retrieveKnowledge(embedder.id, "xylophone zebra?", {
      waitMs: 0,
      includeLinks: false,
      embedQuery: async () => [1, 0, 0],
    });
    expect(semantic.passages.length).toBeGreaterThan(0);
    expect(semantic.passages[0]).toMatchObject({ kind: "file", sourceId: file.id });
    expect(semantic.passages[0].content).toContain("incident retro template");
    expect(semantic.passages[0].semanticScore).not.toBeNull();
    expect(semantic.passages[0].semanticScore ?? 0).toBeGreaterThan(0.9);

    // A failing query embedder logs and falls back to keyword matching.
    const degraded = await retrieveKnowledge(embedder.id, "Where is the incident retro template?", {
      waitMs: 0,
      includeLinks: false,
      embedQuery: async () => {
        throw new Error("embedding service unavailable");
      },
    });
    expect(degraded.passages.length).toBeGreaterThan(0);
    expect(degraded.passages[0]).toMatchObject({ kind: "file", sourceId: file.id });
    expect(degraded.passages[0].semanticScore).toBeNull();
  });

  it("embeds in batches of at most 64 and caps embedded passages per file", async () => {
    const paragraphs = Array.from({ length: 100 }, (_, index) => {
      const filler = `section${index} ` + "archive record ".repeat(50);
      return filler.trim();
    }).join("\n\n");
    const file = await uploadText(batchUser.id, "bulk-archive.txt", paragraphs);
    ensureUserFilesQueued(batchUser.id);

    const batchSizes: number[] = [];
    expect(
      await drainFileIndexQueue(10, {
        embed: async (texts) => {
          batchSizes.push(texts.length);
          return texts.map(() => [0.5, 0.5, 0]);
        },
      }),
    ).toBe(1);

    const status = getFileIndexStatusForUser(file.id, batchUser.id);
    expect(status?.status).toBe("ready");
    expect(status?.chunkCount).toBeGreaterThan(64);
    expect(status?.chunkCount).toBeLessThanOrEqual(800);
    expect(status?.embeddedCount).toBe(status?.chunkCount);
    expect(batchSizes.length).toBeGreaterThan(1);
    expect(batchSizes.every((size) => size > 0 && size <= 64)).toBe(true);
    expect(batchSizes.reduce((sum, size) => sum + size, 0)).toBe(status?.chunkCount);

    const embeddedRows = getDb()
      .prepare(
        "SELECT COUNT(*) AS count FROM file_passages WHERE file_id = ? AND embedding IS NOT NULL",
      )
      .get(file.id) as { count: number };
    expect(embeddedRows.count).toBe(status?.embeddedCount);
  });

  it("retrieves saved links using existing access rules and never leaks private items", async () => {
    const personal = insertItem({
      userId: owner.id,
      groupId: null,
      url: "https://example.test/private-routine",
      canonicalUrl: "https://example.test/private-routine",
      note: null,
      analysis: makeAnalysis({
        title: "Private Routine",
        summary: "The privateperson routine is a secret morning stretch.",
        keywords: ["privateperson", "routine"],
      }),
    });

    const group = createGroup(owner.id, "Knowledge Team");
    const joined = joinGroupByCode(other.id, group.inviteCode);
    expect(joined.alreadyMember).toBe(false);
    const groupItem = insertItem({
      userId: owner.id,
      groupId: group.id,
      url: "https://example.test/kaizen-notes",
      canonicalUrl: "https://example.test/kaizen-notes",
      note: null,
      analysis: makeAnalysis({
        title: "Kaizen Notes",
        summary: "Kaizen means continuous small improvements every day.",
        keyPoints: ["Ask the team for one small improvement each week."],
        keywords: ["kaizen", "improvement"],
      }),
    });

    // A group member can ask about the shared link and gets a clickable source.
    const groupResult = await retrieveKnowledge(other.id, "What does kaizen mean?", {
      waitMs: 0,
    });
    expect(groupResult.passages.length).toBeGreaterThan(0);
    const groupPassage = groupResult.passages.find((passage) => passage.sourceId === groupItem.id);
    expect(groupPassage).toBeDefined();
    expect(groupPassage).toMatchObject({
      kind: "item",
      title: "Kaizen Notes",
      page: null,
      href: `/app/item/${groupItem.id}`,
    });
    expect(groupPassage?.content).toContain("continuous small improvements");
    const groupSource = groupResult.sources.find((source) => source.ref === groupPassage?.ref);
    expect(groupSource).toMatchObject({
      kind: "item",
      itemId: groupItem.id,
      href: `/app/item/${groupItem.id}`,
      title: "Kaizen Notes",
    });

    // The owner's personal link stays invisible to the other user (and vice versa).
    const otherPrivate = await retrieveKnowledge(other.id, "What is the privateperson routine?", {
      waitMs: 0,
    });
    expect(otherPrivate.passages.filter((p) => p.sourceId === personal.id)).toEqual([]);
    expect(otherPrivate.passages).toEqual([]);

    const ownerPrivate = await retrieveKnowledge(owner.id, "What is the privateperson routine?", {
      waitMs: 0,
    });
    const ownerPassage = ownerPrivate.passages.find((passage) => passage.sourceId === personal.id);
    expect(ownerPassage).toMatchObject({ kind: "item", title: "Private Routine" });
    expect(ownerPassage?.content).toContain("secret morning stretch");
  });

  it("keeps uploads complete when extraction is unsupported, binary or broken", async () => {
    const video = await uploadBuffer(
      skipper.id,
      "clip.mp4",
      "video/mp4",
      Buffer.from("not really a video but a binary payload"),
    );
    const binary = await uploadBuffer(
      skipper.id,
      "binary.txt",
      "text/plain",
      Buffer.from("abc\u0000\u0000\u0000def\u0000\u0000ghi\u0000jkl"),
    );
    const broken = await uploadBuffer(
      skipper.id,
      "broken.pdf",
      "application/pdf",
      Buffer.from("%PDF-1.4\nthis is not a valid pdf body\n%%EOF"),
    );

    expect(await drainFileIndexQueue(10)).toBe(3);

    const videoStatus = getFileIndexStatusForUser(video.id, skipper.id);
    expect(videoStatus?.status).toBe("unsupported");
    expect(videoStatus?.error).toBeNull();
    expect(videoStatus?.chunkCount).toBe(0);

    const binaryStatus = getFileIndexStatusForUser(binary.id, skipper.id);
    expect(binaryStatus?.status).toBe("unsupported");
    expect(binaryStatus?.error).toContain("No readable text");

    const brokenStatus = getFileIndexStatusForUser(broken.id, skipper.id);
    expect(brokenStatus?.status).toBe("failed");
    expect(brokenStatus?.error).toBeTruthy();
    expect(brokenStatus?.chunkCount).toBe(0);

    // Uploads remain stored, downloadable and complete; only search is skipped.
    for (const file of [video, binary, broken]) {
      expect(getFileForUser(file.id, skipper.id)?.status).toBe("complete");
      expect(countIndexRows(file.id)).toEqual({ status: 1, passages: 0 });
    }

    const result = await retrieveKnowledge(skipper.id, "What does the clip or pdf say?", {
      waitMs: 0,
      includeLinks: false,
    });
    expect(result.passages).toEqual([]);
  });

  it("removes index rows on manual delete and on expiry cleanup", async () => {
    const doomed = await uploadText(
      deleter.id,
      "delete-me.txt",
      "The ephemeral deleteword appears only in this temporary note.",
    );
    await ensureUserFilesQueued(deleter.id);
    expect(await drainFileIndexQueue(10)).toBe(1);
    expect(getFileIndexStatusForUser(doomed.id, deleter.id)?.status).toBe("ready");
    expect(countIndexRows(doomed.id).passages).toBeGreaterThan(0);

    deleteFileForUser(deleter.id, doomed.id);
    expect(getFileForUser(doomed.id, deleter.id)).toBeNull();
    expect(countIndexRows(doomed.id)).toEqual({ status: 0, passages: 0 });

    // With a tiny threshold, one file is "large" (expires) and one stays permanent.
    process.env.LARGE_FILE_THRESHOLD_BYTES = "100";
    try {
      const expiring = await uploadText(
        deleter.id,
        "expiring.txt",
        "The expiringword note repeats for padding. ".repeat(18),
      );
      expect(expiring.expiresAt).toBeTruthy();

      const kept = await uploadText(
        deleter.id,
        "kept.txt",
        "The keptword note stays forever.",
      );
      expect(kept.expiresAt).toBeNull();

      await ensureUserFilesQueued(deleter.id);
      expect(await drainFileIndexQueue(10)).toBe(2);
      expect(getFileIndexStatusForUser(expiring.id, deleter.id)?.status).toBe("ready");
      expect(getFileIndexStatusForUser(kept.id, deleter.id)?.status).toBe("ready");

      // Before the 3-day expiry, nothing is cleaned up.
      expect((await cleanupExpiredFiles(new Date())).removed).toBe(0);

      const future = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000);
      const cleaned = await cleanupExpiredFiles(future);
      expect(cleaned.removed).toBeGreaterThanOrEqual(1);
      expect(getFileForUser(expiring.id, deleter.id)).toBeNull();
      expect(countIndexRows(expiring.id)).toEqual({ status: 0, passages: 0 });

      // The small permanent file and its searchable passages survive cleanup.
      expect(getFileForUser(kept.id, deleter.id)?.status).toBe("complete");
      expect(countIndexRows(kept.id).status).toBe(1);
      expect(countIndexRows(kept.id).passages).toBeGreaterThan(0);

      const keptAnswer = await retrieveKnowledge(deleter.id, "What does the keptword note say?", {
        waitMs: 0,
        includeLinks: false,
      });
      expect(keptAnswer.passages.map((passage) => passage.sourceId)).toContain(kept.id);
      expect(
        composeLocalAnswer("What does the keptword note say?", keptAnswer.passages),
      ).toContain("stays forever");

      const expiredAnswer = await retrieveKnowledge(
        deleter.id,
        "What does the expiringword note say?",
        { waitMs: 0, includeLinks: false },
      );
      expect(expiredAnswer.passages.map((passage) => passage.sourceId)).not.toContain(expiring.id);
    } finally {
      delete process.env.LARGE_FILE_THRESHOLD_BYTES;
    }
  });
});
