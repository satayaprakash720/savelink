import type { ItemKind, Platform } from "@/lib/types";

function parseUrl(rawUrl: string): URL | null {
  try {
    return new URL(rawUrl);
  } catch {
    return null;
  }
}

function normalizedHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}

function isHost(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function getYouTubeVideoId(rawUrl: string): string | null {
  const url = parseUrl(rawUrl);
  if (!url) return null;
  const host = normalizedHost(url);
  const valid = (value: string | null | undefined): string | null =>
    value && /^[A-Za-z0-9_-]{11}$/.test(value) ? value : null;

  if (host === "youtu.be") return valid(url.pathname.split("/").filter(Boolean)[0]);
  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    if (url.pathname === "/watch") return valid(url.searchParams.get("v"));
    const match = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
    if (match) return valid(match[1]);
  }
  return null;
}

export function getYouTubeEmbedUrl(rawUrl: string): string | null {
  const id = getYouTubeVideoId(rawUrl);
  return id
    ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`
    : null;
}

export function isDirectVideoUrl(rawUrl: string): boolean {
  try {
    return /\.(mp4|webm|mov|m4v|ogv)$/i.test(new URL(rawUrl).pathname);
  } catch {
    return false;
  }
}

export type VideoEmbedProvider = "youtube" | "tiktok" | "instagram" | "facebook" | "x";

export type VideoEmbedAspect = "landscape" | "portrait" | "post";

export type VideoEmbed = {
  url: string;
  provider: VideoEmbedProvider;
  /** Frame shape: wide video, tall vertical video, or a social post widget. */
  aspect: VideoEmbedAspect;
};

export function getTikTokEmbedUrl(rawUrl: string): string | null {
  const url = parseUrl(rawUrl);
  if (!url) return null;
  const host = normalizedHost(url);
  if (host !== "tiktok.com" && !host.endsWith(".tiktok.com")) return null;
  const match = url.pathname.match(
    /\/(?:@[^/]+\/video|v|embed\/v2|embed|player\/v1)\/(\d{6,25})/,
  );
  if (!match) return null;
  return `https://www.tiktok.com/embed/v2/${match[1]}`;
}

export function getInstagramEmbedUrl(rawUrl: string): string | null {
  const url = parseUrl(rawUrl);
  if (!url) return null;
  const host = normalizedHost(url);
  if (host !== "instagram.com" && host !== "instagr.am" && !host.endsWith(".instagram.com")) {
    return null;
  }
  const match = url.pathname.match(/^\/(p|reels?|tv)\/([A-Za-z0-9_-]{5,})/);
  if (!match) return null;
  const kind = match[1] === "reels" ? "reel" : match[1];
  return `https://www.instagram.com/${kind}/${match[2]}/embed/`;
}

export function getFacebookEmbedUrl(rawUrl: string, kind?: ItemKind): string | null {
  const url = parseUrl(rawUrl);
  if (!url) return null;
  const host = normalizedHost(url);
  const isFacebook =
    host === "facebook.com" ||
    host === "fb.com" ||
    host === "fb.watch" ||
    host.endsWith(".facebook.com");
  if (!isFacebook) return null;
  const path = url.pathname;
  const looksLikeVideo =
    host === "fb.watch" ||
    /\/videos?\/|\/reel\/|\/watch\/?$|\/share\/[rv]\/|\/live\/?$|\/video\.php/i.test(path);
  if (!looksLikeVideo && kind !== "video") return null;
  const target = rawUrl.split("#")[0];
  return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(target)}&show_text=false&autoplay=false`;
}

export function getXEmbedUrl(rawUrl: string, kind?: ItemKind): string | null {
  const url = parseUrl(rawUrl);
  if (!url) return null;
  const host = normalizedHost(url);
  if (host !== "x.com" && host !== "twitter.com" && !host.endsWith(".twitter.com")) return null;
  const match = url.pathname.match(/^\/(?:[^/]+\/status|i\/web\/status|status)\/(\d{5,25})/);
  if (!match) return null;
  if (kind && kind !== "video") return null;
  return `https://platform.twitter.com/embed/Tweet.html?id=${match[1]}&dnt=true`;
}

/**
 * Returns an in-page player for links that can be embedded, so people can
 * watch without leaving SaveLink. Returns null when the link needs the cover
 * fallback instead.
 */
export function getVideoEmbed(
  rawUrl: string,
  platform?: Platform,
  kind?: ItemKind,
): VideoEmbed | null {
  const url = parseUrl(rawUrl);
  if (!url) return null;
  const host = normalizedHost(url);

  if (platform === "youtube" || (platform === undefined && isHost(host, "youtube.com"))) {
    const id = getYouTubeVideoId(rawUrl);
    if (!id) return null;
    return {
      url: `https://www.youtube-nocookie.com/embed/${id}?rel=0&modestbranding=1&playsinline=1`,
      provider: "youtube",
      aspect: /^\/shorts\//i.test(url.pathname) ? "portrait" : "landscape",
    };
  }

  if (platform === "tiktok" || (platform === undefined && isHost(host, "tiktok.com"))) {
    const embed = getTikTokEmbedUrl(rawUrl);
    return embed ? { url: embed, provider: "tiktok", aspect: "portrait" } : null;
  }

  if (
    platform === "instagram" ||
    (platform === undefined && (isHost(host, "instagram.com") || host === "instagr.am"))
  ) {
    const embed = getInstagramEmbedUrl(rawUrl);
    return embed
      ? {
          url: embed,
          provider: "instagram",
          aspect: /^\/p\//i.test(url.pathname) ? "post" : "portrait",
        }
      : null;
  }

  if (
    platform === "facebook" ||
    (platform === undefined && (isHost(host, "facebook.com") || host === "fb.com" || host === "fb.watch"))
  ) {
    const embed = getFacebookEmbedUrl(rawUrl, kind);
    return embed ? { url: embed, provider: "facebook", aspect: "landscape" } : null;
  }

  if (
    platform === "x" ||
    (platform === undefined && (host === "x.com" || isHost(host, "twitter.com")))
  ) {
    const embed = getXEmbedUrl(rawUrl, kind);
    return embed ? { url: embed, provider: "x", aspect: "post" } : null;
  }

  return null;
}
