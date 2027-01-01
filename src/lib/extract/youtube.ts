import { fetchJson, fetchText } from "@/lib/extract/fetch";
import { extractFromHtml, type HtmlExtraction } from "@/lib/extract/html";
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

type CaptionTrack = {
  baseUrl?: string;
  languageCode?: string;
  kind?: string;
};

type PlayerResponse = {
  playabilityStatus?: { status?: string; reason?: string };
  videoDetails?: {
    title?: string;
    author?: string;
    shortDescription?: string;
    thumbnail?: { thumbnails?: Array<{ url?: string }> };
  };
  captions?: {
    playerCaptionsTracklistRenderer?: { captionTracks?: CaptionTrack[] };
  };
};

type PlayerClient = {
  name: string;
  ua: string;
  context: Record<string, unknown>;
};

type TranscriptResult = { text: string; language: string | null };

export type YouTubeContent = {
  title: string | null;
  creator: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  languageHint: string | null;
  transcript: TranscriptResult | null;
};

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

// YouTube shows a consent screen to EU visitors unless this cookie is present.
// Railway's servers sit in Amsterdam, so every request from the app needs it.
const CONSENT_COOKIE = "SOCS=CAI; CONSENT=YES+1";
const YOUTUBE_ORIGIN = "https://www.youtube.com";
const PLAYER_API_URL = `${YOUTUBE_ORIGIN}/youtubei/v1/player?prettyPrint=false`;
const MOBILE_WEB_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

