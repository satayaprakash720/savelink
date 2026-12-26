import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { detectIntent, localAssistantReply } from "@/lib/assistant";
import {
  chunkText,
  classifyFileForIndex,
  extractTextFile,
  MAX_INDEXABLE_FILE_BYTES,
  MAX_INDEX_CHARS,
  MAX_PDF_PAGES,
} from "@/lib/file-index";
import {
  composeLocalAnswer,
  questionTokens,
  sanitizeAnswerCitations,
  type KnowledgePassage,
} from "@/lib/knowledge";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "linknest-knowledge-unit-"));

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function writeTempFile(name: string, content: Buffer | string): { fullPath: string; sizeBytes: number } {
  const fullPath = path.join(tempDir, name);
  const buffer = typeof content === "string" ? Buffer.from(content, "utf8") : content;
  fs.writeFileSync(fullPath, buffer);
  return { fullPath, sizeBytes: buffer.byteLength };
}

function makePassage(overrides: Partial<KnowledgePassage> = {}): KnowledgePassage {
  return {
    ref: "S1",
    kind: "file",
    sourceId: "file-1",
    title: "handbook.pdf",
    page: 2,
    content: "The launch checklist says the beta invites go out on Monday morning.",
    href: "/api/files/file-1/download",
    score: 1.5,
    lexicalScore: 2,
    semanticScore: null,
    ...overrides,
  };
}

describe("document indexing limits and chunking", () => {
  it("keeps the approved extraction caps", () => {
    expect(MAX_INDEXABLE_FILE_BYTES).toBe(150 * 1024 * 1024);
    expect(MAX_PDF_PAGES).toBe(400);
    expect(MAX_INDEX_CHARS).toBe(500_000);
  });

  it("classifies PDFs and text-like files while leaving binaries unsupported", () => {
    expect(classifyFileForIndex("Report.PDF", "application/octet-stream")).toBe("pdf");
    expect(classifyFileForIndex("blob.bin", "application/pdf")).toBe("pdf");
    expect(classifyFileForIndex("notes.txt", "text/plain")).toBe("text");
    expect(classifyFileForIndex("README.md", "")).toBe("text");
    expect(classifyFileForIndex("data.json", "application/octet-stream")).toBe("text");
    expect(classifyFileForIndex("subtitle.srt", null)).toBe("text");
    expect(classifyFileForIndex("recording.mp4", "video/mp4")).toBe("unsupported");
    expect(classifyFileForIndex("archive.zip", "application/zip")).toBe("unsupported");
    expect(classifyFileForIndex("doc.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(
      "unsupported",
    );
  });

  it("splits text into overlapping passages that respect boundaries and size", () => {
    expect(chunkText("  \n\n\t ")).toEqual([]);
    expect(chunkText("Short text.")).toEqual(["Short text."]);

    const paragraphs = `${"A".repeat(150)}\n\n${"B".repeat(150)}`;
    expect(chunkText(paragraphs, { targetChars: 200, overlapChars: 0 })).toEqual([
      "A".repeat(150),
      "B".repeat(150),
    ]);

    const words = Array.from({ length: 120 }, (_, index) => `word${index}`).join(" ");
    const chunks = chunkText(words, { targetChars: 200, overlapChars: 40 });
    expect(chunks.length).toBeGreaterThan(4);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(200);
    }
    // Every passage after the first starts with a word carried over from the
    // end of the previous passage (the configured overlap).
    for (let index = 1; index < chunks.length; index += 1) {
      const firstWord = chunks[index].split(" ")[0];
      expect(chunks[index - 1]).toContain(firstWord);
      expect(chunks[index]).not.toBe(chunks[index - 1]);
    }
  });

  it("decodes UTF-8 text and rejects empty or binary files", async () => {
    const text = writeTempFile("sample.txt", "Hello\n\nworld  with   spaces.\n");
    const extracted = await extractTextFile(text.fullPath, text.sizeBytes);
    expect(extracted?.kind).toBe("text");
    expect(extracted?.partial).toBe(false);
    expect(extracted?.pages).toHaveLength(1);
    expect(extracted?.pages[0]).toMatchObject({ page: null });
    expect(extracted?.pages[0].text).toBe("Hello\n\nworld with spaces.");

    const empty = writeTempFile("empty.txt", "");
    expect(await extractTextFile(empty.fullPath, 0)).toBeNull();

    const binary = writeTempFile("binary.txt", Buffer.from("abc\u0000\u0000\u0000def\u0000ghi"));
    expect(await extractTextFile(binary.fullPath, binary.sizeBytes)).toBeNull();
  });
});

