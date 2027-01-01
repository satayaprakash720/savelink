import {
  aiEmbed,
  aiSummarize,
  isAiConfigured,
  type AiSummary,
  type AiSummaryInput,
} from "@/lib/ai";
import type { ExtractedLink } from "@/lib/extract/types";
import { normalizeKeywords } from "@/lib/items";
import {
  isTranslationConfigured,
  translateLines,
  translateText,
  type TranslateFn,
  type TranslateTarget,
} from "@/lib/translate";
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
  // Spoken filler that adds noise to transcripts but not meaning.
  "because", "without", "right", "okay", "going", "gonna", "gotta", "guys", "lot", "lots",
  "stuff", "kind", "kinda", "sort", "actually", "basically", "literally", "maybe", "probably",
  "perhaps", "quite", "rather", "pretty", "little", "today", "tomorrow", "yesterday", "let",
  "lets", "tell", "told", "said", "says", "say", "come", "came", "go", "went", "take", "took",
  "give", "gave", "good", "bad", "sure", "yes", "yeah", "hey", "hello", "everyone", "people",
  "person", "anyone", "someone", "something", "anything", "everything", "nothing",
  // Common Hindi function words, so untranslated Hindi transcripts do not fill
  // the keyword list with words like "hai" and "aur".
  "है", "हैं", "और", "कि", "में", "को", "नहीं", "एक", "यह", "वह", "से", "का", "की", "के",
  "भी", "तो", "ना", "पर", "कर", "करने", "करना", "हो", "हूं", "हूँ", "था", "थी", "थे", "जो",
  "ये", "इस", "उस", "अपने", "हम", "आप", "मैं", "क्या", "कैसे", "लिए", "साथ", "अब", "तक",
  "कुछ", "बहुत", "ज्यादा", "सिर्फ", "रहा", "रही", "रहे", "गया", "गई", "गए", "दिया", "लिया",
  "किया", "होगा", "होगी", "होंगे", "हमने", "आपने", "उनके", "इसके", "जाता", "जाती", "जाते",
  "वो", "बात", "तरह", "फिर", "ही", "जरूर", "शायद", "मतलब", "यानी", "जैसे", "वाले", "वाला",
  "वाली", "कोई", "कभी", "कहा", "कहते", "कहता", "थोड़ा", "सकते", "सकता", "सकती", "पड़े",
  "पड़ता", "पड़ती", "रहते", "रहता", "रहती", "हुआ", "हुई", "हुए", "क्योंकि", "लेकिन", "मगर",
  "अगर", "तब", "जब", "कहां", "कहाँ", "कौन", "सब", "सभी", "हर", "खुद", "खुदको", "अपनी",
  "अपना", "मेरे", "मेरा", "मेरी", "तेरे", "तेरा", "उसके", "उसकी", "उसका", "इन", "उन", "जिन",
  "जिस", "जिसे", "जिन्हें", "इसे", "उसे", "मुझे", "तुम", "तुम्हें", "हमें", "आपको", "उन्होंने",
  "मैंने", "भई", "यार", "दोस्तों",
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

