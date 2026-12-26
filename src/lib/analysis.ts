import {
  aiEmbed,
  aiSummarize,
  isAiConfigured,
  type AiSummary,
  type AiSummaryInput,
} from "@/lib/ai";
import type { ExtractedLink } from "@/lib/extract/types";
import { normalizeKeywords } from "@/lib/items";
import type { Analysis } from "@/lib/types";

const MIN_MATERIAL_CHARS = 40;
const FULL_SOURCE_MIN_CHARS = 80;

const STOP_WORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "your", "with", "this", "that", "from",
  "have", "has", "had", "was", "were", "will", "would", "could", "should", "can", "may",
  "might", "must", "about", "into", "over", "under", "after", "before", "between", "through",
  "their", "there", "they", "them", "then", "than", "when", "where", "which", "while", "what",
  "who", "how", "why", "all", "any", "each", "more", "most", "some", "such", "only", "also",
  "very", "just", "like", "get", "got", "one", "two", "out", "off", "our", "his", "her",
  "its", "these", "those", "being", "been", "does", "did", "doing", "use", "using", "used",
  "make", "made", "new", "now", "here", "well", "way", "thing", "things", "really", "much",
  "many", "every", "even", "still", "want", "need", "know", "see", "watch", "video", "link",
  "http", "https", "www", "com", "html", "amp", "nbsp",
]);

const MYANMAR_PATTERN = /[\u1000-\u109F\uAA60-\uAA7F\uA9E0-\uA9FF]/;

export function detectLanguage(text: string): string {
  if (MYANMAR_PATTERN.test(text)) return "my";
  if (/[\u3040-\u30FF]/.test(text)) return "ja";
  if (/[\uAC00-\uD7AF]/.test(text)) return "ko";
  if (/[\u4E00-\u9FFF]/.test(text)) return "zh";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  if (/[\u0E00-\u0E7F]/.test(text)) return "th";
  if (/[\u0600-\u06FF]/.test(text)) return "ar";
  return "en";
}

