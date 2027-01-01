import crypto from "node:crypto";
import { z } from "zod";
import { getDb, nowIso } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { areFriends } from "@/lib/friends";
import type {
  Analysis,
  Item,
  ItemKind,
  ItemStatus,
  Platform,
  StoredItem,
} from "@/lib/types";

type ItemRow = {
  id: string;
  user_id: string;
  group_id: string | null;
  url: string;
  canonical_url: string;
  platform: Platform;
  kind: ItemKind;
  title: string;
  creator: string | null;
  description: string | null;
  thumbnail_url: string | null;
  transcript: string | null;
  transcript_source: string | null;
  transcript_language: string | null;
  transcript_en: string | null;
  transcript_my: string | null;
  summary: string | null;
  summary_en: string | null;
  summary_my: string | null;
  key_points: string;
  key_points_my: string;
  action_steps: string;
  action_steps_my: string;
  keywords: string;
  language: string | null;
  note: string | null;
  embedding: string | null;
  status: ItemStatus;
  status_message: string | null;
  created_at: string;
  updated_at: string;
  added_by_name: string;
  group_name: string | null;
  group_owner_id: string | null;
};

const ITEM_SELECT = `
  SELECT i.*, u.name AS added_by_name, g.name AS group_name, g.owner_id AS group_owner_id
  FROM items i
  JOIN users u ON u.id = i.user_id
  LEFT JOIN groups g ON g.id = i.group_id
`;

export const itemUpdateSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "Title cannot be empty.")
      .max(200, "Title must be 200 characters or fewer.")
      .optional(),
    note: z
      .string()
      .trim()
      .max(2000, "Note must be 2000 characters or fewer.")
      .nullable()
      .optional(),
    keywords: z
      .array(
        z
          .string()
          .trim()
          .min(1, "Keywords cannot be empty.")
          .max(40, "Each keyword must be 40 characters or fewer."),
      )
      .max(12, "You can add up to 12 keywords.")
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "No changes were provided.",
  });

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is string => typeof entry === "string");
  } catch {
    return [];
  }
}

function parseEmbedding(raw: string | null | undefined): number[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every((entry) => typeof entry === "number" && Number.isFinite(entry))
    ) {
      return parsed;
    }
  } catch {
    // ignore malformed embeddings
  }
  return null;
}

function rowToStoredItem(row: ItemRow, viewerId: string): StoredItem {
  const isAdder = row.user_id === viewerId;
  const isGroupOwner = row.group_id !== null && row.group_owner_id === viewerId;
  const canEdit = isAdder || isGroupOwner;
  return {
    id: row.id,
    userId: row.user_id,
    groupId: row.group_id,
    url: row.url,
    canonicalUrl: row.canonical_url,
    platform: row.platform,
    kind: row.kind,
    title: row.title,
    creator: row.creator,
    description: row.description,
    thumbnailUrl: row.thumbnail_url,
    transcript: row.transcript,
    transcriptSource: row.transcript_source,
    transcriptLanguage: row.transcript_language,
    transcriptEn: row.transcript_en ?? null,
    transcriptMy: row.transcript_my ?? null,
    summary: row.summary,
    summaryEn: row.summary_en,
    summaryMy: row.summary_my ?? null,
    keyPoints: parseStringArray(row.key_points),
    keyPointsMy: parseStringArray(row.key_points_my),
    actionSteps: parseStringArray(row.action_steps),
    actionStepsMy: parseStringArray(row.action_steps_my),
    keywords: parseStringArray(row.keywords),
    language: row.language,
    note: row.note,
    status: row.status,
    statusMessage: row.status_message,
    addedByName: row.added_by_name,
    groupName: row.group_name,
    groupOwnerId: row.group_owner_id,
    canEdit,
    canDelete: canEdit,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    embedding: parseEmbedding(row.embedding),
  };
}

export function stripEmbedding(item: StoredItem): Item {
  const publicItem: Item & { embedding?: unknown } = { ...item };
  delete publicItem.embedding;
  return publicItem;
}

