import { describe, expect, it } from "vitest";
import {
  buildAssistantCatalog,
  decodeDuckDuckGoHref,
  detectIntent,
  extractTopic,
  extractUrlFromMessage,
  googleSearchCredentials,
  isSaveRequest,
  localAssistantReply,
  parseDuckDuckGoHtml,
  parseGoogleCustomSearch,
  rankItemsByTopic,
} from "@/lib/assistant";
import type { Item } from "@/lib/types";

function makeItem(overrides: Partial<Item>): Item {
  return {
    id: "item-1",
    userId: "user-1",
    groupId: null,
    url: "https://example.com/article",
    canonicalUrl: "https://example.com/article",
    platform: "website",
    kind: "article",
    title: "A saved link",
    creator: null,
    description: null,
    thumbnailUrl: null,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    summary: "A short summary of the saved link.",
    summaryEn: null,
    keyPoints: [],
    actionSteps: [],
    keywords: [],
    language: "en",
    note: "My private note should stay out of the catalog.",
    status: "ready",
    statusMessage: null,
    addedByName: "Test User",
    groupName: null,
    groupOwnerId: null,
    canEdit: true,
    canDelete: true,
    createdAt: "2026-01-10T10:00:00.000Z",
    updatedAt: "2026-01-10T10:00:00.000Z",
    ...overrides,
  };
}

const FOCUS_ITEM = makeItem({
  id: "focus-1",
  title: "Deep Work: How Focus Builds Better Results",
  summary: "Deep work is the ability to focus without distraction on a demanding task.",
  keyPoints: ["Block a ninety minute window with no messages."],
  keywords: ["focus", "deep work", "notebook", "attention"],
  createdAt: "2026-01-12T10:00:00.000Z",
});

const SOURDOUGH_ITEM = makeItem({
  id: "bread-1",
  kind: "video",
  platform: "youtube",
  url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  title: "Simple Sourdough Bread at Home",
  summary: "Today we bake a country sourdough loaf in a Dutch oven.",
  keyPoints: ["Feed the starter in the morning."],
  keywords: ["sourdough", "baking", "bread", "starter"],
  createdAt: "2026-01-11T10:00:00.000Z",
});

const LIBRARY = [FOCUS_ITEM, SOURDOUGH_ITEM];

