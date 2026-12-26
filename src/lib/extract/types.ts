import type { ItemKind, Platform } from "@/lib/types";

export type TranscriptSource = "captions" | "subtitle" | "page" | "manual" | "audio" | null;

export type ExtractedLink = {
  url: string;
  canonicalUrl: string;
  platform: Platform;
  kind: ItemKind;
  title: string;
  creator: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  transcript: string | null;
  transcriptSource: TranscriptSource;
  transcriptLanguage: string | null;
  languageHint: string | null;
  warnings: string[];
  /**
   * True when extraction succeeded but only returned the link's metadata
   * (title, author, cover) with no readable body text. Such links are saved
   * as a limited "partial" item instead of failed, without inventing a summary.
   */
  metadataOnly?: boolean;
};

export function makeFallbackTitle(url: string, platform: Platform, kind: ItemKind): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "Saved link";
  }
  const host = parsed.hostname.replace(/^www\./, "");

  if (platform === "youtube") return "YouTube video";
  if (platform === "tiktok") return "TikTok video";
  if (platform === "instagram") return kind === "video" ? "Instagram reel" : "Instagram post";
  if (platform === "facebook") return kind === "video" ? "Facebook video" : "Facebook post";
  if (platform === "x") return "Post on X";
  if (platform === "linkedin") return kind === "article" ? "LinkedIn article" : "LinkedIn post";
  if (platform === "reddit") return "Reddit post";
  if (platform === "spotify") return "Spotify link";

  const segments = parsed.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1];
  if (last) {
    let decoded = last;
    try {
      decoded = decodeURIComponent(last);
    } catch {
      // keep raw segment
    }
    const cleaned = decoded
      .replace(/\.(html?|php|aspx?|jsp)$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (cleaned && cleaned.length >= 3) {
      return cleaned.slice(0, 120).replace(/^\w/, (char) => char.toUpperCase());
    }
  }
  return host;
}

export function messageFromExtractionError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "We couldn't read that page automatically.";
}
