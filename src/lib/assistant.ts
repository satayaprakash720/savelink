import * as cheerio from "cheerio";
import { cleanLearningTopic, formatTopicLabel } from "@/lib/coach";
import { BROWSER_USER_AGENT, fetchText } from "@/lib/extract/fetch";
import { lexicalScore, tokenizeQuery } from "@/lib/search";
import type { Item, WebPick } from "@/lib/types";

export type AssistantIntent =
  | "greeting"
  | "help"
  | "discover"
  | "summarize"
  | "ask"
  | "learn"
  | "search";

export type LocalAssistantResult = {
  reply: string;
  items: Item[];
  suggestions: string[];
  intent: AssistantIntent;
  topic: string;
};

const GREETING_RE = /^(?:hi|hello|hey|yo|hiya|mingalaba|မင်္ဂလာပါ)(?:\s+(?:there|nest|ai|bot))?[\s!.?]*$/i;

const HELP_RE =
  /^(?:how\s+(?:do|can|should|would|might)\s+(?:i|we|you|one)\b|how\s+to\b|what\s+can\s+you\s+do\b|what\s+is\s+(?:savelink|linknest|recall|this\s+app)\b|help\b|can\s+you\s+help\b|where\s+(?:do|can)\s+i\s+(?:save|add|install|change|join|create|upload|paste)\b|is\s+there\s+a\s+way\s+to\b)/i;

const DISCOVER_RE =
  /\b(?:premium|extra\s+(?:content|picks?|links?|videos?|resources?)|more\s+like|similar\s+to|recommend|suggest\s+(?:me|some|a|what)|discover|explore\s+(?:more|new)|what\s+should\s+i\s+(?:watch|read|see|learn|save|check)|find\s+more|anything\s+else|search\s+(?:the\s+)?web|look\s+(?:it\s+)?up\s+online|find\s+(?:it\s+)?online)\b/i;

