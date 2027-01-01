import { aiRecap, isAiConfigured, type AiRecapInput, type AiRecapResult } from "@/lib/ai";
import {
  isTranslationConfigured,
  translateText,
  translateLines,
  type TranslateFn,
} from "@/lib/translate";
import type { RecapLength, RecapResult } from "@/lib/types";

const RECAP_STOP_WORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "your", "with", "this", "that", "from",
  "have", "has", "had", "was", "were", "will", "would", "could", "should", "can", "may",
  "might", "must", "about", "into", "over", "under", "after", "before", "between", "through",
  "their", "there", "they", "them", "then", "than", "when", "where", "which", "while", "what",
  "who", "how", "why", "all", "any", "each", "more", "most", "some", "such", "only", "also",
  "very", "just", "like", "get", "got", "one", "two", "out", "off", "our", "his", "her",
  "its", "these", "those", "being", "been", "does", "did", "doing", "use", "using", "used",
  "make", "made", "new", "now", "here", "well", "way", "thing", "things", "really", "much",
  "many", "every", "even", "still", "want", "need", "know", "see", "going", "gonna", "gotta",
  "yeah", "okay", "ok", "right", "actually", "think", "lot", "little", "today", "video",
  "first", "next", "then", "finally", "basically", "simply", "let", "lets", "say", "said",
  "tell", "talking", "talk", "look", "looks", "kind", "sort", "bit", "pretty", "quite",
  "back", "come", "comes", "take", "takes", "give", "gives", "put", "puts",
]);

function cleanText(value: string): string {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function wordCount(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/u).filter(Boolean).length;
}

