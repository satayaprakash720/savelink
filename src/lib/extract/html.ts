import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import type { ItemKind } from "@/lib/types";

type CheerioSelection = ReturnType<CheerioAPI>;

export type HtmlExtraction = {
  title: string;
  description: string | null;
  creator: string | null;
  thumbnailUrl: string | null;
  siteName: string | null;
  kind: ItemKind;
  contentText: string | null;
  languageHint: string | null;
};

const CLUTTER_PATTERN =
  /(?:^|[\s_-])(?:ad|ads|advert|advertisement|advertising|cookie|consent|newsletter|subscribe|social|share|related|recommended|sidebar|promo|popup|modal|comment|comments|breadcrumb|pagination|navbar|menu)(?:$|[\s_-])/i;

function normalize(value: string | null | undefined): string {
  return (value ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function resolveHttpUrl(raw: string | null | undefined, baseUrl: string): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!value || value.startsWith("data:") || value.startsWith("javascript:")) return null;
  try {
    const resolved = new URL(value, baseUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

function collectBlocks($c: CheerioAPI, root: CheerioSelection): string {
  const blocks: string[] = [];
  const seen = new Set<string>();
  const selector = "h1, h2, h3, h4, p, li, blockquote, pre, figcaption, td";
  const rootElement = root.get(0);
  const candidates = rootElement
    ? root.find(selector).addBack(selector)
    : root.find(selector);

  candidates.each((_, element) => {
    const text = normalize($c(element).text());
    if (!text) return;
    const tag = (element as { tagName?: string }).tagName?.toLowerCase() ?? "";
    const isHeading = /^h[1-4]$/.test(tag);
    if (!isHeading && text.length < 24) return;
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    blocks.push(text);
  });

  const blockText = blocks.join("\n");
  if (blockText.length >= 120) return blockText;
  return normalize(root.text());
}

/**
 * Pure HTML metadata + readable-text extraction (no network calls), so it can
 * be unit tested and reused for any page.
 */
export function extractFromHtml(html: string, baseUrl: string, fallbackTitle = ""): HtmlExtraction {
  const $ = cheerio.load(html);

  const metas = new Map<string, string>();
  $("meta").each((_, element) => {
    const $el = $(element);
    const key = ($el.attr("property") || $el.attr("name") || $el.attr("itemprop") || "")
      .trim()
      .toLowerCase();
    const content = $el.attr("content");
    if (key && content && content.trim() && !metas.has(key)) {
      metas.set(key, content.trim());
    }
  });
  const meta = (...keys: string[]): string | null => {
    for (const key of keys) {
      const value = metas.get(key);
      if (value) return value;
    }
    return null;
  };

  const rawTitle =
    meta("og:title", "twitter:title") ||
    normalize($("title").first().text()) ||
    normalize($("h1").first().text()) ||
    fallbackTitle ||
    (() => {
      try {
        return new URL(baseUrl).hostname.replace(/^www\./, "");
      } catch {
        return "Saved link";
      }
    })();

  const siteName = meta("og:site_name") || null;

  let creator = meta("author", "article:author", "twitter:creator", "dc.creator");
  if (creator && /^https?:\/\//i.test(creator)) creator = null;
  if (!creator) {
    const authorText = normalize($('[rel="author"]').first().text());
    if (authorText && authorText.length <= 100) creator = authorText;
  }

  // Readable content uses a separate DOM so metadata/meta tags stay available.
  const $c = cheerio.load(html);
  $c("script, style, noscript, template, svg, canvas, iframe, nav, footer, header, aside, form, button, select, textarea, [hidden]").remove();
  $c('[aria-hidden="true"], [role="navigation"], [role="banner"], [role="contentinfo"]').remove();
  $c("body *").each((_, element) => {
    const $el = $c(element);
    const identity = `${$el.attr("id") ?? ""} ${$el.attr("class") ?? ""}`;
    if (identity.trim() && CLUTTER_PATTERN.test(identity)) {
      $el.remove();
    }
  });

  const ogType = (meta("og:type") ?? "").toLowerCase();
  const explicitVideo =
    ogType.startsWith("video") ||
    Boolean(meta("og:video", "og:video:url", "og:video:secure_url", "twitter:player:stream"));
  const hasArticle = $("article").length > 0 || ogType.startsWith("article") || Boolean(meta("article:published_time"));
  // Many article pages embed a <video> for ads or a cover clip. Only call a page
  // a video when video metadata says so, or when there is no article wrapper.
  const hasVideo = explicitVideo || ($("video").length > 0 && !hasArticle);

  const selectors = [
    "article",
    "main",
    '[role="main"]',
    ".post-content",
    ".entry-content",
    ".article-content",
    ".article-body",
    ".story-body",
    ".content",
  ];

  let bestText = "";
  for (const selector of selectors) {
    $c(selector).each((_, element) => {
      const text = collectBlocks($c, $c(element));
      if (text.length > bestText.length) bestText = text;
    });
  }

  const bodyText = collectBlocks($c, $c("body"));
  if (bestText.length < 220 && bodyText.length > bestText.length) {
    bestText = bodyText;
  }
  if (bestText.length < 80 && bodyText.length > bestText.length) {
    bestText = bodyText;
  }
  const contentText = bestText.trim() ? bestText.trim().slice(0, 50_000) : null;

  let description = meta("og:description", "twitter:description", "description");
  if (!description && contentText && contentText.length >= 40) description = contentText.slice(0, 400);

  const image = meta("og:image", "og:image:secure_url", "twitter:image", "twitter:image:src");
  let thumbnailUrl = resolveHttpUrl(image, baseUrl);
  if (!thumbnailUrl) {
    const img = $("link[rel='image_src']").attr("href") || $("article img").first().attr("src");
    thumbnailUrl = resolveHttpUrl(img, baseUrl);
  }

  const languageHintRaw = ($("html").attr("lang") || "").trim().toLowerCase();
  const languageHint = /^[a-z]{2,3}(?:[-_][a-z0-9]{2,8})?$/.test(languageHintRaw)
    ? languageHintRaw.slice(0, 12)
    : null;

  let kind: ItemKind = "page";
  if (hasVideo || ogType.startsWith("video")) kind = "video";
  else if (hasArticle) kind = "article";

  return {
    title: normalize(rawTitle).slice(0, 300) || fallbackTitle || "Saved link",
    description: description ? normalize(description).slice(0, 2000) : null,
    creator: creator ? normalize(creator).replace(/^@/, "").slice(0, 120) : null,
    thumbnailUrl,
    siteName: siteName ? normalize(siteName).slice(0, 80) : null,
    kind,
    contentText,
    languageHint,
  };
}
