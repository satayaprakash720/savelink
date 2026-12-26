import { aiEmbed, isAiConfigured } from "@/lib/ai";
import { getDb, nowIso } from "@/lib/db";
import { chunkText, waitForUserIndexing } from "@/lib/file-index";
import { cosineSimilarity, searchItems, tokenizeQuery } from "@/lib/search";
import type { AssistantSource, Item } from "@/lib/types";

/**
 * Retrieval + local extractive answering for "Ask Your Nest".
 *
 * Sources are limited to what the asking user can already access:
 * - file passages: only the user's own ready/partial, completed, non-expired files
 * - saved links: the existing accessible-items rules (personal + joined groups)
 *
 * Public share tokens are never consulted here, so share links cannot leak
 * passages. Semantic scores are added only when embeddings exist.
 */

export type KnowledgePassage = {
  /** Citation ref used in answers, e.g. "S1". */
  ref: string;
  kind: "item" | "file";
  sourceId: string;
  title: string;
  page: number | null;
  content: string;
  href: string;
  score: number;
  lexicalScore: number;
  semanticScore: number | null;
};

export type KnowledgeResult = {
  passages: KnowledgePassage[];
  sources: AssistantSource[];
};

export type RetrieveKnowledgeOptions = {
  maxPassages?: number;
  maxPerSource?: number;
  useSemantic?: boolean;
  /** Test hook: override how the question is embedded. */
  embedQuery?: (query: string) => Promise<number[] | null>;
  /** How long to wait for recently uploaded files to finish indexing. */
  waitMs?: number;
  /** Skip link retrieval (used by focused tests). */
  includeLinks?: boolean;
};

const DEFAULT_MAX_PASSAGES = 8;
const DEFAULT_MAX_PER_SOURCE = 2;
const DEFAULT_WAIT_MS = 2500;
const MAX_FILE_PASSAGES_SCANNED = 2500;
const MAX_LINK_ITEMS = 12;
const MAX_LINK_PASSAGES_PER_ITEM = 3;
const TRANSCRIPT_PAGE_CHARS = 1000;

/** Words that frame a question but carry no topical signal. */
const QUESTION_FILLER_WORDS = new Set([
  "say", "says", "said", "tell", "mention", "mentions", "mentioned", "explain",
  "explains", "mean", "means", "according", "file", "files", "document", "documents",
  "pdf", "pdfs", "upload", "uploads", "uploaded", "saved", "save", "link", "links",
  "video", "videos", "note", "notes", "library", "nest", "please", "exactly",
  "quote", "quotes", "source", "sources", "passage", "passages", "summary",
  "summarize", "summarise", "recap", "latest", "recent", "newest", "show", "give",
  "find",
]);

const CITATION_RE = /\[(S\d+)\]/gi;