function normalize(value: string | null | undefined): string {
  return (value ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

export function splitSentences(text: string): string[] {
  const cleaned = normalize(text);
  if (!cleaned) return [];
  const pieces = cleaned.match(/[^.!?။]+[.!?။]+["'”’)\]]*|[^.!?။]+$/gu) ?? [cleaned];
  return pieces
    .map((piece) => piece.trim())
    .filter((piece) => piece.length >= 12)
    .slice(0, 120);
}

export function extractLocalKeywords(
  title: string,
  description: string | null,
  sourceText: string | null,
  limit = 8,
): string[] {
  const counts = new Map<string, number>();
  const addWords = (value: string | null | undefined, weight: number) => {
    if (!value) return;
    const tokens = value.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    for (const raw of tokens) {
      const token = raw.replace(/^[_]+|[_]+$/g, "");
      if (!token) continue;
      const latin = /^[a-z0-9]+$/.test(token);
      if (latin && (token.length < 3 || STOP_WORDS.has(token) || /^\d+$/.test(token))) continue;
      if (!latin && token.length < 2) continue;
      if (/^\d+$/.test(token)) continue;
      const increment = weight * (token.length >= 5 ? 1.15 : 1);
      counts.set(token, (counts.get(token) ?? 0) + increment);
    }
  };

  addWords(title, 3.2);
  addWords(description, 1.8);
  addWords(sourceText?.slice(0, 12_000), 1);

  const hashtags: string[] = [];
  for (const text of [title, description, sourceText?.slice(0, 12_000)]) {
    if (!text) continue;
    for (const match of text.matchAll(/#([\p{L}\p{N}_]{2,40})/gu)) {
      if (!hashtags.some((tag) => tag.toLowerCase() === match[1].toLowerCase())) {
        hashtags.push(match[1]);
      }
      if (hashtags.length >= limit) break;
    }
  }

  const ranked = Array.from(counts.entries())
    .filter(([token]) => !hashtags.some((tag) => tag.toLowerCase() === token))
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      if (b[0].length !== a[0].length) return b[0].length - a[0].length;
      return a[0].localeCompare(b[0]);
    })
    .map(([token]) => token);

  return normalizeKeywords([...hashtags, ...ranked]).slice(0, limit);
}

export type LocalSummary = {
  summary: string;
  keyPoints: string[];
  actionSteps: string[];
};

/** A deterministic, no-AI fallback that extracts the most useful sentences. */
export function localSummarize(text: string): LocalSummary {
  const cleaned = normalize(text);
  if (!cleaned) return { summary: "", keyPoints: [], actionSteps: [] };
  const sentences = splitSentences(cleaned);
  if (!sentences.length) {
    return { summary: cleaned.slice(0, 320), keyPoints: [], actionSteps: [] };
  }

  const summaryParts = sentences.slice(0, 2);
  let summary = summaryParts.join(" ");
  if (summary.length > 560) summary = `${summary.slice(0, 557).trimEnd()}…`;
  if (summary.length < 25) summary = cleaned.slice(0, 320);

  const used = new Set(summaryParts.map((sentence) => sentence.toLowerCase()));
  const remaining = sentences.filter((sentence) => !used.has(sentence.toLowerCase()));

  const actionCues =
    /^(?:step\s*\d+|first|second|third|then|next|finally|try|use|start|begin|make sure|remember|avoid|practice|create|build|write|set|keep|focus|don't|do not)\b/i;
  const actionSteps = remaining
    .filter((sentence) => actionCues.test(sentence) && sentence.length <= 260)
    .slice(0, 3);

  const actionSet = new Set(actionSteps.map((sentence) => sentence.toLowerCase()));
  const keyPoints = remaining
    .filter((sentence) => !actionSet.has(sentence.toLowerCase()) && sentence.length >= 30 && sentence.length <= 320)
    .slice(0, 4)
    .map((sentence) => sentence.replace(/^[-•*\d.)\s]+/, "").trim());

  return { summary, keyPoints, actionSteps, };
}

export type AnalyzeOptions = {
  summarize?: (input: AiSummaryInput) => Promise<AiSummary>;
  embed?: (input: string) => Promise<number[]>;
  useAi?: boolean;
};

function needsMoreTextMessage(extracted: ExtractedLink): string {
  if (extracted.kind === "video") {
    return "No captions or transcript were found. Paste a transcript or upload the audio, and SaveLink will summarize it.";
  }
  if (extracted.metadataOnly) {
    return (
      extracted.warnings[0] ||
      "Only the title and cover were available. Open the link or add a note."
    );
  }
  return (
    extracted.warnings[0] ||
    "Not enough text could be read from this page to make a summary. Add a note or paste the page text."
  );
}

/**
 * Turns extracted content into the stored analysis: AI summary when available,
 * otherwise a local extractive summary; keywords; keywords-based search
 * embedding when AI is configured.
 */
export async function analyzeExtracted(
  extracted: ExtractedLink,
  options: AnalyzeOptions = {},
): Promise<Analysis> {
  const sourceText = normalize(extracted.transcript) || null;
  const description = normalize(extracted.description) || null;
  const title = normalize(extracted.title) || "Saved link";
  const useAi = options.useAi ?? isAiConfigured();
  const summarize = options.summarize ?? aiSummarize;
  const embed = options.embed ?? aiEmbed;

  const materialChars = (sourceText?.length ?? 0) + (description?.length ?? 0);
  const hasFullSource = Boolean(sourceText && sourceText.length >= FULL_SOURCE_MIN_CHARS);
  const baseKeywords = extractLocalKeywords(title, description, sourceText);

  const base: Analysis = {
    platform: extracted.platform,
    kind: extracted.kind,
    title,
    creator: extracted.creator,
    description,
    thumbnailUrl: extracted.thumbnailUrl,
    transcript: sourceText,
    transcriptSource: sourceText ? extracted.transcriptSource ?? "page" : null,
    transcriptLanguage: extracted.transcriptLanguage,
    summary: null,
    summaryEn: null,
    keyPoints: [],
    actionSteps: [],
    keywords: baseKeywords,
    language: detectLanguage([title, description, sourceText].filter(Boolean).join(" ")),
    embedding: null,
    // Metadata-only links (for example a Spotify cover or a Reddit title with
    // no post body) were read successfully, so they get the limited-info
    // "partial" state instead of being marked as unreadable.
    status:
      extracted.kind === "video"
        ? "needs_transcript"
        : extracted.metadataOnly
          ? "partial"
          : "failed",
    statusMessage: needsMoreTextMessage(extracted),
  };

  if (materialChars < MIN_MATERIAL_CHARS) {
    return base;
  }

  let aiSummary: AiSummary | null = null;
  let aiAttempted = false;
  let aiFailed = false;

  if (useAi) {
    aiAttempted = true;
    try {
      aiSummary = await summarize({
        title,
        creator: extracted.creator,
        platform: extracted.platform,
        kind: extracted.kind,
        description,
        sourceText,
        sourceLabel: extracted.kind === "video" ? "Caption transcript" : "Page text",
        sourceIsFull: hasFullSource,
      });
    } catch (error) {
      aiFailed = true;
      console.warn("[analysis] AI summary failed, using local extract:", (error as Error).message);
    }
  }

  let summary: string | null = aiSummary?.summary ?? null;
  let summaryEn: string | null = aiSummary?.summaryEn ?? null;
  let keyPoints: string[] = aiSummary?.keyPoints ?? [];
  let actionSteps: string[] = aiSummary?.actionSteps ?? [];
  let language: string | null = aiSummary?.language ?? null;
  let keywords: string[] = [];

  if (aiSummary) {
    // Combine model keywords with deterministic hashtags/title terms.
    keywords = normalizeKeywords([...aiSummary.keywords, ...baseKeywords]).slice(0, 12);
  } else {
    const textForFallback = hasFullSource || sourceText
      ? [sourceText, description].filter(Boolean).join("\n")
      : description ?? "";
    const local = localSummarize(textForFallback);
    summary = local.summary || null;
    summaryEn = null;
    keyPoints = local.keyPoints;
    actionSteps = local.actionSteps;
    keywords = baseKeywords;
    if (!language) {
      language = detectLanguage(textForFallback);
    }
  }

  if (!summary) {
    return { ...base, keywords, language: language ?? base.language };
  }

  const statusMessageParts: string[] = [];
  let status: Analysis["status"] = "ready";

  if (!hasFullSource) {
    status = "partial";
    statusMessageParts.push(
      extracted.kind === "video"
        ? "No captions were found, so this summary is based only on the title and description. Paste a transcript or upload the audio for a complete summary."
        : "Only a short description was available for this page, so this summary may be incomplete.",
    );
  }
  if (aiAttempted && aiFailed) {
    statusMessageParts.push("The AI summarizer was unavailable, so this is a simple extract from the text.");
  }

  let embedding: number[] | null = null;
  if (useAi) {
    const embeddingText = [title, summary, summaryEn, keyPoints.join(" "), keywords.join(" ")]
      .filter(Boolean)
      .join("\n");
    try {
      const vector = await embed(embeddingText);
      embedding = Array.isArray(vector) && vector.length ? vector : null;
    } catch (error) {
      console.warn("[analysis] Embedding failed, keyword search will still work:", (error as Error).message);
    }
  }

  return {
    ...base,
    summary,
    summaryEn,
    keyPoints,
    actionSteps,
    keywords,
    language: language ?? base.language,
    embedding,
    status,
    statusMessage: statusMessageParts.length ? statusMessageParts.join(" ") : null,
  };
}