function getStoredItemRowForUser(itemId: string, userId: string): ItemRow | undefined {
  return getDb()
    .prepare(
      `${ITEM_SELECT}
       WHERE i.id = ?
         AND (
           (i.group_id IS NULL AND i.user_id = ?)
           OR (i.group_id IS NULL AND EXISTS (
             SELECT 1 FROM friendships f
             WHERE f.status = 'accepted'
               AND (
                 (f.user_low_id = ? AND f.user_high_id = i.user_id)
                 OR (f.user_high_id = ? AND f.user_low_id = i.user_id)
               )
           ))
           OR (i.group_id IS NOT NULL AND EXISTS (
             SELECT 1 FROM group_members gm WHERE gm.group_id = i.group_id AND gm.user_id = ?
           ))
         )`,
    )
    .get(itemId, userId, userId, userId, userId) as ItemRow | undefined;
}

export function getStoredItemForUser(itemId: string, userId: string): StoredItem | null {
  const row = getStoredItemRowForUser(itemId, userId);
  return row ? rowToStoredItem(row, userId) : null;
}

export function getItemForUser(itemId: string, userId: string): Item | null {
  const stored = getStoredItemForUser(itemId, userId);
  return stored ? stripEmbedding(stored) : null;
}

export type ItemFilters = {
  groupId?: string;
  personal?: boolean;
  platform?: string;
  kind?: string;
  tag?: string;
};

export function listAccessibleStoredItems(userId: string, filters: ItemFilters = {}): StoredItem[] {
  const db = getDb();
  const params: unknown[] = [userId, userId];
  let sql = `${ITEM_SELECT}
    WHERE (
      (i.group_id IS NULL AND i.user_id = ?)
      OR (i.group_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM group_members gm WHERE gm.group_id = i.group_id AND gm.user_id = ?
      ))
    )`;

  if (filters.personal) {
    sql += " AND i.group_id IS NULL";
  } else if (filters.groupId) {
    sql += " AND i.group_id = ?";
    params.push(filters.groupId);
  }
  if (filters.platform) {
    sql += " AND i.platform = ?";
    params.push(filters.platform);
  }
  if (filters.kind) {
    sql += " AND i.kind = ?";
    params.push(filters.kind);
  }
  sql += " ORDER BY i.created_at DESC";

  let items = (db.prepare(sql).all(...params) as ItemRow[]).map((row) =>
    rowToStoredItem(row, userId),
  );

  if (filters.tag) {
    const wanted = filters.tag.trim().toLowerCase();
    items = items.filter((item) => item.keywords.some((tag) => tag.toLowerCase() === wanted));
  }
  return items;
}

export function listAccessibleItems(userId: string, filters: ItemFilters = {}): Item[] {
  return listAccessibleStoredItems(userId, filters).map(stripEmbedding);
}

/**
 * Lists an accepted friend's personal (non-group) items for read-only viewing.
 * Group libraries stay private to their own members, and friends never get
 * edit/delete rights (rowToStoredItem only grants those to the adder or group
 * owner).
 */
export function listFriendStoredItems(
  viewerId: string,
  friendId: string,
  filters: ItemFilters = {},
): StoredItem[] {
  if (!areFriends(viewerId, friendId)) {
    throw new AppError("Friend not found.", 404);
  }
  const db = getDb();
  const params: unknown[] = [friendId];
  let sql = `${ITEM_SELECT}
    WHERE i.group_id IS NULL AND i.user_id = ?`;

  if (filters.platform) {
    sql += " AND i.platform = ?";
    params.push(filters.platform);
  }
  if (filters.kind) {
    sql += " AND i.kind = ?";
    params.push(filters.kind);
  }
  sql += " ORDER BY i.created_at DESC";

  let items = (db.prepare(sql).all(...params) as ItemRow[]).map((row) =>
    rowToStoredItem(row, viewerId),
  );

  if (filters.tag) {
    const wanted = filters.tag.trim().toLowerCase();
    items = items.filter((item) => item.keywords.some((tag) => tag.toLowerCase() === wanted));
  }
  return items;
}

