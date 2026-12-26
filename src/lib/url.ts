import type { LookupAddress } from "node:dns";
import dns from "node:dns/promises";
import net from "node:net";
import { AppError } from "@/lib/errors";
import type { Platform } from "@/lib/types";

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "igshid",
  "mc_cid",
  "mc_eid",
  "_ga",
  "_gl",
  "ref",
  "ref_src",
  "ref_url",
  "si",
  "feature",
  "pp",
  "app",
]);

const VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v|mkv|mp3|wav|m4a|ogg|oga|flac)(?:$|\?)/i;

function cleanExtractedUrl(value: string): string {
  let result = value.trim();
  // Strip common trailing punctuation picked up from share text.
  result = result.replace(/[.,;:!?]+$/g, "");
  while (result.endsWith(")") && !result.includes("(")) {
    result = result.slice(0, -1);
  }
  return result;
}

/**
 * Accepts a pasted URL or share text that contains a URL.
 * Returns a normalized http(s) URL string or throws a friendly AppError.
 */
export function normalizeUrlInput(raw: string): string {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new AppError("Please paste a link first.");
  }

  const text = raw.trim();
  let candidate = text;

  if (/\s/.test(text)) {
    const withScheme = text.match(/https?:\/\/[^\s<>"']+/i);
    const withoutScheme = text.match(
      /(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#][^\s<>"']*)?/i,
    );
    const match = withScheme ?? withoutScheme;
    if (!match) {
      throw new AppError("We couldn't find a link in that text. Paste a full URL like https://example.com.");
    }
    candidate = match[0];
  }

  candidate = cleanExtractedUrl(candidate);
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new AppError("That doesn't look like a valid link. Check it and try again.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AppError("Only http and https links can be saved.");
  }
  if (url.username || url.password) {
    throw new AppError("Links with a username or password inside them are not supported.");
  }
  if (!url.hostname || (!url.hostname.includes(".") && url.hostname !== "localhost")) {
    throw new AppError("That link is missing a valid website address.");
  }
  if (url.hostname.length > 253) {
    throw new AppError("That website address is too long.");
  }

  url.hash = "";
  return url.toString();
}

export function detectPlatform(urlString: string): Platform {
  let host: string;
  try {
    host = new URL(urlString).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "website";
  }

  if (host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com")) {
    return "youtube";
  }
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  if (host === "instagram.com" || host === "instagr.am" || host.endsWith(".instagram.com")) {
    return "instagram";
  }
  if (
    host === "facebook.com" ||
    host === "fb.com" ||
    host === "fb.watch" ||
    host.endsWith(".facebook.com")
  ) {
    return "facebook";
  }
  if (host === "x.com" || host === "twitter.com" || host === "t.co" || host.endsWith(".twitter.com")) {
    return "x";
  }
  if (host === "linkedin.com" || host.endsWith(".linkedin.com") || host === "lnkd.in") {
    return "linkedin";
  }
  if (host === "reddit.com" || host.endsWith(".reddit.com") || host === "redd.it") {
    return "reddit";
  }
  if (
    host === "spotify.com" ||
    host.endsWith(".spotify.com") ||
    host === "spoti.fi" ||
    host === "spotify.link"
  ) {
    return "spotify";
  }
  return "website";
}

/** Extract a YouTube video id from common YouTube URL shapes. */
export function extractYouTubeId(urlString: string): string | null {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const valid = (id: string | null | undefined): string | null =>
    id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;

  if (host === "youtu.be") {
    return valid(url.pathname.split("/").filter(Boolean)[0]);
  }
  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    if (url.pathname === "/watch") return valid(url.searchParams.get("v"));
    const match = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
    if (match) return valid(match[1]);
  }
  return null;
}

function stripTrackingParams(url: URL): void {
  const keys = Array.from(url.searchParams.keys());
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (lower.startsWith("utm_") || TRACKING_PARAMS.has(lower)) {
      url.searchParams.delete(key);
    }
  }
}

/**
 * Produces a stable URL used to detect duplicates and reuse already-generated
 * summaries. Tracking parameters and fragments are removed.
 */
