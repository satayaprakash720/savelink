import { describe, expect, it, vi } from "vitest";
import type { AiRecapInput } from "@/lib/ai";
import {
  generateRecap,
  localRecap,
  sampleTranscript,
  splitForRecap,
  type RecapInput,
} from "@/lib/recap";

const TRANSCRIPT = [
  "Today we bake a country sourdough loaf using a bubbly levain starter and a hot Dutch oven.",
  "First, feed the starter in the morning so it rises and smells mildly tangy before mixing the dough.",
  "Mix flour, water, and salt, then let the dough rest so the gluten relaxes.",
  "Shape the loaf gently, place it in a floured basket, and chill it overnight.",
  "Bake it covered for twenty minutes, then uncover it until the crust is deep brown and crisp.",
  "Let the loaf cool on a wire rack for an hour before slicing it with a bread knife.",
  "Store any leftover slices cut-side down so the sourdough crust stays crisp for breakfast.",
].join(" ");

function recapInput(overrides: Partial<RecapInput> = {}): RecapInput {
  return {
    title: "Simple Sourdough Bread at Home",
    creator: "Ko Aung",
    kind: "video",
    description: "A beginner-friendly sourdough walkthrough.",
    transcript: TRANSCRIPT,
    language: "en",
    length: "short",
    ...overrides,
  };
}

describe("splitForRecap", () => {
  it("keeps sentences intact for normal transcripts and chunks unpunctuated speech", () => {
    const sentences = splitForRecap(TRANSCRIPT);
    expect(sentences).toHaveLength(7);
    expect(sentences[0]).toContain("country sourdough loaf");

    const unpunctuated = Array.from({ length: 70 }, (_, index) => `word${index}`).join(" ");
    const chunks = splitForRecap(unpunctuated);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks.every((chunk) => chunk.length >= 18)).toBe(true);
  });
});

describe("localRecap", () => {
  it("builds a short TL;DR plus chronologically spread points", () => {
    const short = localRecap({
      title: "Simple Sourdough Bread at Home",
      description: "A beginner-friendly sourdough walkthrough.",
      transcript: TRANSCRIPT,
      length: "short",
    });
    expect(short.tldr).toContain("country sourdough loaf");
    expect(short.tldr).toContain("feed the starter");
    expect(short.points).toHaveLength(3);
    expect(short.points[0]).toContain("Mix flour, water, and salt");
    expect(short.points[0]).not.toContain("levain starter");

    const detailed = localRecap({
      title: "Simple Sourdough Bread at Home",
      description: "A beginner-friendly sourdough walkthrough.",
      transcript: TRANSCRIPT,
      length: "detailed",
    });
    expect(detailed.points).toHaveLength(5);
    expect(detailed.points[0]).toContain("Mix flour, water, and salt");
    expect(detailed.points.at(-1)).toContain("Store any leftover slices");
  });

  it("falls back to the description or title when there is no usable transcript", () => {
    const withDescription = localRecap({
      title: "Title only",
      description: "Description fallback",
      transcript: "   ",
      length: "short",
    });
    expect(withDescription.tldr).toBe("Description fallback");
    expect(withDescription.points).toEqual([]);

    const titleOnly = localRecap({
      title: "Title fallback",
      description: null,
      transcript: "",
      length: "detailed",
    });
    expect(titleOnly.tldr).toBe("Title fallback");
  });

  it("clips very long fallback text instead of dumping it", () => {
    const longDescription = "Sourdough bakers fold dough carefully ".repeat(30);
    const fallback = localRecap({
      title: "Long video",
      description: longDescription,
      transcript: "",
      length: "short",
    });
    expect(fallback.tldr.length).toBeLessThanOrEqual(280);
    expect(fallback.tldr.endsWith("…")).toBe(true);

    const longSpeech = `${"Sourdough bakers fold dough carefully ".repeat(30)}end.`;
    const result = localRecap({
      title: "Long video",
      transcript: longSpeech,
      length: "short",
    });
    expect(result.tldr.length).toBeLessThanOrEqual(300);
  });
});