describe("Ask Your Nest local answers and citations", () => {
  it("drops question filler words from topical tokens", () => {
    expect(questionTokens("What does the uploaded PDF say about the launch plan?")).toEqual(
      expect.arrayContaining(["launch", "plan"]),
    );
    expect(questionTokens("What does the uploaded PDF say about the launch plan?")).not.toContain(
      "uploaded",
    );
    expect(questionTokens("What about?")).not.toHaveLength(0);
  });

  it("quotes retrieved passages with refs and never invents an answer for no matches", () => {
    const empty = composeLocalAnswer("What is the launch plan?", []);
    expect(empty.toLowerCase()).toContain("couldn't find");
    expect(empty).not.toContain("[S");

    const one = makePassage();
    const single = composeLocalAnswer("When do beta invites go out?", [one]);
    expect(single).toContain("closest passage");
    expect(single).toContain("Monday morning");
    expect(single).toContain("handbook.pdf, p. 2");
    expect(single).toContain("[S1]");

    const passages = [
      makePassage(),
      makePassage({
        ref: "S2",
        kind: "item",
        sourceId: "item-1",
        title: "Launch Retro Notes",
        page: null,
        content: "Beta invites were delayed by a week last quarter.",
      }),
      makePassage({ ref: "S3", content: "Third snippet." }),
      makePassage({ ref: "S4", content: "Fourth snippet." }),
    ];
    const multiple = composeLocalAnswer("When do beta invites go out?", passages);
    expect(multiple).toContain("closest passages");
    expect(multiple).toContain("[S1]");
    expect(multiple).toContain("[S2]");
    expect(multiple).toContain("Launch Retro Notes [S2]");
    expect(multiple).not.toContain("[S4]");
  });

  it("keeps only valid citations, normalizes refs and reports cited sources", () => {
    const passages = [{ ref: "S1" }, { ref: "S2" }, { ref: "S3" }];
    const result = sanitizeAnswerCitations(
      "Beta invites go out Monday [s1].  The plan was delayed [S9][S2].\r\n\r\n\r\nExtra   spaces [S1] [S2].",
      passages,
    );
    expect(result.reply).toBe(
      "Beta invites go out Monday [S1]. The plan was delayed [S2].\n\nExtra spaces [S1] [S2].",
    );
    expect(result.citedRefs).toEqual(["S1", "S2"]);
    expect(result.reply).not.toContain("[S9]");

    const noCitations = sanitizeAnswerCitations("Nothing in the library covers that.", passages);
    expect(noCitations.reply).toBe("Nothing in the library covers that.");
    expect(noCitations.citedRefs).toEqual([]);

    // Citations must never be smuggled in as markdown or unknown refs.
    const smuggle = sanitizeAnswerCitations("Claim [S4] and [S0] plus [S2].", passages);
    expect(smuggle.reply).toBe("Claim and plus [S2].");
    expect(smuggle.citedRefs).toEqual(["S2"]);
  });

  it("routes document and question messages to the ask intent without breaking existing intents", () => {
    expect(detectIntent("What does the uploaded PDF say about onboarding?")).toBe("ask");
    expect(detectIntent("Summarize the uploaded file")).toBe("ask");
    expect(detectIntent("How does our onboarding flow work?")).toBe("ask");
    expect(detectIntent("When do beta invites go out?")).toBe("ask");
    expect(detectIntent("What is the launch plan")).toBe("ask");

    // Existing intents stay intact.
    expect(detectIntent("Hello")).toBe("greeting");
    expect(detectIntent("How do I use Recall?")).toBe("help");
    expect(detectIntent("How do I upload a file?")).toBe("help");
    expect(detectIntent("What is SaveLink?")).toBe("help");
    expect(detectIntent("What is LinkNest?")).toBe("help");
    expect(detectIntent("Premium picks for focus")).toBe("discover");
    expect(detectIntent("What should I watch next?")).toBe("discover");
    expect(detectIntent("Summarize the sourdough video")).toBe("summarize");
    expect(detectIntent("What is this video about?")).toBe("summarize");
    expect(detectIntent("Find my focus notes")).toBe("search");
    expect(detectIntent("save https://example.com/uploads/file")).toBe("search");

    const fallback = localAssistantReply("When do beta invites go out?", []);
    expect(fallback.intent).toBe("ask");
    expect(fallback.items).toEqual([]);
    expect(fallback.reply).toContain("quote");
  });
});
