import { describe, expect, it } from "vitest";
import {
  analyzeExtracted,
  detectLanguage,
  extractLocalKeywords,
  localSummarize,
  splitSentences,
} from "@/lib/analysis";
import type { ExtractedLink } from "@/lib/extract/types";
import type { TranslateFn } from "@/lib/translate";

const HINDI_TRANSCRIPT = [
  "आज हम किताब पढ़ने की आदत के बारे में बात करेंगे।",
  "रोज़ सुबह बीस मिनट किताब पढ़ें और नोट्स लिखें।",
  "किताब पढ़ने से ज्ञान और एकाग्रता बढ़ती है।",
  "किताब पढ़ने की आदत हर दिन मदद करती है।",
].join(" ");

const ENGLISH_TRANSLATION = [
  "Today we will talk about the habit of reading books.",
  "Read a book for twenty minutes every morning and write notes.",
  "Reading books builds knowledge and concentration.",
  "The habit of reading books helps every day.",
].join(" ");

function fakeTranslator(): TranslateFn {
  return async (text, target) => {
    if (target === "en") {
      return text.includes("किताब") ? ENGLISH_TRANSLATION : text;
    }
    return text
      .split("\n")
      .map((line) => `မြန်မာ ${line}`)
      .join("\n");
  };
}

function extracted(overrides: Partial<ExtractedLink>): ExtractedLink {
  return {
    url: "https://example.com/article",
    canonicalUrl: "https://example.com/article",
    platform: "website",
    kind: "article",
    title: "A useful article",
    creator: null,
    description: null,
    thumbnailUrl: null,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    languageHint: null,
    warnings: [],
    ...overrides,
  };
}

const ARTICLE_TEXT = [
  "Deep work is the ability to focus without distraction on a cognitively demanding task.",
  "It is one of the most valuable skills in a world full of notifications and endless short videos.",
  "Try keeping a small notebook beside you when a distracting thought appears.",
  "Next, block a ninety minute window with no messages, no social feeds, and no meetings.",
  "First, choose one meaningful task before you open your laptop.",
  "Finally, end each focus session with a short review of what you finished.",
].join(" ");

describe("language detection", () => {
  it("detects Myanmar script and other scripts", () => {
    expect(detectLanguage("အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း")).toBe("my");
    expect(detectLanguage("Reading books every day helps.")).toBe("en");
    expect(detectLanguage("日本語のテキスト")).toBe("ja");
    expect(detectLanguage("한국어 텍스트")).toBe("ko");
    expect(detectLanguage("中文文本")).toBe("zh");
    expect(detectLanguage("हिन्दी पाठ")).toBe("hi");
  });
});

describe("local summarizer", () => {
  it("extracts a summary, key points and action steps without AI", () => {
    const result = localSummarize(ARTICLE_TEXT);
    expect(result.summary).toContain("Deep work is the ability to focus");
    expect(result.keyPoints.length).toBeGreaterThan(0);
    expect(result.actionSteps.length).toBeGreaterThan(0);
    expect(result.keyPoints.join(" ")).not.toContain(result.summary);
  });

  it("handles empty text and Myanmar sentence punctuation", () => {
    expect(localSummarize("")).toEqual({ summary: "", keyPoints: [], actionSteps: [] });
    const sentences = splitSentences("ပထမစာကြောင်း။ ဒုတိယစာကြောင်းသည် စာဖတ်ခြင်းအကြောင်း ဖြစ်သည်။");
    expect(sentences).toHaveLength(2);
  });

  it("extracts keywords including hashtags", () => {
    const keywords = extractLocalKeywords(
      "5 Study Habits That Stick #learning",
      "Small study habits for students.",
      "Students can plan short study sessions. Study habits build memory and focus over time.",
    );
    expect(keywords[0]).toBe("learning");
    expect(keywords).toContain("study");
    expect(keywords.length).toBeLessThanOrEqual(8);
  });

  it("keeps a few hashtags, then fills keywords with real topic words", () => {
    const keywords = extractLocalKeywords(
      "DSA NITRO launch",
      "Enroll in DSA NITRO #dsa #nitro #placement #coding #cpp #java #python #webdev #ml #ai",
      "The DSA NITRO batch covers placement DSA, C++, aptitude and AI fluency for students.",
    );
    expect(keywords.length).toBeLessThanOrEqual(8);
    expect(keywords.slice(0, 4)).toEqual(["dsa", "nitro", "placement", "coding"]);
    expect(keywords).toContain("aptitude");
    expect(keywords).toContain("students");
  });

  it("does not split decimals, domains or ellipses into separate sentences", () => {
    const sentences = splitSentences(
      "The batch runs 4.5 months. Enroll at codewithharry.com today... Classes start soon!",
    );
    expect(sentences).toEqual([
      "The batch runs 4.5 months.",
      "Enroll at codewithharry.com today...",
      "Classes start soon!",
    ]);
  });

  it("picks keyword-rich sentences for spoken transcripts", () => {
    const transcript = [
      "Happy New Year everyone!",
      "Welcome back to the channel and thanks for watching.",
      "Today we are launching our complete DSA placement batch.",
      "It covers C++, data structures, algorithms and aptitude practice for interviews.",
      "Students also get weekly contests and resume reviews.",
    ].join(" ");
    const result = localSummarize(transcript, {
      title: "Complete DSA + Aptitude Placement Batch",
      salient: true,
    });
    expect(result.summary).toContain("DSA placement batch");
    expect(result.summary).toContain("aptitude practice");
    expect(result.summary).not.toContain("Happy New Year");
  });
});

