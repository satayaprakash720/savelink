import * as cheerio from "cheerio";
import {
  BROWSER_USER_AGENT,
  CRAWLER_USER_AGENT,
  fetchJson,
  fetchText,
  resolveRedirectUrl,
  type FetchTextResult,
} from "@/lib/extract/fetch";
import { extractFromHtml } from "@/lib/extract/html";
import { messageFromExtractionError, type ExtractedLink } from "@/lib/extract/types";
import type { ItemKind } from "@/lib/types";

function normalize(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeHttpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

/* -------------------------------------------------------------------------- */
/*  LinkedIn                                                                  */
/* -------------------------------------------------------------------------- */

const LINKEDIN_NODE_TYPES = new Set([
  "socialmediaposting",
  "discussionforumposting",
  "article",
  "newsarticle",
  "blogposting",
  "report",
]);

const LINKEDIN_TEXT_CUTOFF =
  /\s+(?:To view or add a comment|More articles by|Explore content categories|More from this author|Report this (?:post|comment|article)|Sign in to view|Join now to view)\b/i;

const GENERIC_LINKEDIN_TITLE =
  /^(?:linkedin|linkedin\.com|linkedin login|linkedin sign ?up|sign in|log in|join now|page not found)$/i;

function addJsonLdNodes(value: unknown, output: Record<string, unknown>[], depth = 0): void {
  if (depth > 6 || output.length > 80) return;
  if (Array.isArray(value)) {
    for (const entry of value) addJsonLdNodes(entry, output, depth + 1);
    return;
  }
  const record = asRecord(value);
  if (!record) return;
  if (record["@graph"]) addJsonLdNodes(record["@graph"], output, depth + 1);
  output.push(record);
}

/** Reads every JSON-LD block on a page, flattening arrays and @graph lists. */
export function collectJsonLdNodes(html: string): Record<string, unknown>[] {
  const $ = cheerio.load(html);
  const nodes: Record<string, unknown>[] = [];
  $('script[type="application/ld+json"]').each((_, element) => {
    const raw = $(element).contents().text().trim();
    if (!raw) return;
    try {
      addJsonLdNodes(JSON.parse(raw), nodes);
    } catch {
      // Malformed structured data should never stop the page from being read.
    }
  });
  return nodes;
}

function jsonLdTypes(node: Record<string, unknown>): string[] {
  const value = node["@type"];
  if (typeof value === "string") return [value.toLowerCase()];
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.toLowerCase());
  }
  return [];
}

function jsonLdAuthorName(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const name = jsonLdAuthorName(entry);
      if (name) return name;
    }
    return null;
  }
  if (typeof value === "string") return normalize(value) || null;
  const record = asRecord(value);
  return record ? normalize(record.name) || null : null;
}

function jsonLdImageUrl(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const url = jsonLdImageUrl(entry);
      if (url) return url;
    }
    return null;
  }
  if (typeof value === "string") return normalizeHttpUrl(value);
  const record = asRecord(value);
  if (!record) return null;
  return normalizeHttpUrl(record.url) ?? normalizeHttpUrl(record.contentUrl);
}

function isGenericLinkedInTitle(title: string): boolean {
  const value = title.trim().toLowerCase();
  return (
    !value ||
    GENERIC_LINKEDIN_TITLE.test(value) ||
    value.includes("sign in") ||
    value.includes("log in") ||
    value.includes("join linkedin") ||
    value.includes("join now") ||
    value.includes("security verification") ||
    value.includes("authwall") ||
    value.includes("page not found") ||
    value.includes("content not found")
  );
}

/**
 * Turns LinkedIn's noisy meta titles into a clean title and, when present,
 * the author name: "Title | Satya Nadella posted on the topic | LinkedIn".
 */
export function cleanLinkedInTitle(rawTitle: string): { title: string; creator: string | null } {
  let title = normalize(rawTitle)
    .replace(/\s*[|\u00b7\u2013\u2014 ]\s*LinkedIn\s*$/i, "")
    .trim();
  let creator: string | null = null;
  const posted = title.match(/^(.*?)\s*\|\s*(.+?)\s+posted on the topic(?:\s*\|.*)?$/i);
  if (posted) {
    title = posted[1].trim();
    creator = normalize(posted[2]) || null;
  }
  title = title
    .replace(/\s*\|\s*[\d,.]+\s*(?:comments?|reactions?|likes?|reposts?)\s*$/i, "")
    .trim();
  return { title, creator };
}