export function listFriendItems(
  viewerId: string,
  friendId: string,
  filters: ItemFilters = {},
): Item[] {
  return listFriendStoredItems(viewerId, friendId, filters).map(stripEmbedding);
}

export function findDuplicateItem(
  canonicalUrl: string,
  userId: string,
  groupId: string | null,
): Item | null {
  const db = getDb();
  const row =
    groupId === null
      ? (db
          .prepare(
            `${ITEM_SELECT} WHERE i.canonical_url = ? AND i.group_id IS NULL AND i.user_id = ? LIMIT 1`,
          )
          .get(canonicalUrl, userId) as ItemRow | undefined)
      : (db
          .prepare(`${ITEM_SELECT} WHERE i.canonical_url = ? AND i.group_id = ? LIMIT 1`)
          .get(canonicalUrl, groupId) as ItemRow | undefined);
  return row ? stripEmbedding(rowToStoredItem(row, userId)) : null;
}

export function normalizeKeywords(keywords: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of keywords) {
    const keyword = raw.replace(/^#+/, "").trim().replace(/\s+/g, " ");
    if (!keyword) continue;
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(key.slice(0, 40));
    if (result.length >= 12) break;
  }
  return result;
}

export function assertCanAddToGroup(userId: string, groupId: string | null): void {
  if (!groupId) return;
  const membership = getDb()
    .prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupId, userId);
  if (!membership) {
    throw new AppError("You are not a member of that group.", 403);
  }
}

export type InsertItemInput = {
  userId: string;
  groupId: string | null;
  url: string;
  canonicalUrl: string;
  note: string | null;
  analysis: Analysis;
};