export function canonicalizeUrl(urlString: string): string {
  const normalized = normalizeUrlInput(urlString);
  const platform = detectPlatform(normalized);
  const url = new URL(normalized);

  if (platform === "youtube") {
    const id = extractYouTubeId(normalized);
    if (id) return `https://www.youtube.com/watch?v=${id}`;
  }

  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  url.hash = "";
  stripTrackingParams(url);

  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }

  if (platform !== "website") {
    // Social post URLs are identified by their path. Query parameters are
    // mostly share/tracking data, but some platforms put the post id there.
    const keep = new Set(["v", "id", "story_fbid", "fbid", "set", "list", "watch"]);
    const keys = Array.from(url.searchParams.keys());
    for (const key of keys) {
      if (!keep.has(key)) url.searchParams.delete(key);
    }
  }

  // Sort remaining params so differently ordered duplicate links match.
  const entries = Array.from(url.searchParams.entries()).sort(([a], [b]) => a.localeCompare(b));
  url.search = "";
  for (const [key, value] of entries) url.searchParams.append(key, value);

  return url.toString().replace(/\/$/, "");
}

export function urlLooksLikeMedia(urlString: string): boolean {
  try {
    return VIDEO_EXTENSIONS.test(new URL(urlString).pathname);
  } catch {
    return false;
  }
}

export function defaultKindForUrl(urlString: string): "video" | "page" {
  const platform = detectPlatform(urlString);
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    return "page";
  }

  if (platform === "youtube") {
    return extractYouTubeId(urlString) ? "video" : "page";
  }
  if (platform === "tiktok") {
    return /^\/(?:@[^/]+\/(?:video|photo)\/|t\/|v\/)/.test(url.pathname) ||
      url.hostname.includes("vm.tiktok") ||
      url.hostname.includes("vt.tiktok")
      ? "video"
      : "page";
  }
  if (platform === "instagram") {
    return /^\/(?:reel|reels|tv)\//.test(url.pathname) || url.hostname === "instagr.am"
      ? "video"
      : "page";
  }
  if (platform === "facebook") {
    return /\/videos?\/|\/watch\/?$|\/reel\/|\/share\/[rv]\//.test(url.pathname) ||
      url.hostname === "fb.watch"
      ? "video"
      : "page";
  }
  if (platform === "x") return "page";
  return urlLooksLikeMedia(urlString) ? "video" : "page";
}

export function isPrivateIp(ip: string): boolean {
  const value = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (net.isIPv4(value)) {
    const [a, b] = value.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 192 && b === 0) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a === 198 && b === 51) return true;
    if (a === 203 && b === 0) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(value)) {
    if (value === "::" || value === "::1") return true;
    if (value.startsWith("::ffff:")) return true;
    if (value.startsWith("fc") || value.startsWith("fd")) return true; // unique local
    if (/^fe[89ab]/.test(value)) return true; // link local
    if (value.startsWith("ff")) return true; // multicast
    if (value.startsWith("2001:db8:")) return true; // documentation
    if (value.startsWith("64:ff9b:")) return true; // NAT64
    return false;
  }
  return true;
}

/**
 * Blocks localhost, private networks and credentials before fetching a URL.
 * DNS is resolved first so a public-looking hostname pointing to 127.0.0.1 is
 * rejected as well.
 */
export async function assertSafeUrl(urlString: string): Promise<void> {
  let url: URL;
  try {
    url = new URL(urlString);
  } catch {
    throw new AppError("That link is not valid.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new AppError("Only http and https links can be fetched.");
  }
  if (url.username || url.password) {
    throw new AppError("Links with embedded credentials are not supported.");
  }

  if (process.env.ALLOW_PRIVATE_URLS === "true") return;

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new AppError("Links to private or local addresses cannot be fetched.");
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) {
      throw new AppError("Links to private or local addresses cannot be fetched.");
    }
    return;
  }

  let addresses: LookupAddress[];
  try {
    addresses = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    throw new AppError("We couldn't find that website. Check the link and try again.");
  }
  if (!addresses.length || addresses.some((entry) => isPrivateIp(entry.address))) {
    throw new AppError("Links to private or local addresses cannot be fetched.");
  }
}