function cleanLinkedInContent(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!text) return null;
  const cutoff = LINKEDIN_TEXT_CUTOFF.exec(text);
  const cleaned = (cutoff ? text.slice(0, cutoff.index) : text).trim();
  return cleaned.length >= 80 ? cleaned.slice(0, 50_000) : null;
}

function pickLinkedInNode(nodes: Record<string, unknown>[]): Record<string, unknown> | null {
  let best: Record<string, unknown> | null = null;
  let bestScore = 0;
  for (const node of nodes) {
    const types = jsonLdTypes(node);
    if (!types.some((type) => LINKEDIN_NODE_TYPES.has(type))) continue;
    const hasBody = typeof node.articleBody === "string" && node.articleBody.trim().length > 0;
    const hasTitle =
      typeof node.headline === "string" ||
      typeof node.name === "string" ||
      typeof node.text === "string";
    if (!hasBody && !hasTitle) continue;
    const score =
      (hasBody ? 10 : 0) +
      (hasTitle ? 2 : 0) +
      (types.includes("socialmediaposting") || types.includes("discussionforumposting") ? 2 : 1);
    if (score > bestScore) {
      best = node;
      bestScore = score;
    }
  }
  return best;
}

function linkedInThumbnail(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    // LinkedIn serves this static asset as a placeholder when a post has no image.
    if (
      parsed.hostname.toLowerCase() === "static.licdn.com" &&
      parsed.pathname.startsWith("/aero-v1/sc/h/")
    ) {
      return null;
    }
  } catch {
    return null;
  }
  return value;
}

function linkedInEntityNode(
  nodes: Record<string, unknown>[],
  baseUrl: string,
): Record<string, unknown> | null {
  let target: URL;
  try {
    target = new URL(baseUrl);
  } catch {
    return null;
  }
  const targetHost = target.hostname.toLowerCase().replace(/^www\./, "");
  const targetPath = target.pathname.replace(/\/+$/, "").toLowerCase();
  for (const node of nodes) {
    const types = jsonLdTypes(node);
    if (!types.includes("person") && !types.includes("organization")) continue;
    const rawUrl = normalize(
      typeof node.url === "string" ? node.url : typeof node.sameAs === "string" ? node.sameAs : "",
    );
    if (!rawUrl) continue;
    try {
      const candidate = new URL(rawUrl);
      const host = candidate.hostname.toLowerCase().replace(/^www\./, "");
      const path = candidate.pathname.replace(/\/+$/, "").toLowerCase();
      if (host === targetHost && path === targetPath) return node;
    } catch {
      // Ignore malformed entity URLs.
    }
  }
  return null;
}

/**
 * Cleans company/profile descriptions on LinkedIn: drops the
 * "Name | 12,345 followers on LinkedIn." prefix and repeated headline text.
 */
export function cleanLinkedInDescription(
  raw: string | null | undefined,
  title = "",
): string | null {
  if (!raw) return null;
  let text = normalize(raw);
  text = text.replace(/^.*?\|\s*[\d,.]+\s+followers on LinkedIn\.\s*/i, "");
  const parts = text.split(" · ");
  if (parts.length > 1 && title) {
    const lowerTitle = title.toLowerCase();
    while (parts.length > 1 && lowerTitle.includes(parts[0].trim().toLowerCase())) {
      parts.shift();
    }
    text = parts.join(" · ");
  }
  text = text.trim();
  return text ? text.slice(0, 3000) : null;
}

export type LinkedInExtraction = {
  title: string;
  creator: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  contentText: string | null;
  kind: ItemKind;
  postType: "post" | "article" | "other";
  /** True when a real title, author, description or body was found. */
  metadataFound: boolean;
};

/**
 * Pure HTML parser for LinkedIn posts, newsletters and Pulse articles. Public
 * pages carry a SocialMediaPosting / Article JSON-LD block with the full post
 * text, author and cover image, which is much richer than the meta tags.
 */