/** Topical tokens for a question, with generic question framing removed. */
export function questionTokens(question: string): string[] {
  const tokens = tokenizeQuery(question);
  const filtered = tokens.filter((token) => !QUESTION_FILLER_WORDS.has(token));
  return filtered.length > 0 ? filtered : tokens;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeForMatch(value: string): string {
  return value.normalize("NFC").toLowerCase();
}

/** Simple passage-level term score; favors whole-word matches. */
function contentLexical(content: string, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const hay = normalizeForMatch(content);
  let score = 0;
  for (const token of tokens) {
    if (!hay.includes(token)) continue;
    score += 1;
    const boundary = new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(token)}`, "u");
    if (boundary.test(hay)) score += 0.3;
  }
  return score;
}

function titleLexical(title: string, tokens: string[]): number {
  if (tokens.length === 0) return 0;
  const hay = normalizeForMatch(title);
  let score = 0;
  for (const token of tokens) {
    if (hay.includes(token)) score += 1.5;
  }
  return score;
}

type Candidate = {
  kind: "item" | "file";
  sourceId: string;
  title: string;
  page: number | null;
  content: string;
  href: string;
  lexical: number;
  embedding: number[] | null;
  order: number;
};

type FilePassageRow = {
  file_id: string;
  page: number | null;
  content: string;
  embedding: string | null;
  name: string;
};

function parseEmbedding(raw: string | null): number[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every((value) => typeof value === "number" && Number.isFinite(value))
    ) {
      return parsed as number[];
    }
  } catch {
    // A malformed legacy embedding simply means lexical-only for this passage.
  }
  return null;
}

function clipAroundTokens(text: string, tokens: string[], maxChars: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;

  const lower = normalizeForMatch(clean);
  let firstHit = -1;
  for (const token of tokens) {
    const index = lower.indexOf(token);
    if (index >= 0 && (firstHit === -1 || index < firstHit)) firstHit = index;
  }
  if (firstHit === -1) {
    return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
  }

  let start = Math.max(0, firstHit - Math.floor(maxChars * 0.3));
  const end = Math.min(clean.length, start + maxChars);
  if (end === clean.length) start = Math.max(0, end - maxChars);
  let slice = clean.slice(start, end).trim();
  if (start > 0) {
    const firstSpace = slice.indexOf(" ");
    if (firstSpace > 0 && firstSpace < 24) slice = slice.slice(firstSpace + 1);
  }
  if (end < clean.length) {
    const lastSpace = slice.lastIndexOf(" ");
    if (lastSpace > slice.length - 24) slice = slice.slice(0, lastSpace);
  }
  return `${start > 0 ? "…" : ""}${slice}${end < clean.length ? "…" : ""}`;
}

/** Windowed transcript passages that contain at least one question term. */
function transcriptPassages(item: Item, tokens: string[]): string[] {
  if (!item.transcript) return [];
  const windows = chunkText(item.transcript, {
    targetChars: TRANSCRIPT_PAGE_CHARS,
    overlapChars: 150,
  });
  return windows
    .map((content) => ({ content, score: contentLexical(content, tokens) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((entry) => entry.content);
}

/** Builds candidate passages for one accessible saved link (or group link). */
function buildLinkCandidates(item: Item, tokens: string[], startOrder: number): Candidate[] {
  const title = item.title || "Saved link";
  const href = `/app/item/${item.id}`;
  const pieces: Array<{ content: string; weight: number }> = [];
  const seen = new Set<string>();

  function addPiece(raw: string | null | undefined, weight: number) {
    const content = (raw ?? "").replace(/\s+/g, " ").trim();
    if (!content) return;
    const key = normalizeForMatch(content);
    if (seen.has(key)) return;
    seen.add(key);
    pieces.push({ content, weight });
  }

  addPiece(item.summary, 1);
  if (item.summaryEn && item.summaryEn !== item.summary) addPiece(item.summaryEn, 0.95);
  for (const point of item.keyPoints) addPiece(point, 1);
  addPiece(item.note, 0.9);
  addPiece(item.description, 0.85);
  for (const passage of transcriptPassages(item, tokens)) addPiece(passage, 0.9);

  const titleScore = titleLexical(title, tokens);
  const candidates: Candidate[] = [];
  for (const piece of pieces) {
    const lexical = contentLexical(piece.content, tokens) * piece.weight + titleScore;
    candidates.push({
      kind: "item",
      sourceId: item.id,
      title,
      page: null,
      content: piece.content,
      href,
      lexical,
      embedding: null,
      order: startOrder + candidates.length,
    });
  }

  // The item may have matched through keywords alone (e.g. a tag), leaving no
  // passage with the term itself. Fall back to its summary/description block so
  // the user still sees what matched.
  if (candidates.length > 0 && !candidates.some((candidate) => candidate.lexical > titleScore)) {
    const combined = [item.summary, item.keyPoints.join(" "), item.description, item.note]
      .map((part) => (part ?? "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
    if (combined) {
      candidates.unshift({
        kind: "item",
        sourceId: item.id,
        title,
        page: null,
        content: combined,
        href,
        lexical: 1 + titleScore,
        embedding: null,
        order: startOrder - 1,
      });
    }
  }

  return candidates
    .sort((a, b) => b.lexical - a.lexical || a.order - b.order)
    .slice(0, MAX_LINK_PASSAGES_PER_ITEM);
}

function loadFilePassageCandidates(
  userId: string,
  tokens: string[],
  includeEmbedding: boolean,
  startOrder: number,
): Candidate[] {
  const db = getDb();
  const now = nowIso();
  const rows = db
    .prepare(
      `SELECT p.file_id, p.page, p.content,
              ${includeEmbedding ? "p.embedding" : "NULL AS embedding"},
              f.name
       FROM file_passages p
       JOIN file_index_status s ON s.file_id = p.file_id
       JOIN shared_files f ON f.id = p.file_id
       WHERE p.user_id = ?
         AND f.user_id = ?
         AND s.status IN ('ready', 'partial')
         AND f.status = 'complete'
         AND (f.expires_at IS NULL OR f.expires_at > ?)
       ORDER BY f.created_at DESC, p.chunk_index ASC
       LIMIT ?`,
    )
    .all(userId, userId, now, MAX_FILE_PASSAGES_SCANNED) as FilePassageRow[];

  return rows.map((row, index) => {
    const title = row.name;
    const lexical =
      contentLexical(row.content, tokens) + titleLexical(title, tokens);
    return {
      kind: "file",
      sourceId: row.file_id,
      title,
      page: row.page,
      content: row.content,
      href: `/api/files/${row.file_id}/download`,
      lexical,
      embedding: includeEmbedding ? parseEmbedding(row.embedding) : null,
      order: startOrder + index,
    };
  });
}

type ScoredCandidate = Candidate & {
  score: number;
  semantic: number | null;
};

function scoreCandidates(
  candidates: Candidate[],
  queryEmbedding: number[] | null,
): ScoredCandidate[] {
  const maxLexical = candidates.reduce((max, candidate) => Math.max(max, candidate.lexical), 0);
  const scored: ScoredCandidate[] = [];

  for (const candidate of candidates) {
    const lexNorm = maxLexical > 0 ? candidate.lexical / maxLexical : 0;
    let score =
      candidate.lexical > 0 && maxLexical > 0 ? 0.9 + lexNorm * 0.9 : 0;
    let semantic: number | null = null;

    if (queryEmbedding && candidate.embedding && candidate.embedding.length > 0) {
      const similarity = cosineSimilarity(queryEmbedding, candidate.embedding);
      if (similarity !== null) {
        const semanticNorm = Math.max(0, Math.min(1, (similarity - 0.18) / 0.72));
        const includeBySemantic = similarity >= 0.34;
        if (candidate.lexical > 0 || includeBySemantic) {
          score += semanticNorm * 1.1;
          semantic = semanticNorm;
        }
      }
    }

    if (score > 0) {
      scored.push({ ...candidate, score, semantic });
    }
  }

  return scored.sort((a, b) => b.score - a.score || a.order - b.order);
}

/**
 * Retrieves the most relevant passages for a question across the user's files
 * and saved links, keeping at most `maxPerSource` passages per source and
 * numbering the merged result S1…Sn.
 */
export async function retrieveKnowledge(
  userId: string,
  question: string,
  options: RetrieveKnowledgeOptions = {},
): Promise<KnowledgeResult> {
  const cleanQuestion = question.replace(/\s+/g, " ").trim();
  if (!cleanQuestion) return { passages: [], sources: [] };

  const maxPassages = Math.max(1, Math.min(options.maxPassages ?? DEFAULT_MAX_PASSAGES, 12));
  const maxPerSource = Math.max(1, options.maxPerSource ?? DEFAULT_MAX_PER_SOURCE);
  const tokens = questionTokens(cleanQuestion);
  const semanticWanted = options.useSemantic !== false;

  // Give files uploaded moments ago a brief chance to finish indexing, and
  // backfill older completed files that predate the indexer.
  const waitMs = options.waitMs ?? DEFAULT_WAIT_MS;
  if (waitMs > 0) {
    try {
      await waitForUserIndexing(userId, waitMs);
    } catch (error) {
      console.warn("[knowledge] Indexing wait skipped:", (error as Error).message);
    }
  }

  let order = 0;
  const fileCandidates = loadFilePassageCandidates(userId, tokens, semanticWanted, order);
  order += fileCandidates.length;

  const linkCandidates: Candidate[] = [];
  if (options.includeLinks !== false) {
    try {
      const linkQuery = tokens.join(" ") || cleanQuestion;
      const links = await searchItems(userId, { q: linkQuery, limit: MAX_LINK_ITEMS, useSemantic: false });
      for (const item of links.items) {
        const built = buildLinkCandidates(item, tokens, order);
        linkCandidates.push(...built);
        order += built.length;
      }
    } catch (error) {
      console.warn("[knowledge] Link retrieval failed:", (error as Error).message);
    }
  }

  const candidates = [...fileCandidates, ...linkCandidates];
  if (candidates.length === 0) return { passages: [], sources: [] };

  let queryEmbedding: number[] | null = null;
  const anyEmbedding = candidates.some(
    (candidate) => candidate.embedding && candidate.embedding.length > 0,
  );
  if (semanticWanted && anyEmbedding && cleanQuestion.length >= 2) {
    try {
      if (options.embedQuery) {
        queryEmbedding = await options.embedQuery(cleanQuestion);
      } else if (isAiConfigured()) {
        queryEmbedding = await aiEmbed(cleanQuestion);
      }
    } catch (error) {
      console.warn(
        "[knowledge] Semantic retrieval unavailable, using keywords only:",
        (error as Error).message,
      );
      queryEmbedding = null;
    }
  }

  const scored = scoreCandidates(candidates, queryEmbedding);

  // Diverse merge: top passages overall, never more than maxPerSource from a
  // single file or saved link.
  const perSource = new Map<string, number>();
  const chosen: ScoredCandidate[] = [];
  for (const candidate of scored) {
    if (chosen.length >= maxPassages) break;
    const sourceKey = `${candidate.kind}:${candidate.sourceId}`;
    const count = perSource.get(sourceKey) ?? 0;
    if (count >= maxPerSource) continue;
    perSource.set(sourceKey, count + 1);
    chosen.push(candidate);
  }

  const passages: KnowledgePassage[] = chosen.map((candidate, index) => ({
    ref: `S${index + 1}`,
    kind: candidate.kind,
    sourceId: candidate.sourceId,
    title: candidate.title,
    page: candidate.page,
    content: candidate.content,
    href: candidate.href,
    score: candidate.score,
    lexicalScore: candidate.lexical,
    semanticScore: candidate.semantic,
  }));

  const sources: AssistantSource[] = passages.map((passage) => ({
    ref: passage.ref,
    kind: passage.kind,
    title: passage.title,
    snippet: clipAroundTokens(passage.content, tokens, 220),
    page: passage.kind === "file" ? passage.page : null,
    ...(passage.kind === "item"
      ? { itemId: passage.sourceId }
      : { fileId: passage.sourceId }),
    href: passage.href,
  }));

  return { passages, sources };
}

/**
 * Local, extractive answer used with no AI key (or when the AI call fails).
 * It only quotes retrieved passages — it never adds claims of its own.
 */
export function composeLocalAnswer(question: string, passages: KnowledgePassage[]): string {
  if (passages.length === 0) {
    return "I couldn't find anything about that in your saved links, videos, or files yet.";
  }

  const tokens = questionTokens(question);
  const top = passages.slice(0, 3);
  const lines = top.map((passage) => {
    const snippet = clipAroundTokens(passage.content, tokens, 260);
    const where =
      passage.kind === "file"
        ? passage.page
          ? `${passage.title}, p. ${passage.page}`
          : passage.title
        : passage.title;
    return `• “${snippet}” — ${where} [${passage.ref}]`;
  });
  const intro =
    top.length === 1
      ? "Here's the closest passage from your library:"
      : "Here are the closest passages from your library:";
  return `${intro}\n\n${lines.join("\n")}`;
}

/**
 * Server-side citation validation: normalizes refs to uppercase, strips any
 * ref that does not match a retrieved passage, and reports which valid refs
 * remain in the answer.
 */
export function sanitizeAnswerCitations(
  answer: string,
  passages: Array<{ ref: string }>,
): { reply: string; citedRefs: string[] } {
  const validOrder = passages.map((passage) => passage.ref.toUpperCase());
  const valid = new Set(validOrder);
  const seen = new Set<string>();

  const cleaned = answer
    .replace(/\r\n?/g, "\n")
    .replace(CITATION_RE, (_match, rawRef: string) => {
      const ref = rawRef.toUpperCase();
      if (!valid.has(ref)) return "";
      seen.add(ref);
      return `[${ref}]`;
    })
    .replace(/[ \t]+([.,;:!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const citedRefs = validOrder.filter((ref) => seen.has(ref));
  return { reply: cleaned, citedRefs };
}
