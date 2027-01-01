import { analyzeExtracted, extractLocalKeywords } from "@/lib/analysis";
import { isTranslationConfigured } from "@/lib/translate";
import { extractLink } from "@/lib/extract";
import type { ExtractedLink } from "@/lib/extract/types";
import { makeFallbackTitle } from "@/lib/extract/types";
import {
  assertCanAddToGroup,
  findDuplicateItem,
  getCachedAnalysis,
  getStoredItemForUser,
  insertItem,
  normalizeKeywords,
  replaceItemAnalysis,
  saveCachedAnalysis,
  stripEmbedding,
} from "@/lib/items";
import { AppError } from "@/lib/errors";
import {
  canonicalizeUrl,
  defaultKindForUrl,
  detectPlatform,
  normalizeUrlInput,
} from "@/lib/url";
import type { Analysis, Item } from "@/lib/types";

function minimalAnalysis(url: string, message: string): Analysis {
  const platform = detectPlatform(url);
  const kind = defaultKindForUrl(url);
  const title = makeFallbackTitle(url, platform, kind);
  return {
    platform,
    kind,
    title,
    creator: null,
    description: null,
    thumbnailUrl: null,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    transcriptEn: null,
    transcriptMy: null,
    summary: null,
    summaryEn: null,
    summaryMy: null,
    keyPoints: [],
    keyPointsMy: [],
    actionSteps: [],
    actionStepsMy: [],
    keywords: extractLocalKeywords(title, null, null),
    language: null,
    embedding: null,
    status: kind === "video" ? "needs_transcript" : "failed",
    statusMessage: message,
  };
}

async function analyzeUrl(url: string, canonicalUrl: string, useCache: boolean): Promise<Analysis> {
  if (useCache) {
    const cached = getCachedAnalysis(canonicalUrl);
    // Old non-English cache entries saved before automatic translation have no
    // English version, so re-analyze them instead of repeating the old output.
    const staleTranslation =
      cached &&
      isTranslationConfigured() &&
      Boolean(cached.language && !cached.language.startsWith("en")) &&
      !cached.summaryEn &&
      Boolean(cached.transcript);
    if (cached && (cached.status === "ready" || cached.status === "partial") && !staleTranslation) {
      return cached;
    }
  }

  const extracted = await extractLink(url);
  const analysis = await analyzeExtracted(extracted);
  if (analysis.status === "ready" || analysis.status === "partial") {
    try {
      saveCachedAnalysis(canonicalUrl, analysis);
    } catch (error) {
      console.warn("[processor] Could not update link cache:", (error as Error).message);
    }
  }
  return analysis;
}

export type SaveLinkInput = {
  userId: string;
  rawUrl: string;
  groupId?: string | null;
  note?: string | null;
  title?: string | null;
  tags?: string[] | null;
};

export type SaveLinkResult = {
  item: Item;
  alreadyExists: boolean;
};

