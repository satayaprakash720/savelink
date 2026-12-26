import * as cheerio from "cheerio";
import { fetchJson, fetchText, BROWSER_USER_AGENT, CRAWLER_USER_AGENT } from "@/lib/extract/fetch";
import { extractFromHtml, type HtmlExtraction } from "@/lib/extract/html";
import {
  messageFromExtractionError,
  type ExtractedLink,
} from "@/lib/extract/types";
import { parseVtt } from "@/lib/extract/vtt";
import type { ItemKind, Platform } from "@/lib/types";

function normalize(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

type CaptionCandidate = { url: string; language: string | null };

function collectFromCaptionNode(node: unknown, output: CaptionCandidate[], depth = 0): void {
  if (depth > 6 || output.length >= 4) return;
  if (Array.isArray(node)) {
    for (const entry of node) {
      if (output.length >= 4) break;
      if (typeof entry === "string") {
        if (/^https?:\/\//i.test(entry)) output.push({ url: entry, language: null });
        continue;
      }
      const record = asRecord(entry);
      if (!record) continue;
      const rawUrl = record.url ?? record.Url ?? record.downloadLink ?? record.downloadUrl ?? record.captionUrl;
      const rawLang = record.language ?? record.languageCode ?? record.LanguageCode ?? record.lang ?? record.locale;
      if (typeof rawUrl === "string" && /^https?:\/\//i.test(rawUrl) && !output.some((c) => c.url === rawUrl)) {
        output.push({ url: rawUrl, language: typeof rawLang === "string" ? rawLang.slice(0, 12) : null });
      }
      for (const value of Object.values(record)) {
        if (value && typeof value === "object") collectFromCaptionNode(value, output, depth + 1);
      }
    }
    return;
  }
  const record = asRecord(node);
  if (!record) return;
  for (const [key, value] of Object.entries(record)) {
    if (/subtitle|caption/i.test(key)) {
      collectFromCaptionNode(value, output, depth + 1);
    } else if (value && typeof value === "object" && depth < 4) {
      collectFromCaptionNode(value, output, depth + 1);
    }
  }
}

function findTikTokItem(root: unknown): Record<string, unknown> | null {
  const rootRecord = asRecord(root);
  const scope = asRecord(rootRecord?.__DEFAULT_SCOPE__);
  const detail = asRecord(scope?.["webapp.video-detail"]);
  const itemInfo = asRecord(detail?.itemInfo);
  const direct = asRecord(itemInfo?.itemStruct);
  if (direct?.desc !== undefined || direct?.video !== undefined) return direct;

  // Fallback: breadth-first search for the first video-like item object.
  const queue: unknown[] = [root];
  let visited = 0;
  while (queue.length && visited < 20_000) {
    const current = queue.shift();
    visited += 1;
    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }
    const record = asRecord(current);
    if (!record) continue;
    if (
      typeof record.desc === "string" &&
      asRecord(record.author) &&
      asRecord(record.video)
    ) {
      return record;
    }
    queue.push(...Object.values(record));
  }
  return null;
}

export async function extractTikTok(url: string, canonicalUrl: string): Promise<ExtractedLink> {
  const warnings: string[] = [];
  const fallbackTitle = "TikTok video";
  const isPhoto = /\/photo\//.test(new URL(url).pathname);

  const oembedPromise = fetchJson<Record<string, unknown>>(
    `https://www.tiktok.com/oembed?url=${encodeURIComponent(canonicalUrl)}`,
    { timeoutMs: 8_000, maxBytes: 200_000 },
  ).catch(() => null);
  const pagePromise = fetchText(url, { timeoutMs: 12_000, maxBytes: 3_500_000 }).catch(
    (error) => ({ error }),
  );

  const [oembed, pageResult] = await Promise.all([oembedPromise, pagePromise]);

  let pageExtraction: HtmlExtraction | null = null;
  let pageHtml: string | null = null;
  if (pageResult && "text" in pageResult) {
    pageHtml = pageResult.text;
    pageExtraction = extractFromHtml(pageResult.text, pageResult.finalUrl, fallbackTitle);
  } else if (pageResult && "error" in pageResult) {
    warnings.push(messageFromExtractionError(pageResult.error));
  }

  let title = normalize(oembed?.data?.title);
  let creator = normalize(oembed?.data?.author_name) || null;
  let thumbnailUrl = normalize(oembed?.data?.thumbnail_url) || null;
  let description: string | null = null;
  const captionCandidates: CaptionCandidate[] = [];
  let itemDesc = "";

  if (pageHtml) {
    const scriptMatch = pageHtml.match(
      /<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i,
    );
    if (scriptMatch) {
      try {
        const data: unknown = JSON.parse(scriptMatch[1]);
        const item = findTikTokItem(data);
        if (item) {
          itemDesc = normalize(item.desc);
          const author = asRecord(item.author);
          const video = asRecord(item.video);
          const cover = normalize(video?.cover) || normalize(video?.originCover) || normalize(video?.dynamicCover);
          if (!thumbnailUrl && cover) thumbnailUrl = cover;
          if (!creator) {
            const nickname = normalize(author?.nickname);
            const uniqueId = normalize(author?.uniqueId);
            creator = nickname || (uniqueId ? `@${uniqueId}` : null);
          }
          collectFromCaptionNode(item, captionCandidates);
        }
      } catch {
        // Page still works with meta tags / oEmbed.
      }
    }
  }

  if (!title) title = itemDesc || pageExtraction?.title || "";
  if (!title || title === "TikTok" || title.toLowerCase().startsWith("tiktok - make")) {
    title = itemDesc || (oembed?.data?.title ? normalize(oembed.data.title) : "") || fallbackTitle;
  }
  if (itemDesc) description = itemDesc;
  else if (pageExtraction?.description) description = pageExtraction.description;
  else if (title) description = title;
  if (!creator) creator = pageExtraction?.creator ?? null;
  if (!thumbnailUrl) thumbnailUrl = pageExtraction?.thumbnailUrl ?? null;

  let transcript: string | null = null;
  let transcriptLanguage: string | null = null;
  for (const candidate of captionCandidates.slice(0, 3)) {
    try {
      const captionResponse = await fetchText(candidate.url, {
        accept: "text",
        timeoutMs: 8_000,
        maxBytes: 1_500_000,
      });
      const text = captionResponse.text.toUpperCase().includes("WEBVTT")
        ? parseVtt(captionResponse.text)
        : normalize(captionResponse.text);
      if (text.length >= 20) {
        transcript = text.slice(0, 120_000);
        transcriptLanguage = candidate.language ?? pageExtraction?.languageHint ?? null;
        break;
      }
    } catch {
      // Try the next caption file.
    }
  }

  if (!transcript) {
    warnings.push("No public captions were available for this TikTok video.");
  }

  return {
    url,
    canonicalUrl,
    platform: "tiktok",
    kind: isPhoto ? "page" : "video",
    title: title.slice(0, 300),
    creator: creator?.slice(0, 120) ?? null,
    description: description?.slice(0, 3000) ?? null,
    thumbnailUrl,
    transcript,
    transcriptSource: transcript ? "subtitle" : null,
    transcriptLanguage,
    languageHint: pageExtraction?.languageHint ?? null,
    warnings,
  };
}

export async function extractX(url: string, canonicalUrl: string): Promise<ExtractedLink> {
  const warnings: string[] = [];
  let text = "";
  let creator: string | null = null;

  try {
    const oembed = await fetchJson<Record<string, unknown>>(
      `https://publish.twitter.com/oembed?url=${encodeURIComponent(canonicalUrl)}&omit_script=1&dnt=true`,
      { timeoutMs: 8_000, maxBytes: 500_000 },
    );
    creator = normalize(oembed.data.author_name) || null;
    const html = normalize(oembed.data.html);
    if (html) {
      const $ = cheerio.load(oembed.data.html as string);
      $("script").remove();
      text = normalize($("p").first().text());
      if (!text) text = normalize($("blockquote").first().text());
    }
  } catch {
    warnings.push("X's oEmbed service did not return this post.");
  }

  let pageExtraction: HtmlExtraction | null = null;
  const page = await fetchText(url, { timeoutMs: 10_000, maxBytes: 2_500_000 }).catch(() => null);
  if (page) {
    pageExtraction = extractFromHtml(page.text, page.finalUrl, "");
    // x.com often returns a JavaScript shell with only a generic title.
    if (pageExtraction.title === "X" || /^x\.com$/i.test(pageExtraction.title)) {
      pageExtraction = null;
    }
  }
  if (!text && pageExtraction?.description) text = pageExtraction.description;
  if (!creator) creator = pageExtraction?.creator ?? null;

  const title = text
    ? text.length > 110
      ? `${text.slice(0, 107).trimEnd()}…`
      : text
    : pageExtraction?.title || "Post on X";

  const kind: ItemKind = pageExtraction?.kind === "video" ? "video" : "page";
  const sourceText = pageExtraction?.contentText && pageExtraction.contentText.length >= 180 && kind !== "video"
    ? pageExtraction.contentText
    : null;

  return {
    url,
    canonicalUrl,
    platform: "x",
    kind,
    title: title.slice(0, 300),
    creator: creator?.slice(0, 120) ?? null,
    description: (text || pageExtraction?.description || null)?.slice(0, 3000) ?? null,
    thumbnailUrl: pageExtraction?.thumbnailUrl ?? null,
    transcript: sourceText,
    transcriptSource: sourceText ? "page" : null,
    transcriptLanguage: pageExtraction?.languageHint ?? null,
    languageHint: pageExtraction?.languageHint ?? null,
    warnings,
  };
}

type Attempt = {
  extraction: HtmlExtraction;
  finalUrl: string;
  score: number;
};

function isGenericSocialTitle(title: string): boolean {
  const value = title.trim().toLowerCase();
  return (
    !value ||
    value === "instagram" ||
    value === "facebook" ||
    value.startsWith("instagram - ") ||
    value.startsWith("facebook - ") ||
    value.includes("log in") ||
    value.includes("login") ||
    value.includes("sign up")
  );
}

/**
 * Instagram and Facebook frequently hide meta tags from data-center requests.
 * We try a normal browser user-agent and a link-preview crawler user-agent,
 * then keep the richest public metadata result.
 */
export async function extractMetaSocial(
  url: string,
  canonicalUrl: string,
  platform: Extract<Platform, "instagram" | "facebook">,
  initialKind: ItemKind,
): Promise<ExtractedLink> {
  const warnings: string[] = [];
  const fallbackTitle =
    platform === "instagram"
      ? initialKind === "video"
        ? "Instagram reel"
        : "Instagram post"
      : initialKind === "video"
        ? "Facebook video"
        : "Facebook post";

  const attempts: Attempt[] = [];
  const agents = [BROWSER_USER_AGENT, CRAWLER_USER_AGENT];
  for (const agent of agents) {
    try {
      const page = await fetchText(url, {
        timeoutMs: 11_000,
        maxBytes: 3_000_000,
        headers: { "User-Agent": agent },
      });
      const extraction = extractFromHtml(page.text, page.finalUrl, fallbackTitle);
      const score =
        (isGenericSocialTitle(extraction.title) ? 0 : 40) +
        Math.min(extraction.title.length, 100) +
        Math.min((extraction.description ?? "").length, 400) +
        (extraction.thumbnailUrl ? 25 : 0);
      attempts.push({ extraction, finalUrl: page.finalUrl, score });
      if (score >= 140) break;
    } catch (error) {
      const message = messageFromExtractionError(error);
      if (!warnings.includes(message)) warnings.push(message);
    }
  }

  attempts.sort((a, b) => b.score - a.score);
  const best = attempts[0]?.extraction ?? null;
  if (!best) {
    return {
      url,
      canonicalUrl,
      platform,
      kind: initialKind,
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

  const title = isGenericSocialTitle(best.title) ? fallbackTitle : best.title;
  const kind: ItemKind =
    initialKind === "video" || best.kind === "video"
      ? "video"
      : best.kind === "article"
        ? "article"
        : "page";
  const usablePageText =
    kind !== "video" &&
    best.contentText &&
    best.contentText.length >= 180 &&
    !/log in|create new account|forgot account/i.test(best.contentText.slice(0, 300))
      ? best.contentText
      : null;

  if (kind === "video") {
    warnings.push("Public captions were not available for this video.");
  }

  return {
    url,
    canonicalUrl,
    platform,
    kind,
    title: title.slice(0, 300),
    creator: best.creator,
    description: best.description,
    thumbnailUrl: best.thumbnailUrl,
    transcript: usablePageText,
    transcriptSource: usablePageText ? "page" : null,
    transcriptLanguage: best.languageHint,
    languageHint: best.languageHint,
    warnings,
  };
}
