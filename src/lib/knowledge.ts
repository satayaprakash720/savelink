import { searchItems, tokenizeQuery } from "@/lib/search";
import type { AssistantSource, Item } from "@/lib/types";

/**
 * Retrieval + local extractive answering for "Ask Your Nest".
 *
 * Sources are limited to what the asking user can already access: their own
 * saved links plus links in groups they belong to. The existing accessible-item
 * rules in `searchItems` are the single source of truth for visibility.
 */

export type KnowledgePassage = {
  /** Citation ref used in answers, e.g. "S1". */
  ref: string;
  kind: "item";
  sourceId: string;
  title: string;
  content: string;
  href: string;
  score: number;
  lexicalScore: number;
};

export type KnowledgeResult = {
  passages: KnowledgePassage[];
  sources: AssistantSource[];
};

export type RetrieveKnowledgeOptions = {
  maxPassages?: number;
  maxPerSource?: number;
  /** Skip link retrieval (used by focused tests). */
  includeLinks?: boolean;
};

const DEFAULT_MAX_PASSAGES = 8;
const DEFAULT_MAX_PER_SOURCE = 2;
const MAX_LINK_ITEMS = 12;
const MAX_LINK_PASSAGES_PER_ITEM = 3;
const TRANSCRIPT_PAGE_CHARS = 1000;
const TRANSCRIPT_OVERLAP_CHARS = 150;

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
  kind: "item";
  sourceId: string;
  title: string;
  content: string;
  href: string;
  lexical: number;
  order: number;
};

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
 * Splits text into overlapping windows of roughly `targetChars` characters,
 * preferring paragraph, line, sentence and word boundaries in that order.
 */
function chunkText(
  raw: string,
  options: { targetChars?: number; overlapChars?: number } = {},
): string[] {
  const target = Math.max(120, Math.floor(options.targetChars ?? TRANSCRIPT_PAGE_CHARS));
  const overlap = Math.max(
    0,
    Math.min(
      Math.floor(options.overlapChars ?? TRANSCRIPT_OVERLAP_CHARS),
      Math.floor(target / 3),
    ),
  );
  const cleaned = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!cleaned) return [];

  const chunks: string[] = [];
  let start = 0;
  while (start < cleaned.length) {
    const end =
      start + target >= cleaned.length
        ? cleaned.length
        : findChunkBreak(cleaned, start, start + target);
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

/** Windowed transcript passages that contain at least one question term. */
function transcriptPassages(item: Item, tokens: string[]): string[] {
  if (!item.transcript) return [];
  const windows = chunkText(item.transcript, {
    targetChars: TRANSCRIPT_PAGE_CHARS,
    overlapChars: TRANSCRIPT_OVERLAP_CHARS,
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
  if (item.summaryMy && item.summaryMy !== item.summary && item.summaryMy !== item.summaryEn) {
    addPiece(item.summaryMy, 0.95);
  }
  for (const point of item.keyPoints) addPiece(point, 1);
  for (const point of item.keyPointsMy ?? []) addPiece(point, 0.95);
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
      content: piece.content,
      href,
      lexical,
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
        content: combined,
        href,
        lexical: 1 + titleScore,
        order: startOrder - 1,
      });
    }
  }

  return candidates
    .sort((a, b) => b.lexical - a.lexical || a.order - b.order)
    .slice(0, MAX_LINK_PASSAGES_PER_ITEM);
}

/**
 * Retrieves the most relevant passages for a question across the user's saved
 * links, keeping at most `maxPerSource` passages per link and numbering the
 * merged result S1…Sn.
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

  const candidates: Candidate[] = [];
  if (options.includeLinks !== false) {
    try {
      const linkQuery = tokens.join(" ") || cleanQuestion;
      const links = await searchItems(userId, {
        q: linkQuery,
        limit: MAX_LINK_ITEMS,
        useSemantic: false,
      });
      let order = 0;
      for (const item of links.items) {
        const built = buildLinkCandidates(item, tokens, order);
        candidates.push(...built);
        order += built.length;
      }
    } catch (error) {
      console.warn("[knowledge] Link retrieval failed:", (error as Error).message);
    }
  }

  if (candidates.length === 0) return { passages: [], sources: [] };

  const maxLexical = candidates.reduce((max, candidate) => Math.max(max, candidate.lexical), 0);
  const scored = candidates
    .filter((candidate) => candidate.lexical > 0)
    .map((candidate) => ({
      ...candidate,
      score: maxLexical > 0 ? 0.9 + (candidate.lexical / maxLexical) * 0.9 : 0,
    }))
    .sort((a, b) => b.score - a.score || a.order - b.order);

  // Diverse merge: top passages overall, never more than maxPerSource from a
  // single saved link.
  const perSource = new Map<string, number>();
  const chosen: typeof scored = [];
  for (const candidate of scored) {
    if (chosen.length >= maxPassages) break;
    const count = perSource.get(candidate.sourceId) ?? 0;
    if (count >= maxPerSource) continue;
    perSource.set(candidate.sourceId, count + 1);
    chosen.push(candidate);
  }

  const passages: KnowledgePassage[] = chosen.map((candidate, index) => ({
    ref: `S${index + 1}`,
    kind: "item",
    sourceId: candidate.sourceId,
    title: candidate.title,
    content: candidate.content,
    href: candidate.href,
    score: candidate.score,
    lexicalScore: candidate.lexical,
  }));

  const sources: AssistantSource[] = passages.map((passage) => ({
    ref: passage.ref,
    kind: "item",
    title: passage.title,
    snippet: clipAroundTokens(passage.content, tokens, 220),
    itemId: passage.sourceId,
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
    return "I couldn't find anything about that in your saved links yet.";
  }

  const tokens = questionTokens(question);
  const top = passages.slice(0, 3);
  const lines = top.map((passage) => {
    const snippet = clipAroundTokens(passage.content, tokens, 260);
    return `• “${snippet}” — ${passage.title} [${passage.ref}]`;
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