// Splits after . ! ? ။ (plus closing quotes/brackets) only when whitespace
// follows, so decimals (4.5), domains (codewithharry.com) and ellipses stay
// inside one sentence.
const SENTENCE_BREAK = /(?<=[.!?။]["'”’)\]]*)\s+/u;

function splitOverlongPiece(piece: string): string[] {
  if (piece.length <= 420) return [piece];
  const parts: string[] = [];
  let rest = piece;
  while (rest.length > 420) {
    const window = rest.slice(0, 320);
    let cut = Math.max(window.lastIndexOf("; "), window.lastIndexOf(", "));
    if (cut < 120) cut = window.lastIndexOf(" ");
    if (cut < 80) cut = 300;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

export function splitSentences(text: string): string[] {
  const cleaned = normalize(text);
  if (!cleaned) return [];
  const pieces = cleaned
    .split(SENTENCE_BREAK)
    .flatMap(splitOverlongPiece)
    .map((piece) => piece.trim())
    .filter((piece) => piece.length >= 12);
  return pieces.slice(0, 160);
}

export function extractLocalKeywords(
  title: string,
  description: string | null,
  sourceText: string | null,
  limit = 8,
  options: { latinOnly?: boolean } = {},
): string[] {
  const counts = new Map<string, number>();
  const addWords = (value: string | null | undefined, weight: number) => {
    if (!value) return;
    const tokens = value.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
    for (const raw of tokens) {
      const token = raw.replace(/^[_]+|[_]+$/g, "");
      if (!token) continue;
      const latin = /^[a-z0-9]+$/.test(token);
      if (STOP_WORDS.has(token)) continue;
      if (options.latinOnly && !latin) continue;
      if (latin && (token.length < 3 || /^\d+$/.test(token))) continue;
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
      if (options.latinOnly && !/^[A-Za-z0-9_]+$/.test(match[1])) continue;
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

  // Keep a few author hashtags first (they are high-signal), then fill the
  // rest from the most frequent title/description/transcript words so one
  // long hashtag block cannot crowd out the real topics.
  return normalizeKeywords([...hashtags.slice(0, 4), ...ranked]).slice(0, limit);
}

export type LocalSummary = {
  summary: string;
  keyPoints: string[];
  actionSteps: string[];
};

export type LocalSummaryOptions = {
  /** Title words are treated as main keywords when scoring sentences. */
  title?: string | null;
  /**
   * Pick the most keyword-rich sentences instead of the opening sentences.
   * Used for spoken transcripts, whose first lines are usually greetings.
   */
  salient?: boolean;
};

const ACTION_CUES =
  /^(?:step\s*\d+|first|second|third|then|next|finally|try|use|start|begin|make sure|remember|avoid|practice|create|build|write|set|keep|focus|don't|do not)\b/i;

function contentTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  const tokens = value.normalize("NFC").toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const out: string[] = [];
  for (const raw of tokens) {
    const token = raw.replace(/^_+|_+$/g, "");
    if (!token) continue;
    const latin = /^[a-z0-9]+$/.test(token);
    if (STOP_WORDS.has(token)) continue;
    if (latin && (token.length < 3 || /^\d+$/.test(token))) continue;
    if (!latin && token.length < 2) continue;
    if (/^\d+$/.test(token)) continue;
    out.push(token);
  }
  return out;
}

function buildSummaryText(
  picks: Array<{ sentence: string; index: number }>,
  cleaned: string,
): string {
  const ordered = [...picks].sort((a, b) => a.index - b.index);
  let summary = ordered.map((pick) => pick.sentence).join(" ");
  if (summary.length > 560) summary = `${summary.slice(0, 557).trimEnd()}…`;
  if (summary.length < 25) summary = cleaned.slice(0, 320);
  return summary;
}

/** Lead-based extract for articles: the opening sentences already state the topic. */
function leadSummarize(cleaned: string): LocalSummary {
  const sentences = splitSentences(cleaned);
  if (!sentences.length) {
    return { summary: cleaned.slice(0, 320), keyPoints: [], actionSteps: [] };
  }

  const summaryParts = sentences.slice(0, 2);
  const summary = buildSummaryText(
    summaryParts.map((sentence, index) => ({ sentence, index })),
    cleaned,
  );

  const used = new Set(summaryParts.map((sentence) => sentence.toLowerCase()));
  const remaining = sentences.filter((sentence) => !used.has(sentence.toLowerCase()));

  const actionSteps = remaining
    .filter((sentence) => ACTION_CUES.test(sentence) && sentence.length <= 260)
    .slice(0, 3);

  const actionSet = new Set(actionSteps.map((sentence) => sentence.toLowerCase()));
  const keyPoints = remaining
    .filter((sentence) => !actionSet.has(sentence.toLowerCase()) && sentence.length >= 30 && sentence.length <= 320)
    .slice(0, 4)
    .map((sentence) => sentence.replace(/^[-•*\d.)\s]+/, "").trim());

  return { summary, keyPoints, actionSteps };
}

/**
 * Keyword-aware extract for transcripts: scores every sentence by how many
 * frequent and title keywords it contains, so the summary and key points are
 * built around the video's main keywords instead of a greeting or intro.
 */
function salientSummarize(cleaned: string, title?: string | null): LocalSummary {
  const sentences = splitSentences(cleaned);
  if (!sentences.length) {
    return { summary: cleaned.slice(0, 320), keyPoints: [], actionSteps: [] };
  }

  const titleTerms = new Set(contentTokens(title));
  const sentenceTokens = sentences.map((sentence) => contentTokens(sentence));
  const frequencies = new Map<string, number>();
  for (const tokens of sentenceTokens) {
    for (const token of new Set(tokens)) {
      frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    }
  }

  const scored = sentences.map((sentence, index) => {
    const tokens = sentenceTokens[index] ?? [];
    let raw = 0;
    for (const token of new Set(tokens)) {
      raw += (frequencies.get(token) ?? 0) + (titleTerms.has(token) ? 3 : 0);
    }
    let score = tokens.length ? raw / Math.sqrt(tokens.length + 3) : 0;
    if (index === 0) score *= 1.25;
    else if (index === 1) score *= 1.1;
    if (sentence.endsWith("?")) score *= 0.55;
    if (tokens.length < 5) score *= 0.5;
    if (tokens.length > 50) score *= 0.75;
    return { sentence, index, score };
  });

  const ranked = [...scored].sort((a, b) => b.score - a.score || a.index - b.index);
  const summaryPicks = ranked.slice(0, 2);
  const summary = buildSummaryText(summaryPicks, cleaned);

  const chosen = new Set(summaryPicks.map((pick) => pick.index));
  const actionSteps: string[] = [];
  for (const entry of ranked) {
    if (actionSteps.length >= 3) break;
    if (chosen.has(entry.index)) continue;
    if (ACTION_CUES.test(entry.sentence) && entry.sentence.length <= 260) {
      actionSteps.push(entry.sentence);
      chosen.add(entry.index);
    }
  }
  actionSteps.sort((a, b) => sentences.indexOf(a) - sentences.indexOf(b));

  const keyPoints = ranked
    .filter((entry) => !chosen.has(entry.index))
    .sort((a, b) => a.index - b.index)
    .filter((entry) => entry.sentence.length >= 30 && entry.sentence.length <= 320)
    .slice(0, 4)
    .map((entry) => entry.sentence.replace(/^[-•*\d.)\s]+/, "").trim());

  return { summary, keyPoints, actionSteps };
}

/** A deterministic, no-AI fallback that extracts the most useful sentences. */
export function localSummarize(text: string, options: LocalSummaryOptions = {}): LocalSummary {
  const cleaned = normalize(text);
  if (!cleaned) return { summary: "", keyPoints: [], actionSteps: [] };
  return options.salient ? salientSummarize(cleaned, options.title) : leadSummarize(cleaned);
}

export type AnalyzeOptions = {
  summarize?: (input: AiSummaryInput) => Promise<AiSummary>;
  embed?: (input: string) => Promise<number[]>;
  useAi?: boolean;
  /** Override the translator. Pass null to turn translation off. */
  translate?: TranslateFn | null;
  /** Set false to skip automatic English and Burmese versions. */
  useTranslation?: boolean;
};

const MAX_TRANSLATED_CHARS = 45_000;

function capForTranslation(text: string): { text: string; truncated: boolean } {
  const cleaned = text.trim();
  if (cleaned.length <= MAX_TRANSLATED_CHARS) return { text: cleaned, truncated: false };
  return { text: cleaned.slice(0, MAX_TRANSLATED_CHARS), truncated: true };
}

async function safeTranslate(
  translate: TranslateFn,
  text: string,
  target: TranslateTarget,
  source: string,
): Promise<string | null> {
  try {
    const result = await translate(text, target, source);
    return result?.trim() ? result.trim() : null;
  } catch {
    return null;
  }
}

const TRANSLATION_TRUNCATED_NOTE =
  "\n\n[Automatic translation covers the first part of the text. The complete original is still available.]";

function withTruncationNote(text: string, truncated: boolean): string {
  return truncated ? `${text}${TRANSLATION_TRUNCATED_NOTE}` : text;
}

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
  const translateFn: TranslateFn | null =
    options.useTranslation === false || options.translate === null
      ? null
      : options.translate ?? (isTranslationConfigured() ? translateText : null);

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

  // Spoken transcripts (captions, pasted or transcribed audio) open with
  // greetings and small talk, so pick the keyword-rich sentences instead.
  const isSpokenTranscript = Boolean(
    sourceText &&
      (extracted.kind === "video" ||
        extracted.transcriptSource === "captions" ||
        extracted.transcriptSource === "manual" ||
        extracted.transcriptSource === "audio"),
  );

  let summary: string | null = aiSummary?.summary ?? null;
  let summaryEn: string | null = aiSummary?.summaryEn ?? null;
  let summaryMy: string | null = null;
  let keyPoints: string[] = aiSummary?.keyPoints ?? [];
  let keyPointsMy: string[] = [];
  let actionSteps: string[] = aiSummary?.actionSteps ?? [];
  let actionStepsMy: string[] = [];
  let transcriptEn: string | null = null;
  let transcriptMy: string | null = null;
  let englishTranslation = false;
  let myanmarTranslation = false;
  let language: string | null = aiSummary?.language ?? null;
  let keywords: string[] = [];

  if (aiSummary) {
    // Combine model keywords with deterministic hashtags/title terms.
    keywords = normalizeKeywords([...aiSummary.keywords, ...baseKeywords]).slice(0, 12);
  } else {
    const textForFallback = hasFullSource || sourceText
      ? [sourceText, description].filter(Boolean).join("\n")
      : description ?? "";
    const local = localSummarize(
      isSpokenTranscript ? sourceText ?? "" : textForFallback,
      isSpokenTranscript ? { title, salient: true } : undefined,
    );
    summary = local.summary || null;
    summaryEn = null;
    keyPoints = local.keyPoints;
    actionSteps = local.actionSteps;
    keywords = baseKeywords;
    if (!language) {
      language = detectLanguage(textForFallback);
    }
  }

  // Non-English content automatically gets English and Burmese versions of
  // the summary, key points, action steps, and transcript. The original text
  // stays saved as the fallback when translation is unavailable.
  const originalSummary = summary;
  const originalKeyPoints = keyPoints;
  const originalActionSteps = actionSteps;
  const sourceLanguage = language ?? base.language ?? "en";

  if (translateFn && summary && sourceLanguage !== "en") {
    let englishMaterial = "";

    if (sourceText) {
      const limited = capForTranslation(sourceText);
      const [enText, myText] = await Promise.all([
        safeTranslate(translateFn, limited.text, "en", sourceLanguage),
        sourceLanguage === "my"
          ? Promise.resolve(null)
          : safeTranslate(translateFn, limited.text, "my", sourceLanguage),
      ]);
      if (enText) {
        transcriptEn = withTruncationNote(enText, limited.truncated);
        englishMaterial = enText;
      }
      if (sourceLanguage === "my") {
        transcriptMy = sourceText;
      } else if (myText) {
        transcriptMy = withTruncationNote(myText, limited.truncated);
      }
    } else if (description) {
      const limited = capForTranslation(description);
      const enText = await safeTranslate(translateFn, limited.text, "en", sourceLanguage);
      if (enText) englishMaterial = enText;
    }

    // English version of the summary and lists.
    let englishSummary: string | null = null;
    let englishKeyPoints: string[] = [];
    let englishActionSteps: string[] = [];
    if (aiSummary) {
      englishSummary = summaryEn;
      if (!englishSummary) {
        englishSummary = await safeTranslate(translateFn, summary, "en", sourceLanguage);
      }
      try {
        const translatedPoints = originalKeyPoints.length
          ? await translateLines(originalKeyPoints, "en", "auto", translateFn)
          : [];
        const translatedSteps = originalActionSteps.length
          ? await translateLines(originalActionSteps, "en", "auto", translateFn)
          : [];
        englishKeyPoints = translatedPoints?.length ? translatedPoints : originalKeyPoints;
        englishActionSteps = translatedSteps?.length ? translatedSteps : originalActionSteps;
      } catch {
        englishKeyPoints = originalKeyPoints;
        englishActionSteps = originalActionSteps;
      }
    } else if (englishMaterial) {
      const englishLocal = localSummarize(
        englishMaterial,
        isSpokenTranscript ? { title, salient: true } : undefined,
      );
      englishSummary = englishLocal.summary || null;
      englishKeyPoints = englishLocal.keyPoints;
      englishActionSteps = englishLocal.actionSteps;
    }

    if (englishSummary) {
      summaryEn = englishSummary;
      keyPoints = englishKeyPoints;
      actionSteps = englishActionSteps;
      englishTranslation = true;

      if (englishMaterial) {
        const englishKeywords = extractLocalKeywords(title, description, englishMaterial, 8, {
          latinOnly: true,
        });
        if (aiSummary) {
          const modelKeywords = aiSummary.keywords.filter((keyword) =>
            /^[\x20-\x7E]+$/.test(keyword),
          );
          keywords = normalizeKeywords([...modelKeywords, ...englishKeywords]).slice(0, 12);
        } else if (englishKeywords.length) {
          keywords = normalizeKeywords(englishKeywords).slice(0, 8);
        }
      }

      const lines = [summaryEn, ...keyPoints, ...actionSteps].filter(Boolean);
      if (sourceLanguage === "my") {
        summaryMy = originalSummary;
        keyPointsMy = originalKeyPoints;
        actionStepsMy = originalActionSteps;
        myanmarTranslation = Boolean(summaryMy);
      } else {
        try {
          const myLines = await translateLines(lines, "my", "en", translateFn);
          if (myLines && myLines.length === lines.length) {
            summaryMy = myLines[0]?.trim() || null;
            keyPointsMy = myLines.slice(1, 1 + keyPoints.length);
            actionStepsMy = myLines.slice(1 + keyPoints.length);
            myanmarTranslation = Boolean(summaryMy);
          }
        } catch {
          // Keep the English version when the Burmese translation fails.
        }
      }
    }
  }

  if (!summary) {
    return {
      ...base,
      keywords,
      language: language ?? base.language,
      summaryMy,
      keyPointsMy,
      actionStepsMy,
      transcriptEn,
      transcriptMy,
    };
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
  if (englishTranslation || myanmarTranslation) {
    const parts: string[] = [];
    if (englishTranslation) parts.push("English");
    if (myanmarTranslation) parts.push("Burmese");
    statusMessageParts.push(`Translated automatically to ${parts.join(" and ")}.`);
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
    summaryMy,
    keyPoints,
    keyPointsMy,
    actionSteps,
    actionStepsMy,
    keywords,
    language: language ?? base.language,
    transcriptEn,
    transcriptMy,
    embedding,
    status,
    statusMessage: statusMessageParts.length ? statusMessageParts.join(" ") : null,
  };
}
