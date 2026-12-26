import { extractLinkedIn, extractReddit, extractSpotify } from "@/lib/extract/apps";
import { fetchText } from "@/lib/extract/fetch";
import { extractFromHtml } from "@/lib/extract/html";
import { extractMetaSocial, extractTikTok, extractX } from "@/lib/extract/social";
import {
  makeFallbackTitle,
  messageFromExtractionError,
  type ExtractedLink,
} from "@/lib/extract/types";
import { extractYouTube } from "@/lib/extract/youtube";
import {
  canonicalizeUrl,
  defaultKindForUrl,
  detectPlatform,
  extractYouTubeId,
  normalizeUrlInput,
  urlLooksLikeMedia,
} from "@/lib/url";

const BLOCKED_TITLE_PATTERN =
  /^(just a moment|attention required|access denied|403 forbidden|404 not found|page not found|checking your browser|are you a robot|robot check|captcha)/i;

async function extractGeneric(url: string, canonicalUrl: string): Promise<ExtractedLink> {
  const platform = detectPlatform(url);
  const initialKind = defaultKindForUrl(url);
  const fallbackTitle = makeFallbackTitle(url, platform, initialKind);
  const warnings: string[] = [];

  if (urlLooksLikeMedia(url)) {
    warnings.push("Direct media links need the audio file uploaded before they can be transcribed.");
    return {
      url,
      canonicalUrl,
      platform: "website",
      kind: "video",
      title: fallbackTitle,
      creator: null,
      description: null,
      thumbnailUrl: null,
      transcript: null,
      transcriptSource: null,
      transcriptLanguage: null,
      languageHint: null,
      warnings,
    };
  }

  try {
    const page = await fetchText(url, { timeoutMs: 12_000, maxBytes: 2_500_000 });
    const parsed = extractFromHtml(page.text, page.finalUrl, fallbackTitle);
    let title = parsed.title;
    if (BLOCKED_TITLE_PATTERN.test(title.trim())) {
      warnings.push("The website showed a security or error page instead of its content.");
      title = fallbackTitle;
    }

    const kind = parsed.kind;
    const sourceText =
      kind !== "video" && parsed.contentText && parsed.contentText.length >= 180
        ? parsed.contentText
        : null;

    return {
      url,
      canonicalUrl,
      platform: "website",
      kind,
      title,
      creator: parsed.creator,
      description: parsed.description,
      thumbnailUrl: parsed.thumbnailUrl,
      transcript: sourceText,
      transcriptSource: sourceText ? "page" : null,
      transcriptLanguage: parsed.languageHint,
      languageHint: parsed.languageHint,
      warnings,
    };
  } catch (error) {
    warnings.push(messageFromExtractionError(error));
    const blockedByPolicy = /private or local/i.test(warnings[0] ?? "");
    return {
      url,
      canonicalUrl,
      platform,
      kind: blockedByPolicy ? "page" : initialKind,
      title: fallbackTitle,
      creator: null,
      description: null,
      thumbnailUrl: null,
      transcript: null,
      transcriptSource: null,
      transcriptLanguage: null,
      languageHint: null,
      warnings,
    };
  }
}

/**
 * Extracts everything SaveLink can learn about a link without AI. This never
 * throws for network/extraction failures; it returns a fallback object with a
 * warning so the link can still be saved.
 */
export async function extractLink(rawUrl: string): Promise<ExtractedLink> {
  const url = normalizeUrlInput(rawUrl);
  const canonicalUrl = canonicalizeUrl(url);
  const platform = detectPlatform(url);
  const kind = defaultKindForUrl(url);

  if (urlLooksLikeMedia(url)) {
    return extractGeneric(url, canonicalUrl);
  }

  if (platform === "youtube") {
    const videoId = extractYouTubeId(url);
    if (videoId) return extractYouTube(url, canonicalUrl, videoId);
    return extractGeneric(url, canonicalUrl);
  }
  if (platform === "tiktok") {
    return extractTikTok(url, canonicalUrl);
  }
  if (platform === "x") {
    return extractX(url, canonicalUrl);
  }
  if (platform === "instagram" || platform === "facebook") {
    return extractMetaSocial(url, canonicalUrl, platform, kind);
  }
  if (platform === "linkedin") {
    return extractLinkedIn(url, canonicalUrl);
  }
  if (platform === "reddit") {
    return extractReddit(url, canonicalUrl);
  }
  if (platform === "spotify") {
    return extractSpotify(url, canonicalUrl);
  }
  return extractGeneric(url, canonicalUrl);
}

export type { ExtractedLink };
