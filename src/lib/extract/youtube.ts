import { YoutubeTranscript } from "youtube-transcript";
import { fetchJson, fetchText } from "@/lib/extract/fetch";
import { extractFromHtml } from "@/lib/extract/html";
import {
  makeFallbackTitle,
  messageFromExtractionError,
  type ExtractedLink,
} from "@/lib/extract/types";

type OEmbedResponse = {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
};

function normalize(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export async function fetchYouTubeTranscript(
  videoId: string,
  timeoutMs = 10_000,
): Promise<{ text: string; language: string | null } | null> {
  try {
    const timeout = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new Error("Transcript request timed out")), timeoutMs);
      // Do not keep the process alive because of this timer.
      if (typeof timer === "object" && "unref" in timer) timer.unref();
    });
    const segments = await Promise.race([YoutubeTranscript.fetchTranscript(videoId), timeout]);
    if (!segments.length) return null;
    const text = segments
      .map((segment) => normalize(segment.text))
      .filter(Boolean)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (text.length < 20) return null;
    return { text: text.slice(0, 120_000), language: segments[0]?.lang ?? null };
  } catch {
    return null;
  }
}

export async function extractYouTube(
  url: string,
  canonicalUrl: string,
  videoId: string,
): Promise<ExtractedLink> {
  const warnings: string[] = [];
  const fallbackTitle = makeFallbackTitle(url, "youtube", "video");

  let title = "";
  let creator: string | null = null;
  let thumbnailUrl: string | null = null;
  let description: string | null = null;
  let languageHint: string | null = null;

  const oembedPromise = fetchJson<OEmbedResponse>(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
    { timeoutMs: 8_000, maxBytes: 200_000 },
  ).catch(() => null);

  const pagePromise = fetchText(canonicalUrl, { timeoutMs: 12_000, maxBytes: 2_500_000 }).catch(
    () => null,
  );

  const [oembed, page] = await Promise.all([oembedPromise, pagePromise]);

  if (oembed?.data) {
    title = normalize(oembed.data.title);
    creator = normalize(oembed.data.author_name) || null;
    thumbnailUrl = normalize(oembed.data.thumbnail_url) || null;
  }

  if (page) {
    const parsed = extractFromHtml(page.text, page.finalUrl, fallbackTitle);
    if (!title && parsed.title && !/^youtube$/i.test(parsed.title)) title = parsed.title;
    if (!creator) creator = parsed.creator;
    if (!thumbnailUrl) thumbnailUrl = parsed.thumbnailUrl;
    description = parsed.description;
    languageHint = parsed.languageHint;
  } else if (!oembed) {
    warnings.push("YouTube's page could not be loaded, so details may be missing.");
  }

  // oEmbed descriptions are empty, and YouTube's og:description may be clipped.
  // The watch page's player response often contains the full shortDescription.
  let fullDescription = description;
  if (page) {
    const match = page.text.match(/"shortDescription":"((?:[^"\\]|\\.)*)"/);
    if (match) {
      try {
        const decoded = JSON.parse(`"${match[1]}"`) as string;
        if (decoded && decoded.trim().length > (description?.length ?? 0)) {
          fullDescription = decoded.replace(/\s+/g, " ").trim().slice(0, 3000);
        }
      } catch {
        // keep the meta description
      }
    }
  }

  const transcript = await fetchYouTubeTranscript(videoId);
  if (!transcript) {
    warnings.push("No captions track was available for this video.");
  }

  return {
    url,
    canonicalUrl,
    platform: "youtube",
    kind: "video",
    title: title || fallbackTitle,
    creator,
    description: fullDescription,
    thumbnailUrl,
    transcript: transcript?.text ?? null,
    transcriptSource: transcript ? "captions" : null,
    transcriptLanguage: transcript?.language ?? languageHint,
    languageHint,
    warnings,
  };
}

export { messageFromExtractionError };