export function insertItem(input: InsertItemInput): StoredItem {
  assertCanAddToGroup(input.userId, input.groupId);
  const db = getDb();
  const id = crypto.randomUUID();
  const now = nowIso();
  const a = input.analysis;

  db.prepare(
    `INSERT INTO items (
      id, user_id, group_id, url, canonical_url, platform, kind, title, creator, description,
      thumbnail_url, transcript, transcript_source, transcript_language, transcript_en, transcript_my,
      summary, summary_en, summary_my, key_points, key_points_my, action_steps, action_steps_my,
      keywords, language, note, embedding, status, status_message, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.userId,
    input.groupId,
    input.url,
    input.canonicalUrl,
    a.platform,
    a.kind,
    a.title,
    a.creator,
    a.description,
    a.thumbnailUrl,
    a.transcript,
    a.transcriptSource,
    a.transcriptLanguage,
    a.transcriptEn ?? null,
    a.transcriptMy ?? null,
    a.summary,
    a.summaryEn,
    a.summaryMy ?? null,
    JSON.stringify(a.keyPoints),
    JSON.stringify(a.keyPointsMy ?? []),
    JSON.stringify(a.actionSteps),
    JSON.stringify(a.actionStepsMy ?? []),
    JSON.stringify(normalizeKeywords(a.keywords)),
    a.language,
    input.note,
    a.embedding ? JSON.stringify(a.embedding) : null,
    a.status,
    a.statusMessage,
    now,
    now,
  );

  const stored = getStoredItemForUser(id, input.userId);
  if (!stored) throw new AppError("Could not save the link.", 500);
  return stored;
}

export type ItemUpdate = z.infer<typeof itemUpdateSchema>;

export function updateItemForUser(itemId: string, userId: string, input: ItemUpdate): Item {
  const patch = itemUpdateSchema.parse(input);
  const existing = getStoredItemForUser(itemId, userId);
  if (!existing) throw new AppError("Link not found.", 404);
  if (!existing.canEdit) {
    throw new AppError("You don't have permission to edit this link.", 403);
  }

  const nextTitle = patch.title ?? existing.title;
  const nextNote =
    patch.note === undefined ? existing.note : patch.note === null || patch.note === "" ? null : patch.note;
  const nextKeywords = patch.keywords ? normalizeKeywords(patch.keywords) : existing.keywords;

  getDb()
    .prepare(
      "UPDATE items SET title = ?, note = ?, keywords = ?, updated_at = ? WHERE id = ?",
    )
    .run(nextTitle, nextNote, JSON.stringify(nextKeywords), nowIso(), itemId);

  const updated = getItemForUser(itemId, userId);
  if (!updated) throw new AppError("Link not found.", 404);
  return updated;
}

export function deleteItemForUser(itemId: string, userId: string): void {
  const existing = getStoredItemForUser(itemId, userId);
  if (!existing) throw new AppError("Link not found.", 404);
  if (!existing.canDelete) {
    throw new AppError("Only the person who added this link or the group owner can delete it.", 403);
  }
  getDb().prepare("DELETE FROM items WHERE id = ?").run(itemId);
}

export function replaceItemAnalysis(
  itemId: string,
  userId: string,
  analysis: Analysis,
  options: { preserveTitle?: boolean; mergeKeywords?: boolean } = {},
): Item {
  const existing = getStoredItemForUser(itemId, userId);
  if (!existing) throw new AppError("Link not found.", 404);
  if (!existing.canEdit) {
    throw new AppError("You don't have permission to update this link.", 403);
  }
  const nextTitle = options.preserveTitle ? existing.title : analysis.title;
  // When a refreshed item now has clean English keywords, drop old
  // original-language keywords so earlier untranslated words do not linger.
  const newKeywordsAreLatin = analysis.keywords.every((keyword) => /^[\x20-\x7E]+$/.test(keyword));
  const keptExisting = options.mergeKeywords
    ? existing.keywords.filter(
        (keyword) => !newKeywordsAreLatin || /^[\x20-\x7E]+$/.test(keyword),
      )
    : [];
  const nextKeywords = options.mergeKeywords
    ? normalizeKeywords([...analysis.keywords, ...keptExisting])
    : normalizeKeywords(analysis.keywords);
  getDb()
    .prepare(
      `UPDATE items SET
        platform = ?, kind = ?, title = ?, creator = ?, description = ?, thumbnail_url = ?,
        transcript = ?, transcript_source = ?, transcript_language = ?, transcript_en = ?, transcript_my = ?,
        summary = ?, summary_en = ?, summary_my = ?, key_points = ?, key_points_my = ?,
        action_steps = ?, action_steps_my = ?, keywords = ?, language = ?, embedding = ?,
        status = ?, status_message = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      analysis.platform,
      analysis.kind,
      nextTitle,
      analysis.creator,
      analysis.description,
      analysis.thumbnailUrl,
      analysis.transcript,
      analysis.transcriptSource,
      analysis.transcriptLanguage,
      analysis.transcriptEn ?? null,
      analysis.transcriptMy ?? null,
      analysis.summary,
      analysis.summaryEn,
      analysis.summaryMy ?? null,
      JSON.stringify(analysis.keyPoints),
      JSON.stringify(analysis.keyPointsMy ?? []),
      JSON.stringify(analysis.actionSteps),
      JSON.stringify(analysis.actionStepsMy ?? []),
      JSON.stringify(nextKeywords),
      analysis.language,
      analysis.embedding ? JSON.stringify(analysis.embedding) : null,
      analysis.status,
      analysis.statusMessage,
      nowIso(),
      itemId,
    );

  const updated = getItemForUser(itemId, userId);
  if (!updated) throw new AppError("Link not found.", 404);
  return updated;
}

// ── Shared cache of processed public links ────────────────────────────────