function clipAtWord(value: string, max: number): string {
  if (value.length <= max) return value;
  const sliced = value.slice(0, Math.max(0, max - 1));
  const lastSpace = sliced.lastIndexOf(" ");
  const base = lastSpace > max * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.trimEnd()}…`;
}

function stripBullet(value: string): string {
  return value.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, "").trim();
}

/**
 * Splits a transcript into sentence-like units. Spoken transcripts often have
 * no punctuation, so long runs are chunked into roughly 24-word windows.
 */
export function splitForRecap(text: string): string[] {
  const cleaned = cleanText(text);
  if (!cleaned) return [];
  let pieces =
    cleaned
      .match(/[^.!?။]+[.!?။]+["'”’)\]]*|[^.!?။]+$/gu)
      ?.map((piece) => piece.trim())
      .filter((piece) => piece.length >= 18) ?? [];

  if (pieces.length <= 1) {
    const words = cleaned.split(/\s+/u).filter(Boolean);
    if (words.length > 36) {
      pieces = [];
      for (let index = 0; index < words.length; index += 24) {
        pieces.push(words.slice(index, index + 24).join(" "));
      }
    } else if (!pieces.length) {
      pieces = [cleaned];
    }
  }
  return pieces.slice(0, 500);
}

function tokenize(value: string): string[] {
  const matches = value.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const tokens: string[] = [];
  for (const raw of matches) {
    const token = raw.replace(/^_+|_+$/g, "");
    if (!token) continue;
    const latin = /^[a-z0-9]+$/.test(token);
    if (latin) {
      if (token.length < 3 || RECAP_STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
    } else if (token.length < 2 || /^[\p{N}]+$/u.test(token)) {
      continue;
    }
    tokens.push(token);
  }
  return tokens;
}

export type LocalRecapInput = {
  title: string;
  description?: string | null;
  transcript: string;
  length: RecapLength;
};

/** Deterministic extractive recap: a short TL;DR plus spread-out key points. */
export function localRecap(input: LocalRecapInput): { tldr: string; points: string[] } {
  const sentences = splitForRecap(input.transcript);
  if (!sentences.length) {
    const fallback = cleanText(input.description ?? "") || cleanText(input.title);
    return { tldr: clipAtWord(fallback, 280), points: [] };
  }

  const frequencies = new Map<string, number>();
  const addWeight = (text: string, weight: number) => {
    for (const token of tokenize(text)) {
      frequencies.set(token, (frequencies.get(token) ?? 0) + weight);
    }
  };
  const sentenceTokens = sentences.map((sentence) => tokenize(sentence));
  for (const tokens of sentenceTokens) {
    for (const token of tokens) {
      frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    }
  }
  addWeight(input.title, 3);
  if (input.description) addWeight(input.description, 1.5);

  const scores = sentences.map((sentence, index) => {
    const tokens = sentenceTokens[index];
    if (!tokens.length) return 0.1;
    const unique = Array.from(new Set(tokens));
    let content = 0;
    for (const token of unique) content += (frequencies.get(token) ?? 0) ** 0.85;
    content /= Math.sqrt(tokens.length + 2);
    const words = tokens.length;
    const lengthFactor = words >= 6 && words <= 38 ? 1 : words < 6 ? 0.35 : 0.75;
    const positionBonus = index === 0 ? 1.3 : index === sentences.length - 1 ? 0.5 : 0;
    return content * lengthFactor + positionBonus;
  });

  // TL;DR: lead sentence(s) — intros usually state the premise of a video.
  const tldrIndexes: number[] = [0];
  let tldr = sentences[0];
  if (sentences[1] && tldr.length < 130) {
    const combined = `${tldr} ${sentences[1]}`;
    if (combined.length <= 300) {
      tldr = combined;
      tldrIndexes.push(1);
    }
  }
  tldr = clipAtWord(stripBullet(tldr), 300);

  const target = input.length === "short" ? 3 : 5;
  const tldrSet = new Set(tldrIndexes);
  const candidates = sentences
    .map((_, index) => index)
    .filter((index) => !tldrSet.has(index));

  const chosen = new Set<number>();
  if (candidates.length <= target) {
    for (const index of candidates) chosen.add(index);
  } else {
    // Pick the best sentence from each chronological slice for even coverage.
    for (let bucket = 0; bucket < target; bucket += 1) {
      const start = Math.floor((bucket * candidates.length) / target);
      const end = Math.max(start + 1, Math.floor(((bucket + 1) * candidates.length) / target));
      let bestIndex = -1;
      let bestScore = -Infinity;
      for (const index of candidates.slice(start, end)) {
        if (scores[index] > bestScore) {
          bestScore = scores[index];
          bestIndex = index;
        }
      }
      if (bestIndex >= 0) chosen.add(bestIndex);
    }
    if (chosen.size < target) {
      const remaining = candidates
        .filter((index) => !chosen.has(index))
        .sort((a, b) => scores[b] - scores[a]);
      for (const index of remaining.slice(0, target - chosen.size)) chosen.add(index);
    }
  }

  const seen = new Set<string>();
  const points: string[] = [];
  for (const index of Array.from(chosen).sort((a, b) => a - b)) {
    const point = clipAtWord(stripBullet(sentences[index]), 240);
    const key = point.toLowerCase().slice(0, 70);
    if (!point || seen.has(key)) continue;
    seen.add(key);
    points.push(point);
    if (points.length >= target) break;
  }

  return { tldr, points };
}

/** Keeps a long transcript readable for AI by sampling start, middle and end. */
export function sampleTranscript(text: string, maxChars = 18_000): string {
  const cleaned = cleanText(text);
  if (cleaned.length <= maxChars) return cleaned;
  const marker = "\n[…]\n";
  const budget = maxChars - marker.length * 2;
  const headLen = Math.floor(budget * 0.45);
  const midLen = Math.floor(budget * 0.25);
  const tailLen = Math.max(0, budget - headLen - midLen);
  const midStart = Math.max(headLen, Math.floor((cleaned.length - midLen) / 2));
  const tailStart = Math.max(midStart + midLen, cleaned.length - tailLen);
  return `${cleaned.slice(0, headLen)}${marker}${cleaned.slice(midStart, midStart + midLen)}${marker}${cleaned.slice(tailStart)}`;
}

export type RecapInput = {
  title: string;
  creator: string | null;
  kind: string;
  description: string | null;
  transcript: string;
  /** Stored English translation of the transcript, when available. */
  transcriptEn?: string | null;
  language: string | null;
  length: RecapLength;
};

export type RecapOptions = {
  useAi?: boolean;
  ai?: (input: AiRecapInput) => Promise<AiRecapResult>;
  /** Override the translator. Pass null to turn transcript/caption translation off. */
  translate?: TranslateFn | null;
  useTranslation?: boolean;
};

/**
 * Generates a short or detailed recap from the transcript. Uses AI when
 * configured and falls back to the local extractor on any failure. Non-English
 * videos get an English recap plus a Burmese version when available.
 */
export async function generateRecap(
  input: RecapInput,
  options: RecapOptions = {},
): Promise<RecapResult> {
  const transcript = cleanText(input.transcript);
  const words = wordCount(transcript);
  const minutes = Math.max(1, Math.ceil(words / 160));
  const target = input.length === "short" ? 3 : 5;
  const useAi = options.useAi ?? isAiConfigured();
  const runAi = options.ai ?? aiRecap;
  const translateFn: TranslateFn | null =
    options.useTranslation === false || options.translate === null
      ? null
      : options.translate ?? (isTranslationConfigured() ? translateText : null);
  const nonEnglish = Boolean(input.language && !input.language.startsWith("en"));

  let englishTranscript: string | null = null;
  if (nonEnglish) {
    englishTranscript = cleanText(input.transcriptEn ?? "") || null;
    if (!englishTranscript && translateFn) {
      try {
        englishTranscript = await translateFn(transcript.slice(0, 45_000), "en", input.language ?? "auto");
        if (englishTranscript) englishTranscript = cleanText(englishTranscript) || null;
      } catch {
        englishTranscript = null;
      }
    }
  }

  async function burmeseVersion(
    tldr: string,
    points: string[],
  ): Promise<{ tldr: string; points: string[] } | null> {
    if (!nonEnglish) return null;
    if (input.language === "my") {
      const original = localRecap({
        title: input.title,
        description: input.description,
        transcript,
        length: input.length,
      });
      if (original.tldr) return original;
    }
    if (!translateFn) return null;
    const lines = [tldr, ...points].filter(Boolean);
    if (!lines.length) return null;
    try {
      const translated = await translateLines(lines, "my", "en", translateFn);
      if (translated && translated.length === lines.length && translated[0]) {
        return { tldr: translated[0], points: translated.slice(1) };
      }
    } catch {
      // Burmese is optional; keep the English recap.
    }
    return null;
  }

  if (useAi) {
    try {
      const result = await runAi({
        title: input.title,
        creator: input.creator,
        kind: input.kind,
        description: input.description,
        transcript: englishTranscript || transcript,
        length: input.length,
      });
      const tldr = cleanText(result.tldr);
      const points = (result.points ?? [])
        .map((point) => clipAtWord(cleanText(stripBullet(point)), 320))
        .filter(Boolean)
        .slice(0, target);
      if (tldr) {
        const recap: RecapResult = {
          length: input.length,
          source: "ai",
          tldr: clipAtWord(tldr, 600),
          points,
          words,
          minutes,
        };
        const burmese = await burmeseVersion(recap.tldr, recap.points);
        if (burmese) {
          recap.tldrMy = clipAtWord(burmese.tldr, 600);
          recap.pointsMy = burmese.points.map((point) => clipAtWord(point, 320));
        }
        return recap;
      }
    } catch (error) {
      console.warn("[recap] AI recap failed, using local recap:", (error as Error).message);
    }
  }

  const local = localRecap({
    title: input.title,
    description: input.description,
    transcript: englishTranscript || transcript,
    length: input.length,
  });
  const recap: RecapResult = {
    length: input.length,
    source: "local",
    tldr: local.tldr,
    points: local.points,
    words,
    minutes,
  };
  if (englishTranscript || input.language === "my") {
    const burmese = await burmeseVersion(recap.tldr, recap.points);
    if (burmese) {
      recap.tldrMy = clipAtWord(burmese.tldr, 600);
      recap.pointsMy = burmese.points.map((point) => clipAtWord(point, 320));
    }
  }
  return recap;
}