describe("analyzeExtracted", () => {
  it("returns ready with a local summary when AI is disabled", async () => {
    const analysis = await analyzeExtracted(
      extracted({ description: "A guide to deep work.", transcript: ARTICLE_TEXT, transcriptSource: "page" }),
      { useAi: false },
    );
    expect(analysis.status).toBe("ready");
    expect(analysis.summary).toContain("Deep work");
    expect(analysis.keywords.length).toBeGreaterThan(0);
    expect(analysis.embedding).toBeNull();
    expect(analysis.statusMessage).toBeNull();
  });

  it("marks video without caption as needs_transcript and never invents a summary", async () => {
    const analysis = await analyzeExtracted(
      extracted({ platform: "youtube", kind: "video", title: "A video", description: null, transcript: null }),
      { useAi: false },
    );
    expect(analysis.status).toBe("needs_transcript");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toMatch(/transcript|audio/i);
  });

  it("marks video with only a description as partial", async () => {
    const analysis = await analyzeExtracted(
      extracted({
        platform: "youtube",
        kind: "video",
        title: "Simple Sourdough Bread at Home",
        description:
          "A beginner-friendly walkthrough of feeding a starter, shaping a loaf, and baking crusty sourdough bread in a home Dutch oven.",
        transcript: null,
      }),
      { useAi: false },
    );
    expect(analysis.status).toBe("partial");
    expect(analysis.summary).toContain("sourdough");
    expect(analysis.statusMessage).toMatch(/only on the title and description/i);
  });

  it("summarizes Burmese content and detects Myanmar language", async () => {
    const burmese =
      "စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတနှင့် အတွေးအခေါ်ကို တိုးပွားစေသော အလေ့အကျင့်ဖြစ်သည်။ တစ်နေ့လျှင် မိနစ်နှစ်ဆယ်ခန့် စာအုပ်ဖတ်ပါ။ ဖတ်ပြီးသောအခါ သင်ယူခဲ့သည့် အချက်သုံးချက်ကို မှတ်စုစာအုပ်တွင် ရေးမှတ်ပါ။";
    const analysis = await analyzeExtracted(
      extracted({ title: "အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း", transcript: burmese, transcriptSource: "page" }),
      { useAi: false },
    );
    expect(analysis.status).toBe("ready");
    expect(analysis.language).toBe("my");
    expect(analysis.summary).toContain("စာအုပ်ဖတ်ခြင်း");
  });

  it("uses an injected AI summarizer and keeps English translation for non-English summaries", async () => {
    let embedInput = "";
    const analysis = await analyzeExtracted(
      extracted({ title: "အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း", transcript: "အောင်မြင်မှုအတွက်" + " စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတကို တိုးစေသည်။".repeat(3) }),
      {
        useAi: true,
        summarize: async () => ({
          summary: "စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတကို တိုးစေသည်။",
          summaryEn: "Reading books grows your knowledge.",
          keyPoints: ["Read every day", "Take notes"],
          actionSteps: ["Read 20 minutes"],
          keywords: ["Reading", "#knowledge"],
          language: "my",
        }),
        embed: async (input) => {
          embedInput = input;
          return [0.1, 0.2, 0.3];
        },
      },
    );
    expect(analysis.status).toBe("ready");
    expect(analysis.summaryEn).toBe("Reading books grows your knowledge.");
    expect(analysis.keyPoints).toEqual(["Read every day", "Take notes"]);
    expect(analysis.actionSteps).toEqual(["Read 20 minutes"]);
    expect(analysis.keywords).toContain("reading");
    expect(analysis.keywords).toContain("knowledge");
    expect(analysis.embedding).toEqual([0.1, 0.2, 0.3]);
    expect(embedInput).toContain("Reading books grows your knowledge.");
  });

  it("falls back to the local extract when the AI summarizer throws", async () => {
    const analysis = await analyzeExtracted(
      extracted({ transcript: ARTICLE_TEXT }),
      {
        useAi: true,
        summarize: async () => {
          throw new Error("API is down");
        },
        embed: async () => {
          throw new Error("API is down");
        },
      },
    );
    expect(analysis.status).toBe("ready");
    expect(analysis.summary).toContain("Deep work");
    expect(analysis.embedding).toBeNull();
    expect(analysis.statusMessage).toMatch(/AI summarizer was unavailable/i);
  });

  it("translates a Hindi video to English and Burmese without AI", async () => {
    const calls: Array<{ target: string; source?: string }> = [];
    const base = fakeTranslator();
    const translate: TranslateFn = async (text, target, source) => {
      calls.push({ target, source });
      return base(text, target, source);
    };
    const analysis = await analyzeExtracted(
      extracted({
        platform: "youtube",
        kind: "video",
        title: "Do this in January, or Waste Entire 2027",
        transcript: HINDI_TRANSCRIPT,
        transcriptSource: "captions",
      }),
      { useAi: false, translate },
    );
    expect(analysis.language).toBe("hi");
    expect(analysis.status).toBe("ready");
    // Original stays saved as a fallback.
    expect(analysis.summary).toContain("किताब");
    expect(analysis.summaryEn).toContain("reading books");
    expect(analysis.summaryMy).toContain("မြန်မာ");
    expect(analysis.keyPoints.length).toBeGreaterThan(0);
    expect(analysis.keyPoints.join(" ")).not.toMatch(/[\u0900-\u097F]/);
    expect(analysis.keyPointsMy).toHaveLength(analysis.keyPoints.length);
    expect(analysis.actionStepsMy).toHaveLength(analysis.actionSteps.length);
    expect(analysis.transcriptEn).toContain("Reading books builds knowledge");
    expect(analysis.transcriptMy).toContain("မြန်မာ");
    expect(analysis.transcript).toBe(HINDI_TRANSCRIPT);
    expect(analysis.keywords.length).toBeGreaterThan(0);
    expect(analysis.keywords.every((keyword) => /^[a-z0-9]+$/.test(keyword))).toBe(true);
    expect(analysis.statusMessage).toMatch(/Translated automatically to English and Burmese\./);
    expect(calls.some((call) => call.target === "en" && call.source === "hi")).toBe(true);
    expect(calls.some((call) => call.target === "my" && call.source === "hi")).toBe(true);
  });

  it("keeps the original language with no false translation note when translation fails", async () => {
    const analysis = await analyzeExtracted(
      extracted({
        platform: "youtube",
        kind: "video",
        title: "Do this in January, or Waste Entire 2027",
        transcript: HINDI_TRANSCRIPT,
        transcriptSource: "captions",
      }),
      { useAi: false, translate: async () => null },
    );
    expect(analysis.summary).toContain("किताब");
    expect(analysis.summaryEn).toBeNull();
    expect(analysis.summaryMy).toBeNull();
    expect(analysis.transcriptEn).toBeNull();
    expect(analysis.transcriptMy).toBeNull();
    expect(analysis.statusMessage ?? "").not.toMatch(/Translated automatically/);
  });

  it("adds English and Burmese versions to a non-English AI summary", async () => {
    const translate: TranslateFn = async (text, target) => {
      if (target === "en") {
        if (text.includes("हिंदी बिंदु")) return "English point";
        if (text.includes("किताब पढ़ने की आदत")) return ENGLISH_TRANSLATION;
        return text;
      }
      return text
        .split("\n")
        .map((line) => `မြန်မာ ${line}`)
        .join("\n");
    };
    const analysis = await analyzeExtracted(
      extracted({
        platform: "youtube",
        kind: "video",
        title: "January plan",
        transcript: HINDI_TRANSCRIPT,
        transcriptSource: "captions",
      }),
      {
        useAi: true,
        translate,
        summarize: async () => ({
          summary: "जनवरी में किताब पढ़ने की योजना बनाएं।",
          summaryEn: "Make a book reading plan in January.",
          keyPoints: ["हिंदी बिंदु एक"],
          actionSteps: [],
          keywords: ["reading"],
          language: "hi",
        }),
        embed: async () => [0.5, 0.5],
      },
    );
    expect(analysis.summary).toBe("जनवरी में किताब पढ़ने की योजना बनाएं।");
    expect(analysis.summaryEn).toBe("Make a book reading plan in January.");
    expect(analysis.summaryMy).toContain("မြန်မာ");
    expect(analysis.keyPoints).toEqual(["English point"]);
    expect(analysis.keyPointsMy).toEqual(["မြန်မာ English point"]);
    expect(analysis.transcriptEn).toContain("reading books");
    expect(analysis.transcriptMy).toContain("မြန်မာ");
    expect(analysis.keywords).toContain("reading");
    expect(analysis.keywords.join(" ")).not.toMatch(/[\u0900-\u097F]/);
  });
});
