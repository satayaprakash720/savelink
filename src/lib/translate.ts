import https from "node:https";

export type TranslateTarget = "en" | "my";

/**
 * Translates text into a target language. Returns null when translation is
 * unavailable so callers can fall back to the original text.
 */
export type TranslateFn = (
  text: string,
  target: TranslateTarget,
  source?: string,
) => Promise<string | null>;

const TRANSLATE_HOSTS = ["translate.googleapis.com", "translate.google.com"];
const MAX_CHUNK_CHARS = 4200;
const MAX_CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 15_000;
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

/** Translation is on by default; set TRANSLATION_ENABLED=false to turn it off. */
export function isTranslationConfigured(): boolean {
  if (process.env.TRANSLATION_ENABLED === "false") return false;
  if (process.env.NODE_ENV === "test") return false;
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Splits long text into chunks that fit the public translate endpoint while
 * preferring paragraph, sentence and word boundaries over mid-word cuts.
 */
export function splitTranslationChunks(text: string, maxChars = MAX_CHUNK_CHARS): string[] {
  const cleaned = text.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
  if (!cleaned) return [];
  const chunks: string[] = [];
  let rest = cleaned;

  while (rest.length > maxChars) {
    const window = rest.slice(0, maxChars);
    let cut = -1;
    const floor = Math.floor(maxChars * 0.4);
    for (let index = window.length - 1; index >= floor; index -= 1) {
      const char = window[index];
      const isSentenceEnd =
        (char === "." || char === "?" || char === "!" || char === "।") &&
        (index + 1 >= window.length || /\s/.test(window[index + 1]));
      if (char === "\n" || isSentenceEnd) {
        cut = index + 1;
        break;
      }
    }
    if (cut < 0) {
      const space = window.lastIndexOf(" ");
      cut = space > maxChars * 0.3 ? space : maxChars;
    }
    const chunk = rest.slice(0, cut).trim();
    if (chunk) chunks.push(chunk);
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

type RawResponse = { status: number; body: string };

function postToHost(
  host: string,
  text: string,
  source: string,
  target: TranslateTarget,
): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const body = `client=gtx&sl=${encodeURIComponent(source)}&tl=${encodeURIComponent(
      target,
    )}&dt=t&q=${encodeURIComponent(text)}`;
    const request = https.request(
      {
        hostname: host,
        path: "/translate_a/single",
        method: "POST",
        headers: {
          "User-Agent": USER_AGENT,
          "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
          "Content-Length": Buffer.byteLength(body),
          Accept: "*/*",
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: REQUEST_TIMEOUT_MS,
      },
      (response) => {
        let data = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          data += chunk;
        });
        response.on("end", () => resolve({ status: response.statusCode ?? 0, body: data }));
      },
    );
    request.on("error", reject);
    request.on("timeout", () => request.destroy(new Error("Translation request timed out")));
    request.write(body);
    request.end();
  });
}

function parseTranslatedBody(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (!Array.isArray(parsed) || !Array.isArray(parsed[0])) return null;
    let output = "";
    for (const segment of parsed[0] as unknown[]) {
      if (Array.isArray(segment) && typeof segment[0] === "string") {
        output += segment[0];
      }
    }
    const cleaned = output.replace(/\u00a0/g, " ").trim();
    return cleaned || null;
  } catch {
    return null;
  }
}

async function translateChunk(
  text: string,
  source: string,
  target: TranslateTarget,
): Promise<string | null> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const host = TRANSLATE_HOSTS[attempt % TRANSLATE_HOSTS.length];
    try {
      const response = await postToHost(host, text, source, target);
      if (response.status === 200) {
        const translated = parseTranslatedBody(response.body);
        if (translated) return translated;
      }
      // A 4xx (other than rate limiting) will not get better by retrying.
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        return null;
      }
    } catch {
      // Network errors and timeouts move on to the next attempt.
    }
    if (attempt < MAX_ATTEMPTS - 1) {
      await delay(350 * (attempt + 1) + Math.floor(Math.random() * 150));
    }
  }
  return null;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => run()));
  return results;
}

/**
 * Translates text using the public Google translate endpoint. Returns null
 * instead of throwing when any chunk cannot be translated, so a partial or
 * broken translation is never stored as if it were complete.
 */
export async function translateText(
  text: string,
  target: TranslateTarget,
  source = "auto",
): Promise<string | null> {
  const cleaned = text.replace(/\u00a0/g, " ").trim();
  if (!cleaned) return null;
  if (source && source === target) return cleaned;

  const chunks = splitTranslationChunks(cleaned);
  if (!chunks.length) return null;
  const sourceCode = source || "auto";

  const translated = await mapWithConcurrency(chunks, MAX_CONCURRENCY, async (chunk) => {
    const result = await translateChunk(chunk, sourceCode, target);
    if (result) await delay(120);
    return result;
  });
  if (translated.some((chunk) => !chunk)) return null;
  return translated
    .join(" ")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Translates a short list of lines (summary sentences, key points, steps).
 * Prefers one newline-packed request and falls back to translating each line
 * separately if the response does not keep the line count.
 */
export async function translateLines(
  lines: string[],
  target: TranslateTarget,
  source = "auto",
  translate: TranslateFn = translateText,
): Promise<string[] | null> {
  const cleaned = lines.map((line) => line.replace(/\s+/g, " ").trim());
  const present = cleaned.filter(Boolean);
  if (!present.length) return [];
  const packed = cleaned.join("\n");
  if (packed.length <= MAX_CHUNK_CHARS) {
    const output = await translate(packed, target, source);
    if (output) {
      const parts = output
        .split(/\r?\n+/)
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length === present.length) {
        let cursor = 0;
        return cleaned.map((line) => (line ? parts[cursor++] : ""));
      }
    }
  }
  const separate = await mapWithConcurrency(cleaned, MAX_CONCURRENCY, async (line) => {
    if (!line) return "";
    return (await translate(line, target, source)) ?? null;
  });
  if (separate.some((line) => line === null)) return null;
  return separate as string[];
}
