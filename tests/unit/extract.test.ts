import { describe, expect, it } from "vitest";
import { extractFromHtml } from "@/lib/extract/html";
import { extractSharedUrl } from "@/lib/share";
import { cosineSimilarity, lexicalScore, tokenizeQuery } from "@/lib/search";
import { getYouTubeEmbedUrl, getYouTubeVideoId } from "@/lib/embed";
import type { Item } from "@/lib/types";

const SAMPLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <title>Fallback Title | Site</title>
  <meta property="og:title" content="Deep Work: How Focus Builds Better Results">
  <meta property="og:description" content="A practical guide to deep work and finishing meaningful work faster.">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="Focus Notes">
  <meta property="og:image" content="/images/deep-work.jpg">
  <meta name="author" content="Maya Lin">
  <meta name="description" content="Duplicate meta description">
  <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"Article","headline":"Deep Work","author":{"@type":"Person","name":"Maya Lin"},"datePublished":"2026-01-15"}
  </script>
</head>
<body>
  <nav>Home About Contact</nav>
  <article>
    <h1>Deep Work: How Focus Builds Better Results</h1>
    <p>Deep work is the ability to focus without distraction on a cognitively demanding task.</p>
    <p>When you switch between apps every few minutes, part of your attention stays stuck on the previous task.</p>
    <div class="newsletter">Subscribe to our newsletter for more tips and updates every week!</div>
    <div class="sidebar">Related articles you might also like to read next time.</div>
    <p>Block a ninety minute window with no messages, no social feeds, and no meetings.</p>
    <p>End each focus session with a short review of what you finished.</p>
  </article>
  <footer>Copyright 2026 Focus Notes. All rights reserved.</footer>
</body>
</html>`;

describe("extractFromHtml", () => {
  it("reads Open Graph metadata, resolves images and extracts readable content", () => {
    const result = extractFromHtml(SAMPLE_HTML, "https://example.com/posts/deep-work", "Fallback");
    expect(result.title).toBe("Deep Work: How Focus Builds Better Results");
    expect(result.creator).toBe("Maya Lin");
    expect(result.description).toContain("A practical guide to deep work");
    expect(result.thumbnailUrl).toBe("https://example.com/images/deep-work.jpg");
    expect(result.siteName).toBe("Focus Notes");
    expect(result.kind).toBe("article");
    expect(result.languageHint).toBe("en");
    expect(result.contentText).toContain("Deep work is the ability to focus");
    expect(result.contentText).toContain("ninety minute window");
    expect(result.contentText).not.toContain("Subscribe to our newsletter");
    expect(result.contentText).not.toContain("Related articles");
  });

  it("handles a video fixture, Tibetan-like missing metadata and XSS-ish input", () => {
    const video = extractFromHtml(
      `<html><head><meta property="og:type" content="video.other"><meta property="og:title" content="Sourdough &amp; You"><meta property="og:video" content="https://example.com/v.mp4"></head><body><p>Short.</p></body></html>`,
      "https://example.com/v",
      "Fallback title",
    );
    expect(video.kind).toBe("video");
    expect(video.title).toBe("Sourdough & You");

    const sparse = extractFromHtml("<html><body><p>Hi</p></body></html>", "https://example.com", "My fallback");
    expect(sparse.title).toBe("My fallback");
    expect(sparse.description).toBeNull();
  });

  it("keeps Myanmar text and language hint", () => {
    const myanmar = `<html lang="my"><head><meta property="og:title" content="စာအုပ်ဖတ်ခြင်း"><meta property="og:description" content="နေ့စဉ် စာအုပ် ဖတ်ခြင်းက ဗဟုသုတ တိုးစေသည်။"></head><body><article><p>စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတနှင့် အတွေးအခေါ်ကို တိုးပွားစေသော အလေ့အကျင့်ဖြစ်သည်။</p><p>တစ်နေ့လျှင် မိနစ်နှစ်ဆယ်ခန့် စာအုပ်ဖတ်ပါ။ ဖတ်ပြီးသောအခါ အချက်သုံးချက်ကို မှတ်တမ်းတင်ပါ။</p></article></body></html>`;
    const result = extractFromHtml(myanmar, "https://example.com/mm", "");
    expect(result.title).toBe("စာအုပ်ဖတ်ခြင်း");
    expect(result.languageHint).toBe("my");
    expect(result.contentText).toContain("စာအုပ်ဖတ်ခြင်းသည်");
  });
});

describe("share payload extraction", () => {
  it("finds a URL in shared text or a bare domain", () => {
    expect(extractSharedUrl({ text: "Great video https://youtu.be/dQw4w9WgXcQ!" })).toBe(
      "https://youtu.be/dQw4w9WgXcQ",
    );
    expect(extractSharedUrl({ url: "https://example.com/a" })).toBe("https://example.com/a");
    expect(extractSharedUrl({ text: "example.com/article" })).toBe("https://example.com/article");
    expect(extractSharedUrl({ text: "no link here at all" })).toBe("");
    expect(extractSharedUrl({})).toBe("");
  });
});

describe("search helpers", () => {
  const baseItem: Item = {
    id: "item-1",
    userId: "user-1",
    groupId: null,
    url: "https://example.com/deep-work",
    canonicalUrl: "https://example.com/deep-work",
    platform: "website",
    kind: "article",
    title: "Deep Work: How Focus Builds Better Results",
    creator: "Maya Lin",
    description: "A practical guide to deep work and finishing meaningful work faster.",
    thumbnailUrl: null,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    summary: "Protect your attention and block ninety minutes for focused work.",
    summaryEn: null,
    keyPoints: ["Switching apps leaves attention residue."],
    actionSteps: ["Put your phone in another room."],
    keywords: ["deep work", "focus", "study habits"],
    language: "en",
    note: "Try this before exams",
    status: "ready",
    statusMessage: null,
    addedByName: "Demo",
    groupName: null,
    groupOwnerId: null,
    canEdit: true,
    canDelete: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("tokenizes English and Myanmar queries", () => {
    expect(tokenizeQuery("the video about study habits")).toEqual(["video", "study", "habits"]);
    expect(tokenizeQuery("စာအုပ် ဖတ်ခြင်း")).toEqual(["စာအုပ်", "ဖတ်ခြင်း"]);
  });

  it("scores title/keyword matches above transcript-only matches", () => {
    const titleMatch = lexicalScore(baseItem, "deep work");
    expect(titleMatch.matchedTokens).toBe(2);
    expect(titleMatch.score).toBeGreaterThan(10);
    expect(lexicalScore(baseItem, "exams").score).toBeGreaterThan(0);
    expect(lexicalScore(baseItem, "cooking recipes").score).toBe(0);
  });

  it("computes cosine similarity and rejects mismatched vectors", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBeNull();
    expect(cosineSimilarity([0, 0], [1, 0])).toBeNull();
  });
});

describe("video embeds", () => {
  it("builds privacy-friendly YouTube embed URLs", () => {
    expect(getYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(getYouTubeEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1",
    );
    expect(getYouTubeEmbedUrl("https://example.com")).toBeNull();
  });
});