describe("assistant intent and topic parsing", () => {
  it("detects greetings, help, discovery, recap and search intents", () => {
    expect(detectIntent("Hello")).toBe("greeting");
    expect(detectIntent("Hi Nest!")).toBe("greeting");
    expect(detectIntent("How do I use Recall?")).toBe("help");
    expect(detectIntent("What is SaveLink?")).toBe("help");
    expect(detectIntent("What is LinkNest?")).toBe("help");
    expect(detectIntent("Premium picks for focus")).toBe("discover");
    expect(detectIntent("More like this")).toBe("discover");
    expect(detectIntent("What should I watch next?")).toBe("discover");
    expect(detectIntent("Summarize the sourdough video")).toBe("summarize");
    expect(detectIntent("What is this video about?")).toBe("summarize");
    expect(detectIntent("Find my focus notes")).toBe("search");
  });

  it("routes knowledge-improvement requests to learn and extracts the subject", () => {
    expect(detectIntent("I want to improve my knowledge in UI design")).toBe("learn");
    expect(detectIntent("Help me get better at UI design")).toBe("learn");
    expect(detectIntent("Help me learn web development")).toBe("learn");
    expect(detectIntent("Teach me UI design")).toBe("learn");
    expect(detectIntent("Coach me on typography")).toBe("learn");
    expect(detectIntent("I want to learn about machine learning")).toBe("learn");
    expect(detectIntent("Analyze my notes on UI design")).toBe("learn");
    expect(detectIntent("Review my notes on typography")).toBe("learn");
    expect(detectIntent("Feedback on my UI design notes")).toBe("learn");
    expect(detectIntent("What should I learn next?")).toBe("learn");
    expect(detectIntent("What should I learn next about data science?")).toBe("learn");
    expect(detectIntent("How can I improve my UI design skills?")).toBe("learn");
    expect(detectIntent("Build a learning path for UI design")).toBe("learn");
    expect(detectIntent("I'd like to learn UI design")).toBe("learn");

    expect(extractTopic("I want to improve my knowledge in UI design")).toBe("ui design");
    expect(extractTopic("Help me get better at UI design")).toBe("ui design");
    expect(extractTopic("Help me learn web development")).toBe("web development");
    expect(extractTopic("Teach me UI design")).toBe("ui design");
    expect(extractTopic("Analyze my notes on UI design")).toBe("ui design");
    expect(extractTopic("Review my notes on typography")).toBe("typography");
    expect(extractTopic("Feedback on my UI design notes")).toBe("ui design notes");
    expect(extractTopic("What should I learn next?")).toBe("");
    expect(extractTopic("What should I learn next about data science?")).toBe("data science");
    expect(extractTopic("How can I improve my UI design skills?")).toBe("ui design");
    expect(extractTopic("I'd like to learn UI design")).toBe("ui design");
    expect(extractTopic("I want to learn about machine learning")).toBe("machine learning");

    const fallback = localAssistantReply("I want to improve my knowledge in UI design", LIBRARY);
    expect(fallback.intent).toBe("learn");
    expect(fallback.topic).toBe("ui design");
    expect(fallback.reply).toContain("UI design");
    expect(fallback.items).toEqual([]);

    // Trailing "notes" is trimmed from the learning topic (but not from search queries).
    const feedback = localAssistantReply("Feedback on my UI design notes", LIBRARY);
    expect(feedback.intent).toBe("learn");
    expect(feedback.topic).toBe("ui design");
    expect(extractTopic("Find my focus notes")).toBe("focus notes");

    const noTopic = localAssistantReply("Help me learn", LIBRARY);
    expect(noTopic.intent).toBe("learn");
    expect(noTopic.topic).toBe("");
    expect(noTopic.suggestions.length).toBeGreaterThan(0);
  });

  it("routes question-style and document-referencing messages to ask without disturbing older intents", () => {
    // Grounded questions and document references go to "ask".
    expect(detectIntent("What does my photosynthesis PDF say about chlorophyll?")).toBe("ask");
    expect(detectIntent("Summarize my thesis PDF")).toBe("ask");
    expect(detectIntent("What are the key takeaways from the uploaded lab report?")).toBe("ask");
    expect(detectIntent("Tell me about the quarterly report")).toBe("ask");
    expect(detectIntent("What is the refund window in my notes?")).toBe("ask");
    expect(detectIntent("How long should I bake the loaf?")).toBe("ask");
    expect(detectIntent("Where is the citric acid cycle mentioned?")).toBe("ask");

    // Older intents keep their precedence and behaviour.
    expect(detectIntent("Hello")).toBe("greeting");
    expect(detectIntent("Hi Nest!")).toBe("greeting");
    expect(detectIntent("How do I save a link?")).toBe("help");
    expect(detectIntent("How do I upload a file?")).toBe("help");
    expect(detectIntent("What is Recall?")).toBe("help");
    expect(detectIntent("Premium picks for focus")).toBe("discover");
    expect(detectIntent("What should I watch next?")).toBe("discover");
    expect(detectIntent("Summarize the sourdough video")).toBe("summarize");
    expect(detectIntent("What is this video about?")).toBe("summarize");
    expect(detectIntent("Find my focus notes")).toBe("search");
    expect(detectIntent("save this link")).toBe("search");
  });

  it("keeps the synchronous fallback for ask intent honest about retrieval happening in chat", () => {
    const fallback = localAssistantReply("What does my PDF say about chlorophyll?", LIBRARY);
    expect(fallback.intent).toBe("ask");
    expect(fallback.items).toEqual([]);
    expect(fallback.reply).toContain("saved links");
    expect(fallback.suggestions.length).toBeGreaterThan(0);
  });

  it("pulls a searchable subject out of natural language", () => {
    expect(extractTopic("Premium picks for focus")).toBe("focus");
    expect(extractTopic("Summarize the sourdough video")).toBe("sourdough");
    expect(extractTopic("What did I save about deep work?")).toBe("deep work");
    expect(extractTopic("Find my focus notes")).toBe("focus notes");
    expect(extractTopic("Search the web for beginner bread recipes")).toBe("beginner bread recipes");
  });
});

