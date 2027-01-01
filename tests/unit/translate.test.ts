import { describe, expect, it } from "vitest";
import {
  isTranslationConfigured,
  splitTranslationChunks,
  translateLines,
  type TranslateFn,
} from "@/lib/translate";

describe("splitTranslationChunks", () => {
  it("keeps short text in one chunk", () => {
    expect(splitTranslationChunks("Hello there. How are you?")).toEqual([
      "Hello there. How are you?",
    ]);
    expect(splitTranslationChunks("   ")).toEqual([]);
  });

  it("splits long text at sentence boundaries without losing content", () => {
    const sentences = Array.from({ length: 60 }, (_, index) => `Sentence number ${index} has useful words.`);
    const text = sentences.join(" ");
    const chunks = splitTranslationChunks(text, 200);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length <= 200)).toBe(true);
    expect(chunks.join(" ")).toBe(text);
  });

  it("hard-splits text with no sentence or word boundary", () => {
    const chunks = splitTranslationChunks("x".repeat(250), 100);
    expect(chunks).toEqual(["x".repeat(100), "x".repeat(100), "x".repeat(50)]);
  });

  it("splits Hindi sentences on the danda punctuation", () => {
    const text = "पहला वाक्य है। दूसरा वाक्य है। तीसरा वाक्य है।";
    const chunks = splitTranslationChunks(text, 20);
    expect(chunks).toEqual(["पहला वाक्य है।", "दूसरा वाक्य है।", "तीसरा वाक्य है।"]);
  });
});

describe("translateLines", () => {
  it("translates newline-packed lines in one request", async () => {
    const calls: string[] = [];
    const translate: TranslateFn = async (text, target) => {
      calls.push(text);
      return text
        .split("\n")
        .map((line) => (line ? `${target}:${line}` : line))
        .join("\n");
    };
    const result = await translateLines(["First point", "", "Second point"], "my", "en", translate);
    expect(result).toEqual(["my:First point", "", "my:Second point"]);
    expect(calls).toHaveLength(1);
  });

  it("falls back to translating each line when packed line breaks are lost", async () => {
    const calls: string[] = [];
    const translate: TranslateFn = async (text, target) => {
      calls.push(text);
      if (text.includes("\n")) return "one merged line";
      return `${target}:${text}`;
    };
    const result = await translateLines(["First point", "Second point"], "my", "en", translate);
    expect(result).toEqual(["my:First point", "my:Second point"]);
    expect(calls[0]).toContain("\n");
  });

  it("returns null when a line cannot be translated", async () => {
    const translate: TranslateFn = async (text, target) => {
      if (text.includes("\n")) return null;
      return text === "Second point" ? null : `${target}:${text}`;
    };
    const result = await translateLines(["First point", "Second point"], "my", "en", translate);
    expect(result).toBeNull();
  });

  it("returns an empty list when there is nothing to translate", async () => {
    const translate: TranslateFn = async () => {
      throw new Error("should not be called");
    };
    expect(await translateLines([], "my", "en", translate)).toEqual([]);
  });
});

describe("isTranslationConfigured", () => {
  it("is off during tests by default", () => {
    expect(isTranslationConfigured()).toBe(false);
  });
});