export async function saveLink(input: SaveLinkInput): Promise<SaveLinkResult> {
  const url = normalizeUrlInput(input.rawUrl);
  const canonicalUrl = canonicalizeUrl(url);
  const groupId = input.groupId ?? null;
  assertCanAddToGroup(input.userId, groupId);

  const duplicate = findDuplicateItem(canonicalUrl, input.userId, groupId);
  if (duplicate) {
    return { item: duplicate, alreadyExists: true };
  }

  const noteText = (input.note ?? "").trim();
  const note = noteText ? noteText.slice(0, 2000) : null;

  let analysis: Analysis;
  try {
    analysis = await analyzeUrl(url, canonicalUrl, true);
  } catch (error) {
    console.error("[processor] Failed to analyze link:", error);
    analysis = minimalAnalysis(
      url,
      "We couldn't read this link automatically. You can retry analysis, add a transcript, or keep it with a note.",
    );
  }

  const customTitle = (input.title ?? "").trim().slice(0, 200);
  const customTags = normalizeKeywords(
    (input.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
  );
  if (customTitle) analysis = { ...analysis, title: customTitle };
  if (customTags.length > 0) {
    analysis = { ...analysis, keywords: normalizeKeywords([...customTags, ...analysis.keywords]) };
  }

  const stored = insertItem({
    userId: input.userId,
    groupId,
    url,
    canonicalUrl,
    note,
    analysis,
  });

  return { item: stripEmbedding(stored), alreadyExists: false };
}

export type ReprocessOptions = {
  useCache?: boolean;
};

export async function reprocessItem(
  userId: string,
  itemId: string,
  options: ReprocessOptions = {},
): Promise<Item> {
  const existing = getStoredItemForUser(itemId, userId);
  if (!existing) throw new AppError("Link not found.", 404);
  if (!existing.canEdit) {
    throw new AppError("You don't have permission to update this link.", 403);
  }

  let analysis: Analysis;
  try {
    analysis = await analyzeUrl(existing.url, existing.canonicalUrl, options.useCache !== false);
  } catch (error) {
    console.error("[processor] Reprocess failed:", error);
    throw new AppError("We couldn't analyze this link right now. Please try again in a moment.", 502);
  }

  // A temporary extraction failure (for example YouTube not returning captions
  // right now) must not wipe a saved summary and transcript. Re-analyze the
  // saved transcript instead, so Refresh can still add new translations.
  if (
    (existing.transcript && !analysis.transcript) ||
    (existing.summary && !analysis.summary)
  ) {
    if (!existing.transcript) {
      throw new AppError(
        "We couldn't reload the full text right now, so your saved summary is unchanged. Please try again later.",
        502,
      );
    }
    try {
      const storedExtracted: ExtractedLink = {
        url: existing.url,
        canonicalUrl: existing.canonicalUrl,
        platform: existing.platform,
        kind: existing.kind,
        title: existing.title,
        creator: existing.creator,
        description: existing.description,
        thumbnailUrl: existing.thumbnailUrl,
        transcript: existing.transcript,
        transcriptSource: existing.transcriptSource as ExtractedLink["transcriptSource"],
        transcriptLanguage: existing.transcriptLanguage,
        languageHint: existing.language,
        warnings: [],
      };
      analysis = await analyzeExtracted(storedExtracted);
    } catch (error) {
      console.error("[processor] Re-analysis from saved transcript failed:", error);
      throw new AppError(
        "We couldn't refresh this link right now, so your saved summary is unchanged. Please try again later.",
        502,
      );
    }
  }

  return replaceItemAnalysis(itemId, userId, analysis, {
    preserveTitle: true,
    mergeKeywords: true,
  });
}

export type TranscriptInputSource = "manual" | "audio";

export async function addTranscript(
  userId: string,
  itemId: string,
  transcriptInput: string,
  source: TranscriptInputSource = "manual",
): Promise<Item> {
  const existing = getStoredItemForUser(itemId, userId);
  if (!existing) throw new AppError("Link not found.", 404);
  if (!existing.canEdit) {
    throw new AppError("You don't have permission to update this link.", 403);
  }

  const transcript = transcriptInput.replace(/\s+/g, " ").trim();
  if (transcript.length < 20) {
    throw new AppError("That transcript is too short. Paste at least a couple of sentences.", 400);
  }
  const limitedTranscript = transcript.slice(0, 120_000);

  const extracted: ExtractedLink = {
    url: existing.url,
    canonicalUrl: existing.canonicalUrl,
    platform: existing.platform,
    kind: existing.kind,
    title: existing.title,
    creator: existing.creator,
    description: existing.description,
    thumbnailUrl: existing.thumbnailUrl,
    transcript: limitedTranscript,
    transcriptSource: source,
    transcriptLanguage: existing.language,
    languageHint: existing.language,
    warnings: [],
  };

  const analysis = await analyzeExtracted(extracted);
  if (analysis.status === "ready" || analysis.status === "partial") {
    try {
      saveCachedAnalysis(existing.canonicalUrl, analysis);
    } catch (error) {
      console.warn("[processor] Could not update link cache:", (error as Error).message);
    }
  }

  return replaceItemAnalysis(itemId, userId, analysis, {
    preserveTitle: true,
    mergeKeywords: true,
  });
}
