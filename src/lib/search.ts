import { aiEmbed, isAiConfigured } from "@/lib/ai";
import {
  listAccessibleStoredItems,
  listFriendStoredItems,
  stripEmbedding,
  type ItemFilters,
} from "@/lib/items";
import type { Item, SearchResponse, StoredItem } from "@/lib/types";

const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "of", "to", "in", "on", "for", "with", "is", "are",
  "was", "were", "be", "been", "being", "it", "this", "that", "these", "those", "i",
  "my", "me", "mine", "we", "our", "us", "you", "your", "he", "she", "they", "them",
  "his", "her", "their", "its", "from", "at", "by", "as", "about", "into", "over",
  "after", "before", "can", "could", "should", "would", "do", "does", "did", "have",
  "has", "had", "not", "no", "but", "if", "then", "than", "so", "just", "also",
  "what", "which", "who", "whom", "when", "where", "why", "how", "some", "any", "all",
  "more", "most", "other", "such", "only", "own", "same", "too", "very", "there",
  "here", "up", "down", "out", "off", "again", "once", "am", "get", "got",
]);

function normalizeText(text: string): string {
  return text.normalize("NFC").toLowerCase();
}

export function tokenizeQuery(query: string): string[] {
  const normalized = normalizeText(query);
  const raw = normalized.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const useful = raw.filter((token) => {
    if (token.length < 2 && /^[a-z0-9]+$/.test(token)) return false;
    return !STOP_WORDS.has(token);
  });
  const tokens = useful.length ? useful : raw;
  return Array.from(new Set(tokens));
}

type SearchField = { key: string; weight: number; value: string };

export type LexicalResult = {
  score: number;
  matchedTokens: number;
  totalTokens: number;
};

export function lexicalScore(item: Item, query: string): LexicalResult {
  const tokens = tokenizeQuery(query);
  if (!tokens.length) return { score: 0, matchedTokens: 0, totalTokens: 0 };

  const fields: SearchField[] = [
    { key: "title", weight: 10, value: normalizeText(item.title) },
    { key: "keywords", weight: 8, value: normalizeText(item.keywords.join(" ")) },
    { key: "note", weight: 6, value: normalizeText(item.note ?? "") },
    { key: "summary", weight: 6, value: normalizeText(item.summary ?? "") },
    { key: "summaryEn", weight: 4, value: normalizeText(item.summaryEn ?? "") },
    { key: "summaryMy", weight: 4, value: normalizeText(item.summaryMy ?? "") },
    { key: "keyPoints", weight: 4, value: normalizeText(item.keyPoints.join(" ")) },
    { key: "keyPointsMy", weight: 4, value: normalizeText((item.keyPointsMy ?? []).join(" ")) },
    { key: "creator", weight: 4, value: normalizeText(item.creator ?? "") },
    { key: "description", weight: 3, value: normalizeText(item.description ?? "") },
    { key: "actionSteps", weight: 2, value: normalizeText(item.actionSteps.join(" ")) },
    { key: "actionStepsMy", weight: 2, value: normalizeText((item.actionStepsMy ?? []).join(" ")) },
    { key: "transcript", weight: 1.5, value: normalizeText(item.transcript ?? "") },
    { key: "transcriptEn", weight: 1.5, value: normalizeText(item.transcriptEn ?? "") },
    { key: "transcriptMy", weight: 1.5, value: normalizeText(item.transcriptMy ?? "") },
    { key: "groupName", weight: 1, value: normalizeText(item.groupName ?? "") },
  ];

  let score = 0;
  let matchedTokens = 0;

  for (const token of tokens) {
    let tokenScore = 0;
    for (const field of fields) {
      if (field.value && field.value.includes(token)) {
        tokenScore += field.weight;
        // Matches that start a word are usually more meaningful.
        if (new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(token)}`, "u").test(field.value)) {
          tokenScore += field.weight * 0.2;
        }
      }
    }
    if (tokenScore > 0) {
      matchedTokens += 1;
      score += tokenScore;
    }
  }

  if (matchedTokens === 0) return { score: 0, matchedTokens, totalTokens: tokens.length };

  const normalizedQuery = normalizeText(query).trim();
  if (normalizedQuery.length >= 4 && normalizedQuery.includes(" ")) {
    for (const field of fields.slice(0, 5)) {
      if (field.value.includes(normalizedQuery)) score += field.weight;
    }
  }

  // Reward items that match the whole query / most of its words.
  score += (matchedTokens / tokens.length) * 4;

  return { score, matchedTokens, totalTokens: tokens.length };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function cosineSimilarity(a: number[], b: number[]): number | null {
  if (!a.length || a.length !== b.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return null;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export type SearchOptions = ItemFilters & {
  q?: string;
  limit?: number;
  /** When set, searches only this accepted friend's personal library. */
  friendId?: string;
  /** Test hook: override how the query is embedded. */
  embedQuery?: (query: string) => Promise<number[] | null>;
  useSemantic?: boolean;
};

export async function searchItems(userId: string, options: SearchOptions = {}): Promise<SearchResponse> {
  const q = (options.q ?? "").trim();
  const filters = {
    groupId: options.groupId,
    personal: options.personal,
    platform: options.platform,
    kind: options.kind,
    tag: options.tag,
  };
  const candidates = options.friendId
    ? listFriendStoredItems(userId, options.friendId, filters)
    : listAccessibleStoredItems(userId, filters);
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 200);

  if (!q) {
    return {
      items: candidates.slice(0, limit).map(stripEmbedding),
      query: q,
      mode: "browse",
      semanticAvailable: false,
    };
  }

  const lexical = candidates.map((item) => lexicalScore(item, q));
  const maxLexical = lexical.reduce((max, entry) => Math.max(max, entry.score), 0);

  let queryEmbedding: number[] | null = null;
  const semanticWanted = options.useSemantic !== false;
  const anyEmbeddings = candidates.some((item) => item.embedding && item.embedding.length > 0);
  if (semanticWanted && anyEmbeddings && q.length >= 2) {
    try {
      if (options.embedQuery) {
        queryEmbedding = await options.embedQuery(q);
      } else if (isAiConfigured()) {
        queryEmbedding = await aiEmbed(q);
      }
    } catch (error) {
      console.warn("[search] Semantic search unavailable, using keywords only:", (error as Error).message);
      queryEmbedding = null;
    }
  }

  const scored: Array<{ item: StoredItem; score: number }> = [];
  let semanticUsed = false;

  candidates.forEach((item, index) => {
    const lex = lexical[index];
    const lexNorm = maxLexical > 0 ? lex.score / maxLexical : 0;

    let combined = lex.score > 0 ? 0.9 + lexNorm * 0.9 : 0;
    if (queryEmbedding && item.embedding) {
      const similarity = cosineSimilarity(queryEmbedding, item.embedding);
      if (similarity !== null) {
        semanticUsed = true;
        const semanticNorm = Math.max(0, Math.min(1, (similarity - 0.18) / 0.72));
        const includeBySemantic = similarity >= 0.34;
        if (lex.score > 0 || includeBySemantic) {
          combined += semanticNorm * 1.1;
        } else {
          combined = 0;
        }
      }
    }

    if (combined > 0) scored.push({ item, score: combined });
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.item.createdAt.localeCompare(a.item.createdAt);
  });

  return {
    items: scored.slice(0, limit).map((entry) => stripEmbedding(entry.item)),
    query: q,
    mode: semanticUsed ? "semantic" : "keyword",
    semanticAvailable: semanticUsed,
  };
}