type CacheRow = {
  canonical_url: string;
  platform: Platform;
  kind: ItemKind;
  title: string;
  creator: string | null;
  description: string | null;
  thumbnail_url: string | null;
  transcript: string | null;
  transcript_source: string | null;
  transcript_language: string | null;
  transcript_en: string | null;
  transcript_my: string | null;
  summary: string | null;
  summary_en: string | null;
  summary_my: string | null;
  key_points: string;
  key_points_my: string;
  action_steps: string;
  action_steps_my: string;
  keywords: string;
  language: string | null;
  embedding: string | null;
  status: ItemStatus;
  status_message: string | null;
};

export function getCachedAnalysis(canonicalUrl: string): Analysis | null {
  const row = getDb()
    .prepare("SELECT * FROM link_cache WHERE canonical_url = ?")
    .get(canonicalUrl) as CacheRow | undefined;
  if (!row) return null;
  return {
    platform: row.platform,
    kind: row.kind,
    title: row.title,
    creator: row.creator,
    description: row.description,
    thumbnailUrl: row.thumbnail_url,
    transcript: row.transcript,
    transcriptSource: row.transcript_source,
    transcriptLanguage: row.transcript_language,
    transcriptEn: row.transcript_en ?? null,
    transcriptMy: row.transcript_my ?? null,
    summary: row.summary,
    summaryEn: row.summary_en,
    summaryMy: row.summary_my ?? null,
    keyPoints: parseStringArray(row.key_points),
    keyPointsMy: parseStringArray(row.key_points_my),
    actionSteps: parseStringArray(row.action_steps),
    actionStepsMy: parseStringArray(row.action_steps_my),
    keywords: parseStringArray(row.keywords),
    language: row.language,
    embedding: parseEmbedding(row.embedding),
    status: row.status === "processing" ? "partial" : row.status,
    statusMessage: row.status_message,
  };
}

export function saveCachedAnalysis(canonicalUrl: string, analysis: Analysis): void {
  getDb()
    .prepare(
      `INSERT INTO link_cache (
        canonical_url, platform, kind, title, creator, description, thumbnail_url, transcript,
        transcript_source, transcript_language, transcript_en, transcript_my, summary, summary_en,
        summary_my, key_points, key_points_my, action_steps, action_steps_my, keywords, language,
        embedding, status, status_message, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(canonical_url) DO UPDATE SET
        platform = excluded.platform, kind = excluded.kind, title = excluded.title,
        creator = excluded.creator, description = excluded.description,
        thumbnail_url = excluded.thumbnail_url, transcript = excluded.transcript,
        transcript_source = excluded.transcript_source, transcript_language = excluded.transcript_language,
        transcript_en = excluded.transcript_en, transcript_my = excluded.transcript_my,
        summary = excluded.summary, summary_en = excluded.summary_en, summary_my = excluded.summary_my,
        key_points = excluded.key_points, key_points_my = excluded.key_points_my,
        action_steps = excluded.action_steps, action_steps_my = excluded.action_steps_my,
        keywords = excluded.keywords, language = excluded.language,
        embedding = excluded.embedding, status = excluded.status, status_message = excluded.status_message,
        updated_at = excluded.updated_at`,
    )
    .run(
      canonicalUrl,
      analysis.platform,
      analysis.kind,
      analysis.title,
      analysis.creator,
      analysis.description,
      analysis.thumbnailUrl,
      analysis.transcript,
      analysis.transcriptSource,
      analysis.transcriptLanguage,
      analysis.transcriptEn ?? null,
      analysis.transcriptMy ?? null,
      analysis.summary,
      analysis.summaryEn,
      analysis.summaryMy ?? null,
      JSON.stringify(analysis.keyPoints),
      JSON.stringify(analysis.keyPointsMy ?? []),
      JSON.stringify(analysis.actionSteps),
      JSON.stringify(analysis.actionStepsMy ?? []),
      JSON.stringify(normalizeKeywords(analysis.keywords)),
      analysis.language,
      analysis.embedding ? JSON.stringify(analysis.embedding) : null,
      analysis.status,
      analysis.statusMessage,
      nowIso(),
    );
}