describe("local assistant replies", () => {
  it("greets and explains features briefly", () => {
    const greeting = localAssistantReply("Hello", LIBRARY);
    expect(greeting.intent).toBe("greeting");
    expect(greeting.reply).toContain("Nest");
    expect(greeting.items).toEqual([]);
    expect(greeting.suggestions.length).toBeGreaterThan(0);

    const help = localAssistantReply("How do I use Recall?", LIBRARY);
    expect(help.intent).toBe("help");
    expect(help.reply).toContain("Recall");
    expect(help.reply.split(/\s+/).length).toBeLessThan(45);

    const recapHelp = localAssistantReply("How do I recap a long video?", LIBRARY);
    expect(recapHelp.intent).toBe("help");
    expect(recapHelp.reply.toLowerCase()).toContain("summarize video");
  });

  it("answers with a saved item's summary for recap questions", () => {
    const result = localAssistantReply("Summarize the sourdough video", LIBRARY);
    expect(result.intent).toBe("summarize");
    expect(result.items.map((item) => item.id)).toEqual(["bread-1"]);
    expect(result.reply).toContain("country sourdough loaf");
    expect(result.reply).toContain("Feed the starter in the morning.");
  });

  it("finds saved links by topic and recommends high-value saved picks", () => {
    const search = localAssistantReply("Find my focus notes", LIBRARY);
    expect(search.intent).toBe("search");
    expect(search.items.map((item) => item.id)).toEqual(["focus-1"]);
    expect(search.reply).toContain("Found 1 saved link");
    expect(search.reply).toContain("focus notes");

    const picks = localAssistantReply("Premium picks for focus", LIBRARY);
    expect(picks.intent).toBe("discover");
    expect(picks.items[0].id).toBe("focus-1");
    expect(picks.reply).toContain("Premium picks");
    expect(picks.reply).toContain("focus");

    const latest = localAssistantReply("What should I watch next?", LIBRARY);
    expect(latest.intent).toBe("discover");
    expect(latest.items.map((item) => item.id)).toEqual(["focus-1", "bread-1"]);
  });

  it("handles empty libraries and unmatched topics without inventing results", () => {
    const empty = localAssistantReply("Premium picks for focus", []);
    expect(empty.intent).toBe("discover");
    expect(empty.items).toEqual([]);
    expect(empty.reply).toContain("library is empty");

    const noMatch = localAssistantReply("Summarize quantum physics", []);
    expect(noMatch.items).toEqual([]);
    expect(noMatch.reply).toContain("Nothing saved");

    const missing = localAssistantReply("Find quantum physics", LIBRARY);
    expect(missing.items).toEqual([]);
    expect(missing.reply).toContain("quantum physics");
  });

  it("ranks matching items above newer unrelated ones", () => {
    const ranked = rankItemsByTopic(LIBRARY, "sourdough");
    expect(ranked.map((item) => item.id)).toEqual(["bread-1"]);
    expect(rankItemsByTopic(LIBRARY, "")).toEqual([]);
  });
});