export function parseLinkedInHtml(html: string, baseUrl: string): LinkedInExtraction {
  const fallback = extractFromHtml(html, baseUrl, "");
  let pathname = "";
  try {
    pathname = new URL(baseUrl).pathname.toLowerCase();
  } catch {
    pathname = "";
  }
  const isArticlePath = /^\/(?:pulse|newsletters?)\//.test(pathname);
  const isPostPath = /\/(?:posts|feed\/update|embed\/feed\/update)\//.test(pathname);
  const postType: LinkedInExtraction["postType"] = isArticlePath
    ? "article"
    : isPostPath
      ? "post"
      : "other";

  const nodes = collectJsonLdNodes(html);
  const blocked = isGenericLinkedInTitle(fallback.title);
  const hasUsableFallbackTitle = Boolean(fallback.title) && !blocked;
  const cleanedFallback = hasUsableFallbackTitle
    ? cleanLinkedInTitle(fallback.title)
    : { title: "", creator: null };
  const fallbackContent = cleanLinkedInContent(fallback.contentText);

  // Profiles, company pages and other non-post pages carry JSON-LD blocks for
  // several feed posts, so reading those would pick the wrong title. Use the
  // page's own entity (Person / Organization) and meta tags instead.
  if (postType === "other") {
    const entity = linkedInEntityNode(nodes, baseUrl);
    const entityName = normalize(entity?.name);
    if (blocked && !entityName) {
      return {
        title: "LinkedIn",
        creator: null,
        description: null,
        thumbnailUrl: null,
        contentText: null,
        kind: "page",
        postType,
        metadataFound: false,
      };
    }
    const title =
      cleanedFallback.title ||
      (!isGenericLinkedInTitle(entityName) ? entityName : "") ||
      "LinkedIn";
    const entityDescription = cleanLinkedInDescription(
      typeof entity?.description === "string" ? entity.description : null,
      title,
    );
    const description =
      entityDescription || cleanLinkedInDescription(fallback.description, title);
    const contentText = cleanLinkedInContent(description);
    const metadataFound =
      title !== "LinkedIn" || Boolean(description || contentText || fallback.thumbnailUrl);
    return {
      title: title.slice(0, 300),
      creator: cleanedFallback.creator ?? fallback.creator ?? null,
      description,
      thumbnailUrl: metadataFound
        ? linkedInThumbnail(normalizeHttpUrl(fallback.thumbnailUrl))
        : null,
      contentText,
      kind: "page",
      postType,
      metadataFound,
    };
  }

  const node = pickLinkedInNode(nodes);
  if (node) {
    const types = jsonLdTypes(node);
    const isSocialPost = types.some(
      (type) => type === "socialmediaposting" || type === "discussionforumposting",
    );
    const articleBody = cleanLinkedInContent(
      typeof node.articleBody === "string" ? node.articleBody : null,
    );
    const ldName = normalize(node.name);
    const ldHeadline = normalize(node.headline);
    const ldText = normalize(node.text);

    let title = "";
    if (postType === "article" || !isSocialPost) {
      title = ldName || ldHeadline || cleanedFallback.title;
    } else {
      title =
        (ldText && ldText.length <= 160 ? ldText : "") ||
        (ldHeadline && ldHeadline.length <= 200 ? ldHeadline : "") ||
        ldText ||
        ldName ||
        cleanedFallback.title;
    }
    if (isGenericLinkedInTitle(title)) title = "";

    if (title) {
      const contentText = articleBody ?? (!isSocialPost ? fallbackContent : null);
      const creator =
        jsonLdAuthorName(node.author) ?? cleanedFallback.creator ?? fallback.creator ?? null;
      const description = articleBody
        ? articleBody.slice(0, 400)
        : fallback.description || (postType === "article" ? ldHeadline || null : null);
      const thumbnailUrl =
        linkedInThumbnail(jsonLdImageUrl(node.image)) ??
        linkedInThumbnail(normalizeHttpUrl(fallback.thumbnailUrl));
      const kind: ItemKind =
        postType === "article" || (contentText ? contentText.length >= 600 : false)
          ? "article"
          : "page";
      return {
        title: title.slice(0, 300),
        creator,
        description,
        thumbnailUrl,
        contentText,
        kind,
        postType,
        metadataFound: true,
      };
    }
  }

  const title =
    cleanedFallback.title ||
    (postType === "article" ? "LinkedIn article" : postType === "post" ? "LinkedIn post" : "LinkedIn");
  const contentText = blocked ? null : fallbackContent;
  const kind: ItemKind =
    postType === "article" || (contentText ? contentText.length >= 600 : false)
      ? "article"
      : "page";
  return {
    title: title.slice(0, 300),
    creator: cleanedFallback.creator ?? fallback.creator ?? null,
    description: blocked ? null : fallback.description || null,
    thumbnailUrl: blocked ? null : linkedInThumbnail(normalizeHttpUrl(fallback.thumbnailUrl)),
    contentText,
    kind,
    postType,
    metadataFound: !blocked && Boolean(cleanedFallback.title || contentText),
  };
}

