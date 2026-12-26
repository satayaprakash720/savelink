import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors";
import {
  canonicalizeUrl,
  defaultKindForUrl,
  detectPlatform,
  extractYouTubeId,
  isPrivateIp,
  normalizeUrlInput,
  urlLooksLikeMedia,
  assertSafeUrl,
} from "@/lib/url";

describe("normalizeUrlInput", () => {
  it("adds https to bare domains", () => {
    expect(normalizeUrlInput("example.com/blog")).toBe("https://example.com/blog");
  });

  it("extracts the first URL from share text and strips punctuation", () => {
    expect(normalizeUrlInput("Watch this! https://youtu.be/dQw4w9WgXcQ.")).toBe(
      "https://youtu.be/dQw4w9WgXcQ",
    );
  });

  it("strips fragments and keeps query strings", () => {
    expect(normalizeUrlInput("https://example.com/post?id=42#comments")).toBe(
      "https://example.com/post?id=42",
    );
  });

  it("rejects empty, non-http, credential and malformed links", () => {
    for (const bad of ["", "   ", "javascript:alert(1)", "ftp://example.com/file", "not a link", "https://user:pass@example.com"]) {
      expect(() => normalizeUrlInput(bad)).toThrow(AppError);
    }
  });
});

describe("canonicalizeUrl", () => {
  it("strips tracking params, fragments, www and trailing slashes", () => {
    expect(
      canonicalizeUrl("https://www.Example.com/post/?utm_source=x&id=7&fbclid=abc#top"),
    ).toBe("https://example.com/post?id=7");
  });

  it("sorts query params deterministically", () => {
    expect(canonicalizeUrl("https://example.com/search?b=2&a=1")).toBe(
      "https://example.com/search?a=1&b=2",
    );
  });

  it("canonicalizes YouTube URL shapes to one watch URL", () => {
    const expected = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
    expect(canonicalizeUrl("https://youtu.be/dQw4w9WgXcQ?t=42&si=abc")).toBe(expected);
    expect(canonicalizeUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe(expected);
    expect(canonicalizeUrl("https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share")).toBe(expected);
  });
});

describe("platform detection", () => {
  it("detects supported platforms from hostnames", () => {
    expect(detectPlatform("https://youtu.be/dQw4w9WgXcQ")).toBe("youtube");
    expect(detectPlatform("https://www.tiktok.com/@a/video/123")).toBe("tiktok");
    expect(detectPlatform("https://www.instagram.com/reel/abc/")).toBe("instagram");
    expect(detectPlatform("https://fb.watch/abc/")).toBe("facebook");
    expect(detectPlatform("https://x.com/someone/status/1")).toBe("x");
    expect(detectPlatform("https://twitter.com/someone/status/1")).toBe("x");
    expect(detectPlatform("https://example.org/article")).toBe("website");
  });

  it("detects LinkedIn, Reddit and Spotify hosts including short share links", () => {
    expect(
      detectPlatform(
        "https://www.linkedin.com/posts/microsoft_december-2026-a-helping-hand-activity-7539373865462857728-mQ0N?utm_source=share",
      ),
    ).toBe("linkedin");
    expect(detectPlatform("https://lnkd.in/abc123")).toBe("linkedin");
    expect(
      detectPlatform("https://www.reddit.com/r/programming/comments/1ysxb95/osssecurity_backdoor/"),
    ).toBe("reddit");
    expect(detectPlatform("https://redd.it/abc123")).toBe("reddit");
    expect(detectPlatform("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT?si=abc")).toBe(
      "spotify",
    );
    expect(detectPlatform("https://spotify.link/0Nit3j0suXb")).toBe("spotify");
    expect(detectPlatform("https://spoti.fi/abc123")).toBe("spotify");
  });

  it("strips share tracking from LinkedIn, Spotify and Reddit links", () => {
    expect(
      canonicalizeUrl(
        "https://www.linkedin.com/posts/microsoft_december-2026-a-helping-hand-activity-7539373865462857728-mQ0N/?utm_source=share&utm_medium=member_android",
      ),
    ).toBe(
      "https://linkedin.com/posts/microsoft_december-2026-a-helping-hand-activity-7539373865462857728-mQ0N",
    );
    expect(
      canonicalizeUrl("https://open.spotify.com/intl-de/track/4cOdK2wGLETKBW3PvgPWqT?si=abc&nd=1"),
    ).toBe("https://open.spotify.com/intl-de/track/4cOdK2wGLETKBW3PvgPWqT");
    expect(
      canonicalizeUrl(
        "https://www.reddit.com/r/programming/comments/1ysxb95/osssecurity_backdoor/?utm_source=share&utm_name=web",
      ),
    ).toBe("https://reddit.com/r/programming/comments/1ysxb95/osssecurity_backdoor");
  });

  it("extracts YouTube ids and infers kinds", () => {
    expect(extractYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeId("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(extractYouTubeId("https://www.youtube.com/watch?v=short")).toBeNull();
    expect(defaultKindForUrl("https://youtu.be/dQw4w9WgXcQ")).toBe("video");
    expect(defaultKindForUrl("https://www.instagram.com/reel/abc/")).toBe("video");
    expect(defaultKindForUrl("https://www.tiktok.com/@a/video/123")).toBe("video");
    expect(defaultKindForUrl("https://www.facebook.com/watch/?v=1")).toBe("video");
    expect(defaultKindForUrl("https://example.com/clip.mp4")).toBe("video");
    expect(defaultKindForUrl("https://example.com/article")).toBe("page");
  });
});

describe("private address protection", () => {
  it("classifies private and public IPs", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.1.1", "0.0.0.0", "::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"]) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });

  it("blocks localhost and private hosts unless explicitly allowed", async () => {
    delete process.env.ALLOW_PRIVATE_URLS;
    await expect(assertSafeUrl("http://localhost:3000/x")).rejects.toThrow(/private or local/i);
    await expect(assertSafeUrl("http://127.0.0.1/x")).rejects.toThrow(/private or local/i);
    await expect(assertSafeUrl("http://[::1]/x")).rejects.toThrow(/private or local/i);
    await expect(assertSafeUrl("http://192.168.1.20/admin")).rejects.toThrow(/private or local/i);
    await expect(assertSafeUrl("http://printer.local/")).rejects.toThrow(/private or local/i);

    process.env.ALLOW_PRIVATE_URLS = "true";
    await expect(assertSafeUrl("http://127.0.0.1:9/x")).resolves.toBeUndefined();
    delete process.env.ALLOW_PRIVATE_URLS;
  });

  it("detects media URLs by extension", () => {
    expect(urlLooksLikeMedia("https://example.com/video.mp4")).toBe(true);
    expect(urlLooksLikeMedia("https://example.com/audio.mp3?token=1")).toBe(true);
    expect(urlLooksLikeMedia("https://example.com/article")).toBe(false);
  });
});
