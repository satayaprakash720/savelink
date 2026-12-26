import { assertSafeUrl } from "@/lib/url";

export type FetchFailureKind = "http" | "network" | "timeout" | "too_large" | "content_type" | "redirects";

export class FetchError extends Error {
  kind: FetchFailureKind;
  status?: number;

  constructor(kind: FetchFailureKind, message: string, status?: number) {
    super(message);
    this.name = "FetchError";
    this.kind = kind;
    this.status = status;
  }
}

export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36";

export const CRAWLER_USER_AGENT =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

export type FetchTextOptions = {
  maxBytes?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
  /** "html" requires an HTML-ish content type; "text" accepts text, JSON, XML, VTT. */
  accept?: "html" | "text" | "any";
};

export type FetchTextResult = {
  text: string;
  finalUrl: string;
  contentType: string;
  status: number;
};

const HTML_TYPES = ["text/html", "application/xhtml+xml"];
const TEXT_TYPES = [
  "text/html",
  "application/xhtml+xml",
  "text/plain",
  "application/json",
  "text/vtt",
  "text/xml",
  "application/xml",
  "application/vnd.apple.mpegurl",
];

function decodeBody(buffer: Buffer, contentType: string): string {
  const charsetMatch = contentType.match(/charset\s*=\s*["']?([^;"'\s]+)/i);
  const charset = (charsetMatch?.[1] || "utf-8").trim().toLowerCase();
  try {
    return new TextDecoder(charset, { fatal: false }).decode(buffer);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(buffer);
  }
}

/**
 * Fetches a remote text resource with SSRF protection, manual redirect
 * validation, a response-size cap, and a timeout.
 */
export async function fetchText(url: string, options: FetchTextOptions = {}): Promise<FetchTextResult> {
  const maxBytes = options.maxBytes ?? 2_500_000;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const accept = options.accept ?? "html";
  const maxRedirects = 5;
  let current = url;

  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    // Throws AppError for unsafe/private addresses; callers must not retry those.
    await assertSafeUrl(current);

    let response: Response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9,my;q=0.8",
          ...options.headers,
        },
      });
    } catch (error) {
      const name = (error as Error).name;
      if (name === "TimeoutError" || name === "AbortError") {
        throw new FetchError("timeout", "The website took too long to respond.");
      }
      throw new FetchError("network", "We couldn't reach that website.");
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new FetchError("http", `The website returned an unexpected ${response.status} response.`, response.status);
      }
      if (redirects === maxRedirects) {
        throw new FetchError("redirects", "That link redirects too many times.");
      }
      try {
        // Cancel body so the connection can be reused/closed cleanly.
        await response.body?.cancel();
      } catch {
        // ignore
      }
      current = new URL(location, current).toString();
      continue;
    }

    if (!response.ok) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      throw new FetchError("http", `The website responded with status ${response.status}.`, response.status);
    }

    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const baseType = contentType.split(";")[0].trim();
    if (accept === "html" && !HTML_TYPES.includes(baseType)) {
      throw new FetchError("content_type", "That link is not a web page.");
    }
    if (
      accept === "text" &&
      baseType &&
      !TEXT_TYPES.includes(baseType) &&
      !baseType.startsWith("text/") &&
      !baseType.includes("json")
    ) {
      throw new FetchError("content_type", "That link did not return readable text.");
    }

    const contentLength = Number(response.headers.get("content-length") || "0");
    if (contentLength && contentLength > maxBytes) {
      try {
        await response.body?.cancel();
      } catch {
        // ignore
      }
      throw new FetchError("too_large", "That page is too large to read.");
    }

    const chunks: Buffer[] = [];
    let total = 0;
    if (response.body) {
      const reader = response.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel();
            throw new FetchError("too_large", "That page is too large to read.");
          }
          chunks.push(Buffer.from(value));
        }
      } catch (error) {
        if (error instanceof FetchError) throw error;
        const name = (error as Error).name;
        if (name === "TimeoutError" || name === "AbortError") {
          throw new FetchError("timeout", "The website took too long to respond.");
        }
        throw new FetchError("network", "The connection was interrupted while reading that page.");
      }
    }

    const buffer = Buffer.concat(chunks);
    return {
      text: decodeBody(buffer, contentType),
      finalUrl: current,
      contentType: baseType,
      status: response.status,
    };
  }

  throw new FetchError("redirects", "That link redirects too many times.");
}

/**
 * Follows redirects for short/share links (redd.it, spoti.fi, ...) without
 * downloading the final page body, and returns the resolved URL. If a hop
 * fails or does not redirect, the last known URL is returned so callers can
 * fall back to their normal extraction path.
 */
export async function resolveRedirectUrl(
  url: string,
  options: { timeoutMs?: number; maxRedirects?: number; headers?: Record<string, string> } = {},
): Promise<string> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const maxRedirects = options.maxRedirects ?? 5;
  let current = url;

  for (let redirects = 0; redirects <= maxRedirects; redirects += 1) {
    // Throws AppError for unsafe/private addresses on every hop.
    await assertSafeUrl(current);
    let response: Response;
    try {
      response = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": BROWSER_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,*/*;q=0.8",
          ...options.headers,
        },
      });
    } catch {
      return current;
    }
    try {
      await response.body?.cancel();
    } catch {
      // ignore
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return current;
      current = new URL(location, current).toString();
      continue;
    }
    return current;
  }
  return current;
}

export async function fetchJson<T = unknown>(
  url: string,
  options: Omit<FetchTextOptions, "accept"> = {},
): Promise<{ data: T; finalUrl: string }> {
  const result = await fetchText(url, {
    ...options,
    accept: "text",
    headers: { Accept: "application/json,text/plain,*/*", ...options.headers },
  });
  try {
    return { data: JSON.parse(result.text) as T, finalUrl: result.finalUrl };
  } catch {
    throw new FetchError("content_type", "The response was not valid JSON.");
  }
}