function linkedInFallbackTitle(url: string): string {
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (/^\/(?:pulse|newsletters?)\//.test(pathname)) return "LinkedIn article";
    if (/\/(?:posts|feed\/update|embed\/feed\/update)\//.test(pathname)) return "LinkedIn post";
  } catch {
    // use the generic label below
  }
  return "LinkedIn";
}

type FetchTextFn = (url: string, options?: Parameters<typeof fetchText>[1]) => Promise<FetchTextResult>;
type FetchJsonFn = <T = unknown>(
  url: string,
  options?: Parameters<typeof fetchJson>[1],
) => Promise<{ data: T; finalUrl: string }>;

export async function extractLinkedIn(
  url: string,
  canonicalUrl: string,
  fetchPage: FetchTextFn = fetchText,
): Promise<ExtractedLink> {
  const warnings: string[] = [];
  const fallbackTitle = linkedInFallbackTitle(url);
  try {
    const page = await fetchPage(url, {
      timeoutMs: 12_000,
      // LinkedIn randomly serves a ~3.2 MB uncompressed HTML variant; the
      // compact one is ~200 KB. Both parse the same, so allow the larger one.
      maxBytes: 6_000_000,
      headers: { "Accept-Language": "en-US,en;q=0.9" },
    });
    const parsed = parseLinkedInHtml(page.text, page.finalUrl || url);
    if (!parsed.contentText) {
      warnings.push(
        parsed.metadataFound
          ? parsed.description
            ? "LinkedIn only shared a short preview. Open the post, paste its text, or add a note."
            : parsed.thumbnailUrl
              ? "LinkedIn only shared the title and cover. Open the post, paste its text, or add a note."
              : "LinkedIn only shared the title. Open the post, paste its text, or add a note."
          : "LinkedIn didn't share a readable preview. Open it, paste its text, or add a note.",
      );
    }
    return {
      url,
      canonicalUrl,
      platform: "linkedin",
      kind: parsed.kind,
      title: parsed.title.slice(0, 300),
      creator: parsed.creator?.slice(0, 120) ?? null,
      description: parsed.description?.slice(0, 3000) ?? null,
      thumbnailUrl: parsed.thumbnailUrl,
      transcript: parsed.contentText,
      transcriptSource: parsed.contentText ? "page" : null,
      transcriptLanguage: null,
      languageHint: null,
      warnings,
      metadataOnly: !parsed.contentText && parsed.metadataFound,
    };
  } catch (error) {
    warnings.push(messageFromExtractionError(error));
    return {
      url,
      canonicalUrl,
      platform: "linkedin",
      kind: fallbackTitle === "LinkedIn article" ? "article" : "page",
      title: fallbackTitle,
      creator: null,
      description: null,
      thumbnailUrl: null,
      transcript: null,
      transcriptSource: null,
      transcriptLanguage: null,
      languageHint: null,
      warnings,
      metadataOnly: false,
    };
  }
}

/* -------------------------------------------------------------------------- */
/*  Spotify                                                                   */
/* -------------------------------------------------------------------------- */

const SPOTIFY_LABELS: Record<string, string> = {
  track: "Spotify track",
  album: "Spotify album",
  playlist: "Spotify playlist",
  artist: "Spotify artist",
  show: "Spotify podcast",
  episode: "Spotify episode",
  audiobook: "Spotify audiobook",
  chapter: "Spotify chapter",
};

export function spotifyContentKind(url: string): string {
  try {
    const match = new URL(url).pathname.match(
      /^\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(track|album|playlist|artist|show|episode|audiobook|chapter)\b/i,
    );
    return match?.[1]?.toLowerCase() ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function parseSpotifyOEmbed(
  data: unknown,
  url: string,
): { title: string; thumbnailUrl: string | null } {
  const record = asRecord(data);
  return {
    title: normalize(record?.title) || SPOTIFY_LABELS[spotifyContentKind(url)] || "Spotify link",
    thumbnailUrl: normalizeHttpUrl(record?.thumbnail_url),
  };
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isSpotifyShortLink(url: string): boolean {
  return /^(?:spoti\.fi|spotify\.link|spotify\.app\.link)$/i.test(hostOf(url));
}

export async function extractSpotify(
  url: string,
  canonicalUrl: string,
  fetchOEmbed: FetchJsonFn = fetchJson,
  resolveUrl: (url: string) => Promise<string> = resolveRedirectUrl,
): Promise<ExtractedLink> {
  const warnings: string[] = [];
  const fallbackTitle = SPOTIFY_LABELS[spotifyContentKind(url)] ?? "Spotify link";
  let title = fallbackTitle;
  let thumbnailUrl: string | null = null;
  let found = false;
  let oembedError: unknown = null;

  const lookup = (target: string) =>
    fetchOEmbed<Record<string, unknown>>(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(target)}`,
      {
        timeoutMs: 10_000,
        maxBytes: 300_000,
        headers: { "User-Agent": BROWSER_USER_AGENT, Accept: "application/json" },
      },
    );

  try {
    const response = await lookup(url);
    const parsed = parseSpotifyOEmbed(response.data, url);
    title = parsed.title;
    thumbnailUrl = parsed.thumbnailUrl;
    found = true;
  } catch (error) {
    oembedError = error;
    // Some spoti.fi / spotify.link short links are rejected by oEmbed until
    // they are resolved to the canonical open.spotify.com URL.
    if (isSpotifyShortLink(url)) {
      try {
        const resolved = await resolveUrl(url);
        if (resolved && resolved !== url) {
          const response = await lookup(resolved);
          const parsed = parseSpotifyOEmbed(response.data, resolved);
          title = parsed.title;
          thumbnailUrl = parsed.thumbnailUrl;
          found = true;
          oembedError = null;
        }
      } catch {
        // Keep the original oEmbed error below.
      }
    }
  }
  if (!found) {
    warnings.push(messageFromExtractionError(oembedError));
  } else {
    warnings.push(
      "Spotify shares only the title and cover. Open it to listen, or add a note.",
    );
  }
  return {
    url,
    canonicalUrl,
    platform: "spotify",
    kind: "page",
    title: title.slice(0, 300),
    creator: null,
    description: null,
    thumbnailUrl,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    languageHint: null,
    warnings,
    metadataOnly: found,
  };
}

/* -------------------------------------------------------------------------- */
/*  Reddit                                                                    */
/* -------------------------------------------------------------------------- */

export function parseRedditOEmbed(data: unknown): {
  title: string;
  creator: string | null;
  thumbnailUrl: string | null;
} {
  const record = asRecord(data);
  let title = normalize(record?.title);
  if (!title && typeof record?.html === "string" && record.html) {
    const $ = cheerio.load(record.html);
    title = normalize($("blockquote a").first().text());
  }
  const author = normalize(record?.author_name);
  const creator = author
    ? author.toLowerCase().startsWith("u/")
      ? author
      : `u/${author}`
    : null;
  const rawThumb = normalize(record?.thumbnail_url);
  const thumbnailUrl =
    rawThumb && !/^(?:self|default|nsfw|spoiler)$/i.test(rawThumb) ? normalizeHttpUrl(rawThumb) : null;
  return { title, creator, thumbnailUrl };
}

const REDDIT_BOT_NOTICE =
  /social crawler|has been identified as a (?:bot|crawler)|verify you are (?:a )?human|please wait for verification/i;

function isRedditShortLink(value: string): boolean {
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "redd.it") return true;
    return /^\/r\/[^/]+\/s(?:\/|$)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Reads a public Reddit post page. Crawler user-agents sometimes get a compact
 * page titled "From the <sub> community on Reddit: <title>" whose body is a
 * bot notice; keep the real title/author and never store the notice as text.
 */
export function parseRedditPage(
  html: string,
  baseUrl: string,
): {
  title: string;
  creator: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  contentText: string | null;
} | null {
  const extraction = extractFromHtml(html, baseUrl, "");
  let title = normalize(extraction.title);
  if (!title || /^(?:reddit|reddit\.com|blocked|just a moment|too many requests)$/i.test(title)) {
    return null;
  }

  const community = title.match(/^From the .+? community on Reddit:\s*(.+)$/i);
  if (community) title = community[1].trim();
  if (!title) return null;

  let description = normalize(extraction.description) || null;
  let creator = extraction.creator;
  if (description) {
    const postedBy = description.match(/^Posted by ([A-Za-z0-9_-]+)\b/i);
    if (postedBy) {
      if (!creator) creator = `u/${postedBy[1]}`;
      description = null;
    }
  }
  if (description && REDDIT_BOT_NOTICE.test(description)) description = null;

  const rawContent = extraction.contentText ?? "";
  const contentText =
    rawContent.length >= 180 && !REDDIT_BOT_NOTICE.test(rawContent) ? rawContent : null;

  return {
    title,
    creator,
    description,
    thumbnailUrl: extraction.thumbnailUrl,
    contentText,
  };
}

export async function extractReddit(
  url: string,
  canonicalUrl: string,
  fetchOEmbed: FetchJsonFn = fetchJson,
  fetchPage: FetchTextFn = fetchText,
  resolveUrl: (url: string) => Promise<string> = resolveRedirectUrl,
): Promise<ExtractedLink> {
  const warnings: string[] = [];
  let title = "";
  let creator: string | null = null;
  let description: string | null = null;
  let thumbnailUrl: string | null = null;
  let contentText: string | null = null;
  let oembedError: unknown = null;

  const lookup = (target: string) =>
    fetchOEmbed<Record<string, unknown>>(
      `https://www.reddit.com/oembed?url=${encodeURIComponent(target)}`,
      {
        timeoutMs: 10_000,
        maxBytes: 400_000,
        headers: { "User-Agent": BROWSER_USER_AGENT, Accept: "application/json" },
      },
    );

  try {
    const response = await lookup(canonicalUrl);
    const parsed = parseRedditOEmbed(response.data);
    title = parsed.title;
    creator = parsed.creator;
    thumbnailUrl = parsed.thumbnailUrl;
  } catch (error) {
    oembedError = error;
    // Short share links (redd.it/..., /r/.../s/...) are rejected by oEmbed
    // until they are resolved to the full post URL.
    if (isRedditShortLink(url)) {
      try {
        const resolved = await resolveUrl(url);
        if (resolved && resolved !== url && resolved !== canonicalUrl) {
          const response = await lookup(resolved);
          const parsed = parseRedditOEmbed(response.data);
          if (parsed.title) {
            title = parsed.title;
            creator = parsed.creator;
            thumbnailUrl = parsed.thumbnailUrl;
            oembedError = null;
          }
        }
      } catch {
        // Keep the original oEmbed error and try the page fallback below.
      }
    }
  }

  if (!title) {
    // oEmbed is the most reliable public endpoint; if it fails, try the page
    // itself (a crawler user-agent often gets meta tags when the API is blocked).
    for (const agent of [CRAWLER_USER_AGENT, BROWSER_USER_AGENT]) {
      try {
        const page = await fetchPage(url, {
          timeoutMs: 11_000,
          maxBytes: 2_500_000,
          headers: { "User-Agent": agent },
        });
        const parsed = parseRedditPage(page.text, page.finalUrl || url);
        if (parsed) {
          title = parsed.title;
          creator = creator ?? parsed.creator;
          description = parsed.description;
          thumbnailUrl = thumbnailUrl ?? parsed.thumbnailUrl;
          contentText = parsed.contentText;
          break;
        }
      } catch (error) {
        if (!warnings.length) warnings.push(messageFromExtractionError(error));
      }
    }
  }

  if (!title) {
    const message = oembedError
      ? messageFromExtractionError(oembedError)
      : warnings[0] || "Reddit didn't share a preview for this post.";
    return {
      url,
      canonicalUrl,
      platform: "reddit",
      kind: "page",
      title: "Reddit post",
      creator: null,
      description: null,
      thumbnailUrl: null,
      transcript: null,
      transcriptSource: null,
      transcriptLanguage: null,
      languageHint: null,
      warnings: [message],
      metadataOnly: false,
    };
  }

  if (!contentText) {
    warnings.unshift(
      "Reddit shares only the title and author. Open the post to read it, or add a note.",
    );
  }

  return {
    url,
    canonicalUrl,
    platform: "reddit",
    kind: contentText ? "article" : "page",
    title: title.slice(0, 300),
    creator: creator?.slice(0, 120) ?? null,
    description,
    thumbnailUrl,
    transcript: contentText,
    transcriptSource: contentText ? "page" : null,
    transcriptLanguage: null,
    languageHint: null,
    warnings,
    metadataOnly: !contentText,
  };
}