describe("assistant URL saving and web pick parsing", () => {
  it("extracts URLs and only saves when the user asks", () => {
    expect(extractUrlFromMessage("save https://example.com/guide?x=1.")).toBe(
      "https://example.com/guide?x=1",
    );
    expect(extractUrlFromMessage("save example.com/post")).toBe("example.com/post");
    expect(extractUrlFromMessage("hello there")).toBeNull();

    expect(isSaveRequest("save https://example.com/guide", "https://example.com/guide")).toBe(true);
    expect(isSaveRequest("https://example.com/guide", "https://example.com/guide")).toBe(true);
    expect(isSaveRequest("Tell me about https://example.com/guide", "https://example.com/guide")).toBe(
      false,
    );
  });

  it("decodes DuckDuckGo redirect links and rejects non-http or ad links", () => {
    expect(
      decodeDuckDuckGoHref(
        "//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fguide%3Fa%3D1%26b%3D2&rut=abc",
      ),
    ).toBe("https://example.com/guide?a=1&b=2");
    expect(decodeDuckDuckGoHref("https://www.example.org/deep-focus")).toBe(
      "https://www.example.org/deep-focus",
    );
    expect(decodeDuckDuckGoHref("https://duckduckgo.com/y.js?ad=1")).toBeNull();
    expect(decodeDuckDuckGoHref("javascript:alert(1)")).toBeNull();
  });

  it("parses Google Custom Search JSON results, skipping invalid entries and duplicates", () => {
    const picks = parseGoogleCustomSearch(
      {
        items: [
          {
            title: "UI Design Roadmap for Beginners",
            link: "https://example.com/ui-roadmap",
            snippet: "Learn visual hierarchy, typography, color and layout.",
          },
          {
            title: "Duplicate with trailing slash",
            link: "https://example.com/ui-roadmap/",
            snippet: "Should be skipped.",
          },
          { title: "Not a web link", link: "javascript:alert(1)", snippet: "Skipped." },
          {
            title: "  Spacing   in titles  ",
            link: "https://www.design.org/spacing?ref=search",
            snippet: "A   guide to spacing and rhythm.",
          },
        ],
      },
      4,
    );
    expect(picks).toEqual([
      {
        title: "UI Design Roadmap for Beginners",
        url: "https://example.com/ui-roadmap",
        snippet: "Learn visual hierarchy, typography, color and layout.",
        domain: "example.com",
      },
      {
        title: "Spacing in titles",
        url: "https://www.design.org/spacing?ref=search",
        snippet: "A guide to spacing and rhythm.",
        domain: "design.org",
      },
    ]);
    expect(parseGoogleCustomSearch({ items: "not-an-array" }, 4)).toEqual([]);
    expect(parseGoogleCustomSearch(null, 4)).toEqual([]);
  });

  it("only treats Google search as configured when both key and engine id are set", () => {
    const previous = {
      key: process.env.GOOGLE_SEARCH_API_KEY,
      cx: process.env.GOOGLE_SEARCH_CX,
      cse: process.env.GOOGLE_CSE_ID,
    };
    try {
      delete process.env.GOOGLE_SEARCH_API_KEY;
      delete process.env.GOOGLE_SEARCH_CX;
      delete process.env.GOOGLE_CSE_ID;
      expect(googleSearchCredentials()).toBeNull();

      process.env.GOOGLE_SEARCH_API_KEY = "test-key";
      expect(googleSearchCredentials()).toBeNull();

      process.env.GOOGLE_SEARCH_CX = "engine-id";
      expect(googleSearchCredentials()).toEqual({ key: "test-key", cx: "engine-id" });

      delete process.env.GOOGLE_SEARCH_CX;
      process.env.GOOGLE_CSE_ID = "fallback-engine";
      expect(googleSearchCredentials()).toEqual({ key: "test-key", cx: "fallback-engine" });
    } finally {
      if (previous.key === undefined) delete process.env.GOOGLE_SEARCH_API_KEY;
      else process.env.GOOGLE_SEARCH_API_KEY = previous.key;
      if (previous.cx === undefined) delete process.env.GOOGLE_SEARCH_CX;
      else process.env.GOOGLE_SEARCH_CX = previous.cx;
      if (previous.cse === undefined) delete process.env.GOOGLE_CSE_ID;
      else process.env.GOOGLE_CSE_ID = previous.cse;
    }
  });

  it("parses organic web results, skipping ads and duplicates", () => {
    const html = `
      <div class="result results_links result--ad"><a class="result__a" href="https://duckduckgo.com/y.js?ad=1">Ad</a></div>
      <div class="result results_links">
        <div class="result__body">
          <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdeep-focus-guide&rut=1">Deep <b>Focus</b> Guide</a>
          <a class="result__snippet" href="#">A practical guide to deep focus &amp; attention.</a>
        </div>
      </div>
      <div class="result">
        <div class="result__body">
          <a class="result__a" href="https://example.org/second-pick">Second pick</a>
          <div class="result__snippet">Second snippet</div>
        </div>
      </div>
      <div class="result">
        <div class="result__body">
          <a class="result__a" href="https://example.com/deep-focus-guide/">Duplicate</a>
        </div>
      </div>`;
    const picks = parseDuckDuckGoHtml(html, 4);
    expect(picks).toEqual([
      {
        title: "Deep Focus Guide",
        url: "https://example.com/deep-focus-guide",
        snippet: "A practical guide to deep focus & attention.",
        domain: "example.com",
      },
      {
        title: "Second pick",
        url: "https://example.org/second-pick",
        snippet: "Second snippet",
        domain: "example.org",
      },
    ]);
    expect(parseDuckDuckGoHtml(html, 1)).toHaveLength(1);
  });
});

describe("assistant catalog", () => {
  it("exposes safe item metadata and never includes private notes or URLs", () => {
    const catalog = buildAssistantCatalog([FOCUS_ITEM]);
    expect(catalog[0].id).toBe("focus-1");
    expect(catalog[0].keywords).toContain("focus");
    expect(JSON.stringify(catalog)).not.toContain("private note");
    expect(JSON.stringify(catalog)).not.toContain("https://example.com");
  });
});