describe("generateRecap", () => {
  it("uses the local extractor when AI is off", async () => {
    const result = await generateRecap(recapInput(), { useAi: false });
    expect(result.source).toBe("local");
    expect(result.length).toBe("short");
    expect(result.tldr).toContain("country sourdough loaf");
    expect(result.points).toHaveLength(3);
    expect(result.words).toBe(TRANSCRIPT.split(/\s+/).length);
    expect(result.minutes).toBe(1);
  });

  it("limits AI output to the requested number of points and strips bullets", async () => {
    const calls: AiRecapInput[] = [];
    const result = await generateRecap(recapInput({ length: "detailed" }), {
      useAi: true,
      ai: async (input) => {
        calls.push(input);
        return {
          tldr: "  A tight AI summary.  ",
          points: ["- One", "Two", "Three", "Four", "Five", "Six"],
        };
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].length).toBe("detailed");
    expect(result).toMatchObject({
      source: "ai",
      length: "detailed",
      tldr: "A tight AI summary.",
      points: ["One", "Two", "Three", "Four", "Five"],
    });
  });

  it("gives a Hindi transcript an English recap plus a Burmese version", async () => {
    const result = await generateRecap(
      recapInput({
        title: "January plan",
        transcript: "आज हम किताब पढ़ने की आदत के बारे में बात करेंगे। रोज़ सुबह किताब पढ़ें।",
        transcriptEn:
          "Today we will talk about the habit of reading books. Read a book every morning and take notes.",
        language: "hi",
      }),
      {
        useAi: false,
        translate: async (text, target) => {
          expect(target).toBe("my");
          return text
            .split("\n")
            .map((line) => `မြန်မာ ${line}`)
            .join("\n");
        },
      },
    );
    expect(result.source).toBe("local");
    expect(result.tldr).toMatch(/[A-Za-z]/);
    expect(result.tldr).not.toMatch(/[\u0900-\u097F]/);
    expect(result.tldrMy).toContain("မြန်မာ");
    expect(result.pointsMy).toHaveLength(result.points.length);
    expect(result.pointsMy?.join(" ")).not.toMatch(/[\u0900-\u097F]/);
  });

  it("returns an original-language recap with no translation when translation is off", async () => {
    const result = await generateRecap(
      recapInput({
        title: "January plan",
        transcript: "आज हम किताब पढ़ने की आदत के बारे में बात करेंगे। रोज़ सुबह किताब पढ़ें।",
        language: "hi",
      }),
      { useAi: false, translate: null },
    );
    expect(result.source).toBe("local");
    expect(result.tldr).toMatch(/[\u0900-\u097F]/);
    expect(result.tldrMy).toBeUndefined();
  });

  it("falls back to the local recap when the AI call fails or returns nothing useful", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failed = await generateRecap(recapInput(), {
      useAi: true,
      ai: async () => {
        throw new Error("network down");
      },
    });
    expect(failed.source).toBe("local");
    expect(failed.tldr).toContain("country sourdough loaf");
    expect(warn).toHaveBeenCalled();

    const empty = await generateRecap(recapInput(), {
      useAi: true,
      ai: async () => ({ tldr: "   ", points: ["ignored"] }),
    });
    expect(empty.source).toBe("local");
    expect(empty.points).toHaveLength(3);
    warn.mockRestore();
  });
});

describe("sampleTranscript", () => {
  it("keeps the start, middle, and end inside the character budget", () => {
    const long = `START ${"sourdough ".repeat(6000)}MIDDLE ${"crumb ".repeat(6000)}END`;
    const sampled = sampleTranscript(long, 1800);
    expect(sampled.length).toBeLessThanOrEqual(1800);
    expect(sampled.startsWith("START")).toBe(true);
    expect(sampled.endsWith("END")).toBe(true);
    expect(sampled).toContain("[…]");
    expect(sampleTranscript("short text", 100)).toBe("short text");
  });
});