// YouTube blocks the bare `/watch` page for many datacenter IPs, but its
// mobile/embedded player endpoints often still answer. We try several clients
// and use the first one that returns usable caption tracks.
const PLAYER_CLIENTS: PlayerClient[] = [
  {
    name: "ios",
    ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)",
    context: {
      client: {
        clientName: "IOS",
        clientVersion: "20.10.4",
        deviceMake: "Apple",
        deviceModel: "iPhone16,2",
        osName: "iPhone",
        osVersion: "18.1.0.22B83",
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "android",
    ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
    context: {
      client: {
        clientName: "ANDROID",
        clientVersion: "20.10.38",
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "web",
    ua: BROWSER_USER_AGENT,
    context: {
      client: {
        clientName: "WEB",
        clientVersion: "2.20260101.00.00",
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "mweb",
    ua: MOBILE_WEB_USER_AGENT,
    context: {
      client: {
        clientName: "MWEB",
        clientVersion: "2.20260101.00.00",
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "android_vr",
    ua: "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    context: {
      client: {
        clientName: "ANDROID_VR",
        clientVersion: "1.60.19",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        osName: "Android",
        osVersion: "12L",
        androidSdkVersion: 32,
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "tv_embedded",
    ua: "Mozilla/5.0 (PlayStation; PlayStation 4/12.00) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    context: {
      client: {
        clientName: "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
        clientVersion: "2.0",
        hl: "en",
        gl: "US",
      },
      thirdParty: { embedUrl: "https://www.youtube.com/" },
    },
  },
  {
    name: "web_embedded",
    ua: BROWSER_USER_AGENT,
    context: {
      client: {
        clientName: "WEB_EMBEDDED_PLAYER",
        clientVersion: "1.20260101.00.00",
        hl: "en",
        gl: "US",
      },
      thirdParty: { embedUrl: "https://www.youtube.com/" },
    },
  },
  {
    name: "android_testsuite",
    ua: "com.google.android.youtube/1.9 (Linux; U; Android 11) gzip",
    context: {
      client: {
        clientName: "ANDROID_TESTSUITE",
        clientVersion: "1.9",
        androidSdkVersion: 30,
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "tvhtml5",
    ua: "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version",
    context: {
      client: {
        clientName: "TVHTML5",
        clientVersion: "7.20260101.00.00",
        hl: "en",
        gl: "US",
      },
    },
  },
  {
    name: "web_creator",
    ua: BROWSER_USER_AGENT,
    context: {
      client: {
        clientName: "WEB_CREATOR",
        clientVersion: "1.20260101.00.00",
        hl: "en",
        gl: "US",
      },
    },
  },
];

function normalize(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function decodeEntities(text: string): string {
  const codePoint = (value: number, fallback: string): string => {
    try {
      return String.fromCodePoint(value);
    } catch {
      return fallback;
    }
  };
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (whole, hex: string) =>
      codePoint(parseInt(hex, 16), whole),
    )
    .replace(/&#(\d+);/g, (whole, dec: string) => codePoint(parseInt(dec, 10), whole));
}

function parseCaptionJson3(body: string): string {
  try {
    const data = JSON.parse(body) as {
      events?: Array<{ segs?: Array<{ utf8?: string }> }>;
    };
    if (!Array.isArray(data.events)) return "";
    const parts: string[] = [];
    for (const event of data.events) {
      if (!Array.isArray(event.segs)) continue;
      const text = event.segs.map((segment) => segment.utf8 ?? "").join("");
      if (text.trim()) parts.push(text);
    }
    return parts.join(" ");
  } catch {
    return "";
  }
}

function parseCaptionXml(xml: string): string {
  const parts: string[] = [];

  // srv3 format: <p t="ms" d="ms"><s>word</s>...</p>
  const pRegex = /<p\s+t="(\d+)"(?:\s+d="(\d+)")?[^>]*>([\s\S]*?)<\/p>/g;
  let match: RegExpExecArray | null;
  while ((match = pRegex.exec(xml)) !== null) {
    const inner = match[3] ?? "";
    let text = "";
    const sRegex = /<s[^>]*>([^<]*)<\/s>/g;
    let word: RegExpExecArray | null;
    while ((word = sRegex.exec(inner)) !== null) {
      text += word[1];
    }
    if (!text) text = inner.replace(/<[^>]+>/g, " ");
    const decoded = normalize(decodeEntities(text));
    if (decoded) parts.push(decoded);
  }
  if (parts.length) return parts.join(" ");

  // Classic format: <text start="s" dur="s">sentence</text>
  const classic = /<text\s+[^>]*>([\s\S]*?)<\/text>/g;
  while ((match = classic.exec(xml)) !== null) {
    const decoded = normalize(decodeEntities(match[1].replace(/<[^>]+>/g, " ")));
    if (decoded) parts.push(decoded);
  }
  return parts.join(" ");
}

function parseCaptionPayload(body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("{")) {
    const jsonText = normalize(parseCaptionJson3(trimmed));
    if (jsonText) return jsonText;
  }
  return normalize(parseCaptionXml(trimmed));
}

function playerTracks(player: PlayerResponse | null | undefined): CaptionTrack[] {
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
  if (!Array.isArray(tracks)) return [];
  return tracks.filter((track) => typeof track?.baseUrl === "string" && track.baseUrl.length > 0);
}

function trackRank(track: CaptionTrack): number {
  const language = (track.languageCode ?? "").toLowerCase();
  const english = language === "en" || language.startsWith("en-");
  const auto = track.kind === "asr";
  if (english && !auto) return 0;
  if (!auto && language) return 1;
  if (english) return 2;
  return 3;
}

async function fetchCaptionTrack(
  track: CaptionTrack,
  userAgent: string,
  timeoutMs: number,
): Promise<TranscriptResult | null> {
  const baseUrl = track.baseUrl;
  if (!baseUrl) return null;
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return null;
  }
  // Never fetch caption URLs from anywhere except YouTube itself.
  if (
    url.protocol !== "https:" ||
    !(url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com"))
  ) {
    return null;
  }

  const candidates: string[] = [];
  try {
    const jsonUrl = new URL(url.toString());
    jsonUrl.searchParams.set("fmt", "json3");
    candidates.push(jsonUrl.toString());
  } catch {
    // fall through to the original URL
  }
  candidates.push(url.toString());

  for (const candidate of candidates) {
    try {
      const response = await fetch(candidate, {
        headers: {
          "User-Agent": userAgent,
          "Accept-Language": "en-US,en;q=0.9",
          Cookie: CONSENT_COOKIE,
        },
        signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
        cache: "no-store",
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      const body = await response.text();
      const text = parseCaptionPayload(body);
      if (text.length >= 20) {
        return {
          text: text.slice(0, 120_000),
          language: track.languageCode ?? null,
        };
      }
    } catch {
      // Try the next format or the next track.
    }
  }
  return null;
}

async function transcriptFromTracks(
  tracks: CaptionTrack[],
  userAgent: string,
  timeoutMs: number,
): Promise<TranscriptResult | null> {
  const ordered = [...tracks].sort((a, b) => trackRank(a) - trackRank(b));
  const deadline = Date.now() + timeoutMs;
  for (const track of ordered.slice(0, 3)) {
    const remaining = deadline - Date.now();
    if (remaining < 600) break;
    const result = await fetchCaptionTrack(track, userAgent, remaining);
    if (result) return result;
  }
  return null;
}

async function fetchPlayer(
  client: PlayerClient,
  videoId: string,
  timeoutMs: number,
): Promise<PlayerResponse | null> {
  try {
    const response = await fetch(PLAYER_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": client.ua,
        "Accept-Language": "en-US,en;q=0.9",
        Origin: YOUTUBE_ORIGIN,
        Cookie: CONSENT_COOKIE,
      },
      body: JSON.stringify({
        context: client.context,
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
      signal: AbortSignal.timeout(Math.max(1000, timeoutMs)),
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
    return (await response.json()) as PlayerResponse;
  } catch {
    return null;
  }
}

/** Pulls the `ytInitialPlayerResponse` JSON object out of a watch page. */
export function parsePlayerResponseFromHtml(html: string): PlayerResponse | null {
  const marker = html.indexOf("ytInitialPlayerResponse");
  if (marker === -1) return null;
  const start = html.indexOf("{", marker);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, index + 1)) as PlayerResponse;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const DEFAULT_TIMEOUT_MS = 22_000;

/**
 * Reads YouTube metadata and captions through several independent paths:
 * the watch page HTML, the InnerTube player API with mobile/embedded clients,
 * and the caption track URLs those return. Any single working path is enough.
 */
export async function fetchYouTubeContent(
  videoId: string,
  canonicalUrl: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<YouTubeContent> {
  const deadline = Date.now() + timeoutMs;
  const remaining = (): number => Math.max(0, deadline - Date.now());

  const captured: {
    title: string | null;
    creator: string | null;
    description: string | null;
    thumbnailUrl: string | null;
  } = { title: null, creator: null, description: null, thumbnailUrl: null };

  const capture = (player: PlayerResponse | null | undefined): void => {
    const details = player?.videoDetails;
    if (!details) return;
    if (!captured.title) captured.title = normalize(details.title) || null;
    if (!captured.creator) captured.creator = normalize(details.author) || null;
    if (!captured.description) {
      const description = normalize(details.shortDescription);
      if (description) captured.description = description.slice(0, 3000);
    }
    if (!captured.thumbnailUrl) {
      const thumbnails = details.thumbnail?.thumbnails ?? [];
      const url = thumbnails.length ? thumbnails[thumbnails.length - 1]?.url : null;
      if (typeof url === "string" && /^https?:\/\//.test(url)) captured.thumbnailUrl = url;
    }
  };

  const pageBox: { value: HtmlExtraction | null } = { value: null };
  const pagePlayerPromise: Promise<PlayerResponse | null> = fetchText(canonicalUrl, {
    timeoutMs: Math.min(10_000, Math.max(2000, timeoutMs)),
    maxBytes: 2_500_000,
    headers: { Cookie: CONSENT_COOKIE },
  })
    .then((result) => {
      pageBox.value = extractFromHtml(result.text, result.finalUrl, "");
      const player = parsePlayerResponseFromHtml(result.text);
      capture(player);
      return player;
    })
    .catch(() => null);

  const raceSources = (
    sources: Array<{ player: Promise<PlayerResponse | null>; ua: string }>,
    trackBudgetMs: number,
  ): Promise<TranscriptResult | null> =>
    new Promise((resolve) => {
      if (!sources.length) {
        resolve(null);
        return;
      }
      let pending = sources.length;
      let settled = false;
      for (const source of sources) {
        void (async () => {
          let transcript: TranscriptResult | null = null;
          try {
            const player = await source.player;
            capture(player);
            const tracks = playerTracks(player);
            if (tracks.length) {
              const budget = Math.min(trackBudgetMs, remaining());
              if (budget >= 600) {
                transcript = await transcriptFromTracks(tracks, source.ua, budget);
              }
            }
          } catch {
            transcript = null;
          }
          if (settled) return;
          if (transcript) {
            settled = true;
            resolve(transcript);
            return;
          }
          pending -= 1;
          if (pending === 0) {
            settled = true;
            resolve(null);
          }
        })();
      }
    });

  const clientSource = (client: PlayerClient, budgetMs: number) => ({
    player: fetchPlayer(client, videoId, Math.min(budgetMs, Math.max(1000, remaining()))),
    ua: client.ua,
  });

  const [firstClient, ...otherClients] = PLAYER_CLIENTS;
  const primaryClients = [firstClient, ...otherClients.slice(0, 3)];
  const secondaryClients = otherClients.slice(3);

  // Tier 1: the watch page plus the four most reliable app clients together.
  let transcript = await raceSources(
    [
      { player: pagePlayerPromise, ua: BROWSER_USER_AGENT },
      ...primaryClients.map((client) => clientSource(client, 6000)),
    ],
    6500,
  );

  // Tier 2: the remaining clients, if the first batch came back empty.
  if (!transcript && remaining() > 1500) {
    transcript = await raceSources(
      secondaryClients.map((client) => clientSource(client, Math.min(5000, remaining()))),
      Math.min(6500, remaining()),
    );
  }

  // Fill in any missing details from the watch page (already fetched above).
  if (!captured.title || !captured.description || !captured.thumbnailUrl || !captured.creator) {
    const pagePlayer = await pagePlayerPromise;
    capture(pagePlayer);
  }
  const page = pageBox.value;
  if (page) {
    if (!captured.title && page.title) captured.title = page.title;
    if (!captured.creator && page.creator) captured.creator = page.creator;
    if (!captured.description && page.description) captured.description = page.description;
    if (!captured.thumbnailUrl && page.thumbnailUrl) captured.thumbnailUrl = page.thumbnailUrl;
  }

  return {
    title: captured.title,
    creator: captured.creator,
    description: captured.description,
    thumbnailUrl: captured.thumbnailUrl,
    languageHint: page?.languageHint ?? null,
    transcript,
  };
}

/** Fetches just the caption transcript for a YouTube video, or null. */
export async function fetchYouTubeTranscript(
  videoId: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<TranscriptResult | null> {
  try {
    const content = await fetchYouTubeContent(
      videoId,
      `${YOUTUBE_ORIGIN}/watch?v=${videoId}`,
      timeoutMs,
    );
    return content.transcript;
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

  const oembedPromise = fetchJson<OEmbedResponse>(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
    { timeoutMs: 8_000, maxBytes: 200_000 },
  ).catch(() => null);
  const contentPromise = fetchYouTubeContent(videoId, canonicalUrl).catch(() => null);

  const [oembed, content] = await Promise.all([oembedPromise, contentPromise]);

  const title = normalize(oembed?.data?.title) || content?.title || "";
  const creator = normalize(oembed?.data?.author_name) || content?.creator || null;
  const thumbnailUrl = normalize(oembed?.data?.thumbnail_url) || content?.thumbnailUrl || null;
  const transcript = content?.transcript ?? null;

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
    description: content?.description ?? null,
    thumbnailUrl,
    transcript: transcript?.text ?? null,
    transcriptSource: transcript ? "captions" : null,
    transcriptLanguage: transcript?.language ?? content?.languageHint ?? null,
    languageHint: content?.languageHint ?? null,
    warnings,
  };
}

export { messageFromExtractionError };