const SUMMARIZE_RE =
  /\b(?:summari[sz]e|summari[sz]ing|summary\s+of|recap|tl;?dr|what(?:'s|\s+is|\s+was)\s+.+\s+about|explain)\b/i;

const SAVE_COMMAND_RE = /\b(?:save|add|keep|bookmark|remember|store)\b/i;

/**
 * Learning / knowledge-improvement requests ("I want to improve my knowledge in
 * UI design", "help me get better at typography", "review my notes on …").
 * Checked before the broad help/discover rules so coaching requests route to
 * the knowledge check-in instead of generic search or help.
 */
const LEARN_RE = new RegExp(
  [
    "\\b(?:want|need|would\\s+like|'d\\s+like|hope|plan|trying|try)\\s+to\\s+(?:improve|learn|study|master|understand|practice|practise|develop|build|grow|strengthen|deepen|level\\s+up|get\\s+better)\\b",
    "\\b(?:improve|improving|grow|growing|build|building|develop|developing|strengthen|deepen|level\\s+up|brush\\s+up)\\b[^?.!]{0,60}\\b(?:knowledge|skills?|understanding|expertise|learning|practice)\\b",
    "\\bget\\s+better\\s+at\\b",
    "\\b(?:help|teach|coach|guide|mentor)\\s+me\\s+(?:to\\s+|with\\s+|in\\s+|on\\s+|about\\s+)?(?:improve|learn|study|master|practice|get\\s+better|level\\s+up|build|develop|grow|my\\s+(?:knowledge|skills?|learning))\\b",
    "^\\s*(?:please\\s+)?(?:teach|coach|mentor)\\s+me\\b",
    "\\b(?:analy[sz]e|review|audit|assess|evaluate|check)\\s+my\\s+(?:knowledge|notes?|skills?|understanding|learning|progress|study|preparation)\\b",
    "\\b(?:feedback|advice)\\s+(?:on|for|about)\\s+my\\b",
    "\\bwhat\\s+should\\s+i\\s+(?:learn|study|practice)\\b",
    "\\bhow\\s+(?:can|do|should|could)\\s+i\\s+(?:improve|get\\s+better|level\\s+up|learn\\s+more|learn|study|master|deepen|strengthen|build\\s+my)\\b",
    "\\b(?:learning\\s+(?:path|plan|roadmap)|study\\s+plan|roadmap\\s+(?:for|to)|how\\s+to\\s+(?:learn|study|master|get\\s+better\\s+at))\\b",
  ].join("|"),
  "i",
);

/** Messages that point at an uploaded document or saved file-like reference. */
const ASK_FILE_RE =
  /\b(?:pdf|pdfs|file|files|document|documents|doc|docs|attachment|attachments|upload|uploads|uploaded|spreadsheet|spreadsheets|transcript\s+file)\b/i;

/** Messages phrased as a question rather than a search or command. */
const ASK_QUESTION_RE =
  /^(?:what|why|how|when|where|who|whom|which|whose|is|are|was|were|do|does|did|can|could|should|would|will|has|have|had|tell\s+me|describe|compare|according\s+to|based\s+on)\b/i;

const TOPIC_FILLER_WORDS = new Set([
  "a", "an", "the", "my", "me", "please", "and", "or", "of", "for", "to", "in", "on", "about",
  "video", "videos", "link", "links", "article", "articles", "post", "posts", "page", "pages",
  "reel", "reels", "clip", "clips", "content", "stuff", "thing", "things", "saved", "save",
  "library", "next", "new", "more", "like", "find", "search", "show", "get", "give", "list",
  "premium", "extra", "pick", "picks", "recommend", "suggest", "discover", "explore", "watch",
  "read", "see", "learn", "check", "online", "internet", "summarize", "summarise", "recap",
  "explain", "know", "have", "want", "need", "any", "some", "it", "this", "that", "them", "these",
  "those", "i", "we", "you", "your", "our", "latest", "recent", "top", "best", "related", "similar",
  // Learning-request phrasing (kept out of the topic itself).
  "improve", "improving", "improvement", "knowledge", "skill", "skills", "better",
  "studying", "master", "mastering", "understanding", "expertise", "growing", "strengthen",
  "deepening", "deepen", "feedback", "advice", "analyze", "analyse", "audit", "assess",
  "evaluate", "progress", "roadmap", "level", "about", "understand",
]);

const TOPIC_PREFIXES: RegExp[] = [
  /^(?:hey|hi|hello|ok|okay|please|nest|ai|assistant)[,\s]+/i,
  /^(?:can|could|would|will)\s+you\s+(?:please\s+)?/i,
  /^(?:please\s+)?(?:help\s+me\s+)?/i,
  /^(?:teach|coach|guide|mentor)\s+me\s+(?:about\s+|in\s+|on\s+|to\s+)?/i,
  /^(?:analy[sz]e|review|audit|assess|evaluate|check)\s+(?:my|the)\s+(?:notes?|knowledge|skills?|understanding|learning|progress)\s*(?:on|about|in|for|of)?\s*/i,
  /^(?:feedback|advice)\s+(?:on|for|about)\s+(?:my\s+)?(?:notes?\s+on\s+)?/i,
  /^(?:search|look)\s+(?:the\s+)?web\s+(?:for\s+)?/i,
  /^(?:build|create|make|write|plan|give\s+me|show\s+me)\s+(?:me\s+)?(?:a\s+|an\s+|my\s+)?(?:(?:learning|study|practice)\s+(?:path|plan|roadmap)|path|plan|roadmap)\s+(?:for|to|on|about|in)?\s*/i,
  /^(?:a\s+)?(?:learning|study|practice)\s+(?:path|plan|roadmap)\s+(?:for|to|on|about|in)?\s*/i,
  /^(?:find|search|look(?:ing)?)\s+(?:for\s+|up\s+|online\s+)?/i,
  /^(?:show|give|get|list|pull)\s+me\s+/i,
  /^(?:i\s+(?:want|need|would\s+like)\s+(?:to\s+(?:find|see|watch|read|learn\s+about|know\s+about)\s+)?)/i,
  /^(?:what\s+did\s+i\s+save|what\s+do\s+i\s+have|what\s+do\s+i\s+know|do\s+i\s+have\s+any|any)\s+(?:saved\s+)?(?:about|on|for)?\s*/i,
  /^(?:what(?:'s|\s+is|\s+was)|explain|summari[sz]e|summari[sz]ing|recap|tl;?dr(?:\s+of)?)\s+/i,
  /^(?:premium|extra)\s+(?:content|picks?|links?|videos?|resources?|stuff)(?:\s+(?:about|on|for|like))?[:\s-]*/i,
  /^(?:recommend|suggest|discover|explore|find\s+more\s+(?:about|on|like)?|more\s+like|similar\s+to|anything\s+else\s+(?:about|on|like)?|anything\s+about|something\s+about|search\s+the\s+web\s+for|find\s+online)\s*/i,
  /^(?:what\s+should\s+i\s+(?:watch|read|see|learn|save|check)(?:\s+next)?)\s*/i,
  /^(?:my|the|a|an|some|any)\s+/i,
];

function collapse(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function detectIntent(message: string): AssistantIntent {
  const text = collapse(message);
  if (!text) return "search";
  if (GREETING_RE.test(text) && text.split(/\s+/).length <= 5) return "greeting";
  if (LEARN_RE.test(text)) return "learn";
  if (HELP_RE.test(text)) return "help";
  if (DISCOVER_RE.test(text)) return "discover";
  // Questions about "my PDF/document" still route as grounded questions over
  // the user's saved links, even when they start with "summarize".
  if (ASK_FILE_RE.test(text) && !SAVE_COMMAND_RE.test(text)) return "ask";
  if (SUMMARIZE_RE.test(text)) return "summarize";
  if (ASK_QUESTION_RE.test(text) || /\?\s*$/.test(text)) return "ask";
  return "search";
}

/** Pulls the meaningful subject out of a natural chat request. */
export function extractTopic(message: string): string {
  let text = collapse(message).replace(/[?!.,;:]+$/g, "").trim();
  if (!text) return "";
  for (const pattern of TOPIC_PREFIXES) {
    text = text.replace(pattern, "").trim();
  }
  const tokens = tokenizeQuery(text).filter((token) => !TOPIC_FILLER_WORDS.has(token));
  return tokens.join(" ").slice(0, 120);
}

export function rankItemsByTopic(items: Item[], topic: string): Item[] {
  if (!topic.trim()) return [];
  return items
    .map((item) => ({ item, score: lexicalScore(item, topic).score }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.item.createdAt.localeCompare(a.item.createdAt);
    })
    .map((entry) => entry.item);
}

function clipSuggestion(value: string, max = 44): string {
  const clean = collapse(value);
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function uniqueSuggestions(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const clean = clipSuggestion(value);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 3) break;
  }
  return result;
}

function replyForHelp(message: string): LocalAssistantResult {
  const lower = message.toLowerCase();
  let reply: string;
  if (/transcript|audio|caption|record/.test(lower)) {
    reply =
      "Open a video and paste its transcript or upload audio (up to 25 MB). SaveLink then finishes the summary and makes it searchable.";
  } else if (/upload|file|pdf|document|attachment/.test(lower)) {
    reply =
      "File uploads and file sharing aren't available. You can save any link on Home or type “save https://…” here.";
  } else if (/recall|flash\s?card|remember|memor/.test(lower)) {
    reply =
      "Open Recall from the sidebar or bottom nav. Reveal each card, then pick Again or Got it. Keys: Space reveals, A = again, G = got it.";
  } else if (/recap|long\s+video|summari[sz]e/.test(lower)) {
    reply =
      "Open a video with a transcript and use “Too long to watch?” → Summarize video. Pick Short for 3 points or Detailed for 5.";
  } else if (/group|share|invite|friend/.test(lower)) {
    reply =
      "Open Groups, create one, then share its invite code. Members can add links and see shared summaries; only the adder or owner can edit.";
  } else if (/install|offline|pwa|\bapp\b|phone/.test(lower)) {
    reply =
      "SaveLink is a PWA. Use your browser menu (Install app / Add to Home Screen), then open it like a normal app.";
  } else if (/search|find|library|save|add|link|bookmark/.test(lower)) {
    reply =
      "Paste a link on Home and press Save & summarize. I can also save one here: “save https://…” — then find it with “find my …”.";
  } else {
    reply =
      "I can search your saved links, summarize one, save a URL, or suggest premium picks. Ask in your own words.";
  }
  return {
    reply,
    items: [],
    suggestions: uniqueSuggestions([
      "What should I watch next?",
      "Premium picks for focus",
      "How do I use Recall?",
    ]),
    intent: "help",
    topic: "",
  };
}

/** Deterministic assistant replies that work with no AI key and no network. */
export function localAssistantReply(message: string, items: Item[]): LocalAssistantResult {
  const text = collapse(message);
  const intent = detectIntent(text);
  const topic = extractTopic(text);

  if (intent === "greeting") {
    return {
      reply: "Hi — I'm Nest. I can find saved links, recap a video, or suggest what to watch next.",
      items: [],
      suggestions: uniqueSuggestions([
        "What should I watch next?",
        "Find my focus video",
        "Premium picks for focus",
      ]),
      intent,
      topic: "",
    };
  }

  if (intent === "help") return replyForHelp(text);

  if (intent === "learn") {
    // The chat route builds the structured learning plan asynchronously; this
    // keeps the sync fallback honest.
    const learnTopic = cleanLearningTopic(topic);
    const learnLabel = learnTopic ? formatTopicLabel(learnTopic) : "";
    return {
      reply: learnTopic
        ? `Let me check what your saved links and notes already cover about ${learnLabel}.`
        : "Tell me the subject you want to improve — for example, “I want to improve my knowledge in UI design”.",
      items: [],
      suggestions: uniqueSuggestions(
        learnTopic
          ? [`Find ${learnLabel} in my library`, `Premium picks: ${learnLabel}`, "What should I watch next?"]
          : [
              "I want to improve my knowledge in UI design",
              "Help me learn web development",
              "What should I learn next about data science?",
            ],
      ),
      intent,
      topic: learnTopic,
    };
  }

  if (intent === "discover") {
    const matches = topic ? rankItemsByTopic(items, topic) : [];
    const pool = matches.length
      ? matches
      : [...items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const chosen = pool.slice(0, 3);
    let reply: string;
    if (!items.length) {
      reply = topic
        ? `Your library is empty. Save a link first and I'll find premium picks for “${topic}”.`
        : "Your library is empty. Save a link first and I'll pick the best ones for you.";
    } else if (topic && matches.length) {
      reply = `Premium picks for “${topic}” from your library.`;
    } else if (topic) {
      reply = `No saved matches for “${topic}” yet — here are your latest saves.`;
    } else {
      reply = "Premium picks from your library — start with these.";
    }
    return {
      reply,
      items: chosen,
      suggestions: uniqueSuggestions(
        topic
          ? [`More like ${topic}`, `Summarize ${topic}`, `Find ${topic}`]
          : ["What should I watch next?", "Premium picks for focus", "Find a study video"],
      ),
      intent,
      topic,
    };
  }

  if (intent === "summarize") {
    let target: Item | undefined;
    if (topic) {
      target = rankItemsByTopic(items, topic)[0];
    } else if (/\bvideo\b/i.test(text)) {
      target =
        items.find((item) => item.kind === "video" && Boolean(item.summary)) ??
        items.find((item) => item.kind === "video");
    } else if (/\b(?:this|it|latest|last|recent)\b/i.test(text)) {
      target = items.find((item) => Boolean(item.summary)) ?? items[0];
    } else {
      target = items.find((item) => Boolean(item.summary)) ?? items[0];
    }

    if (!target) {
      return {
        reply: topic
          ? `Nothing saved about “${topic}” yet. Save it first and I'll summarize it.`
          : "Nothing saved yet. Save a link or paste a URL here and I'll summarize it.",
        items: [],
        suggestions: uniqueSuggestions(
          topic
            ? [`Premium picks: ${topic}`, "How do I save a link?", "What should I watch next?"]
            : ["How do I save a link?", "What should I watch next?", "What is Recall?"],
        ),
        intent,
        topic,
      };
    }

    const keyPoint = target.keyPoints[0] ? ` Key point: ${target.keyPoints[0]}` : "";
    const reply = target.summary
      ? `${target.summary}${keyPoint}`.slice(0, 700)
      : `No summary yet for “${target.title}”. Open it to add a transcript or refresh analysis.`;
    const label = topic || target.keywords[0] || "this";
    return {
      reply,
      items: [target],
      suggestions: uniqueSuggestions([
        `Premium picks: ${label}`,
        "What should I watch next?",
        "More like this",
      ]),
      intent,
      topic,
    };
  }

  if (intent === "ask") {
    // Real retrieval happens in the chat route; this keeps the sync fallback
    // honest.
    return {
      reply:
        "Ask me about your saved links and videos — I'll quote the passages that match.",
      items: [],
      suggestions: uniqueSuggestions([
        "What should I watch next?",
        "Find my focus video",
        "Premium picks for focus",
      ]),
      intent,
      topic,
    };
  }

  // Search / default
  if (!items.length) {
    return {
      reply: "Your library is empty. Save a link and I'll help you find it, recap it, or pick what to watch next.",
      items: [],
      suggestions: uniqueSuggestions([
        "How do I save a link?",
        "What is Recall?",
        "What should I watch next?",
      ]),
      intent: "search",
      topic,
    };
  }

  if (!topic) {
    return {
      reply: "Here are your latest saves.",
      items: items.slice(0, 3),
      suggestions: uniqueSuggestions([
        "What should I watch next?",
        "Premium picks for focus",
        "Find a study video",
      ]),
      intent: "search",
      topic,
    };
  }

  const matches = rankItemsByTopic(items, topic);
  if (!matches.length) {
    return {
      reply: `Nothing saved about “${topic}” yet.`,
      items: [],
      suggestions: uniqueSuggestions([
        `Premium picks: ${topic}`,
        "What should I watch next?",
        "How do I save a link?",
      ]),
      intent: "search",
      topic,
    };
  }

  return {
    reply: `Found ${matches.length === 1 ? "1 saved link" : `${matches.length} saved links`} for “${topic}”.`,
    items: matches.slice(0, 4),
    suggestions: uniqueSuggestions([
      `Premium picks: ${topic}`,
      `Summarize ${topic}`,
      "More like this",
    ]),
    intent: "search",
    topic,
  };
}

/** Extracts a URL the user wants saved from chat text. */
export function extractUrlFromMessage(message: string): string | null {
  const text = message.trim();
  const direct = text.match(/https?:\/\/[^\s<>"']+/i);
  if (direct) return direct[0].replace(/[),.;!?]+$/g, "");
  if (SAVE_COMMAND_RE.test(text)) {
    const bare = text.match(
      /(?:^|\s)((?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+(?:\/[^\s<>"']*)?)/i,
    );
    if (bare) return bare[1].replace(/[),.;!?]+$/g, "");
  }
  return null;
}

export function isSaveRequest(message: string, url: string | null): boolean {
  if (!url) return false;
  const trimmed = message.trim();
  if (trimmed === url || trimmed === `https://${url}`) return true;
  return SAVE_COMMAND_RE.test(trimmed);
}

export function isWebSearchEnabled(): boolean {
  return process.env.ASSISTANT_WEB_SEARCH !== "false";
}

/**
 * Google Programmable Search (Custom Search JSON API) is only used when the
 * operator explicitly configures both a key and a search engine id. Without
 * them Nest falls back to public DuckDuckGo HTML results.
 */
export function googleSearchCredentials(): { key: string; cx: string } | null {
  const key = (process.env.GOOGLE_SEARCH_API_KEY ?? "").trim();
  const cx = (process.env.GOOGLE_SEARCH_CX ?? process.env.GOOGLE_CSE_ID ?? "").trim();
  return key && cx ? { key, cx } : null;
}

export function isGoogleSearchConfigured(): boolean {
  return googleSearchCredentials() !== null;
}

/** Resolves DuckDuckGo redirect links into their real destination. */
export function decodeDuckDuckGoHref(href: string): string | null {
  if (!href) return null;
  let value = href.trim();
  if (value.startsWith("//")) value = `https:${value}`;
  try {
    const url = new URL(value, "https://duckduckgo.com");
    if (/(^|\.)duckduckgo\.com$/i.test(url.hostname) && url.pathname.startsWith("/l/")) {
      const target = url.searchParams.get("uddg");
      return target ? decodeDuckDuckGoHref(target) : null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (/(^|\.)duckduckgo\.com$/i.test(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function parseDuckDuckGoHtml(html: string, limit = 4): WebPick[] {
  const $ = cheerio.load(html);
  const picks: WebPick[] = [];
  const seen = new Set<string>();
  for (const element of $(".result").toArray()) {
    if (picks.length >= limit) break;
    const node = $(element);
    if (node.hasClass("result--ad")) continue;
    if (/^ad$/i.test(collapse(node.find(".result__badge").first().text()))) continue;
    const link = node.find("a.result__a").first();
    const url = decodeDuckDuckGoHref(link.attr("href") ?? "");
    const title = collapse(link.text());
    if (!url || !title) continue;
    const key = url.replace(/\/$/, "");
    if (seen.has(key)) continue;
    let domain = "";
    try {
      domain = new URL(url).hostname.replace(/^www\./, "");
    } catch {
      continue;
    }
    seen.add(key);
    picks.push({
      title: title.slice(0, 140),
      url,
      snippet: collapse(node.find(".result__snippet").first().text()).slice(0, 240),
      domain,
    });
  }
  return picks;
}

/** Parses a Google Custom Search JSON response into WebPicks. */
export function parseGoogleCustomSearch(payload: unknown, limit = 4): WebPick[] {
  if (!payload || typeof payload !== "object") return [];
  const items = (payload as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const picks: WebPick[] = [];
  const seen = new Set<string>();
  for (const entry of items) {
    if (picks.length >= limit) break;
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const title = collapse(typeof record.title === "string" ? record.title : "");
    const link = typeof record.link === "string" ? record.link.trim() : "";
    const snippet = collapse(typeof record.snippet === "string" ? record.snippet : "").slice(0, 240);
    if (!title || !link) continue;
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      continue;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") continue;
    const normalized = url.toString().replace(/\/$/, "");
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    picks.push({
      title: title.slice(0, 140),
      url: url.toString(),
      snippet,
      domain: url.hostname.replace(/^www\./, ""),
    });
  }
  return picks;
}

export type WebSearchResult = {
  picks: WebPick[];
  provider: "google" | "duckduckgo" | "none";
};

async function searchGoogle(query: string, limit: number): Promise<WebPick[]> {
  const credentials = googleSearchCredentials();
  if (!credentials) return [];
  const num = Math.min(Math.max(limit, 1), 10);
  const url = new URL("https://www.googleapis.com/customsearch/v1");
  url.searchParams.set("key", credentials.key);
  url.searchParams.set("cx", credentials.cx);
  url.searchParams.set("num", String(num));
  url.searchParams.set("q", query);
  const page = await fetchText(url.toString(), {
    timeoutMs: 6_000,
    maxBytes: 600_000,
    accept: "text",
    headers: { Accept: "application/json" },
  });
  return parseGoogleCustomSearch(JSON.parse(page.text), limit);
}

async function searchDuckDuckGo(query: string, limit: number): Promise<WebPick[]> {
  const page = await fetchText(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    timeoutMs: 6_000,
    maxBytes: 900_000,
    headers: {
      "User-Agent": BROWSER_USER_AGENT,
      Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
    },
  });
  return parseDuckDuckGoHtml(page.text, limit);
}

/**
 * Best-effort web lookup for extra ("premium"/learning) picks. Never throws.
 * Uses Google only when configured and allowed, otherwise public DuckDuckGo.
 */
export async function searchWebDetailed(query: string, limit = 4): Promise<WebSearchResult> {
  const q = collapse(query).slice(0, 200);
  if (!q || !isWebSearchEnabled()) return { picks: [], provider: "none" };

  if (isGoogleSearchConfigured()) {
    try {
      const picks = await searchGoogle(q, limit);
      if (picks.length > 0) return { picks, provider: "google" };
    } catch (error) {
      console.warn("[assistant] Google search unavailable, trying public search:", (error as Error).message);
    }
  }

  try {
    const picks = await searchDuckDuckGo(q, limit);
    return picks.length > 0 ? { picks, provider: "duckduckgo" } : { picks: [], provider: "none" };
  } catch (error) {
    console.warn("[assistant] Web search unavailable:", (error as Error).message);
    return { picks: [], provider: "none" };
  }
}

/** Best-effort web lookup for extra ("premium") picks. Never throws. */
export async function searchWeb(query: string, limit = 4): Promise<WebPick[]> {
  const result = await searchWebDetailed(query, limit);
  return result.picks;
}

export function buildAssistantCatalog(items: Item[]) {
  return items.slice(0, 60).map((item) => ({
    id: item.id,
    title: item.title,
    kind: item.kind,
    platform: item.platform,
    summary: collapse(item.summary ?? item.description ?? "").slice(0, 220),
    keywords: item.keywords.slice(0, 6),
  }));
}
