import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MAX_INDEX_CHARS,
  MAX_INDEXABLE_FILE_BYTES,
  MAX_PASSAGES_PER_FILE,
  buildPassages,
  chunkText,
  classifyFileForIndex,
  extractPdfFile,
  extractTextFile,
  type ExtractionResult,
} from "@/lib/file-index";
import { makeTestPdf } from "../fixtures/pdf";

let tempDir = "";

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "linknest-file-index-"));
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

function tempFile(name: string, contents: Buffer | string): string {
  const fullPath = path.join(tempDir, name);
  fs.writeFileSync(fullPath, contents);
  return fullPath;
}

describe("file type classification", () => {
  it("classifies PDFs, text-like files and unsupported binaries", () => {
    expect(classifyFileForIndex("guide.pdf", "application/pdf")).toBe("pdf");
    expect(classifyFileForIndex("REPORT.PDF", "application/octet-stream")).toBe("pdf");
    expect(classifyFileForIndex("notes.txt", "text/plain")).toBe("text");
    expect(classifyFileForIndex("readme.md", "")).toBe("text");
    expect(classifyFileForIndex("data.json", "application/json")).toBe("text");
    expect(classifyFileForIndex("app.ts", "application/octet-stream")).toBe("text");
    expect(classifyFileForIndex("page.html", "text/html; charset=utf-8")).toBe("text");
    expect(classifyFileForIndex("unknown-label", "text/markdown")).toBe("text");

    expect(classifyFileForIndex("photo.png", "image/png")).toBe("unsupported");
    expect(classifyFileForIndex("archive.zip", "application/zip")).toBe("unsupported");
    expect(classifyFileForIndex("movie.mp4", "video/mp4")).toBe("unsupported");
    expect(classifyFileForIndex("no-extension", "")).toBe("unsupported");
    expect(classifyFileForIndex("blob.bin", "application/octet-stream")).toBe("unsupported");
  });
});

describe("passage chunking", () => {
  it("returns no chunks for empty input and one chunk for short text", () => {
    expect(chunkText("")).toEqual([]);
    expect(chunkText("   \n\t  ")).toEqual([]);
    expect(chunkText("  Short note.  ")).toEqual(["Short note."]);
  });

  it("splits long text into bounded chunks that overlap and keep all content", () => {
    const sentence =
      "Photosynthesis converts light energy into chemical energy inside the chloroplast. ";
    const raw = sentence.repeat(30);
    const chunks = chunkText(raw, { targetChars: 320, overlapChars: 80 });

    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) {
      expect(chunk.length).toBeGreaterThan(0);
      expect(chunk.length).toBeLessThanOrEqual(320);
    }
    const joined = chunks.join("\n");
    expect(joined).toContain("Photosynthesis converts light energy");
    expect(joined).toContain("inside the chloroplast.");

    for (let index = 0; index < chunks.length - 1; index += 1) {
      expect(chunks[index + 1]).toContain(chunks[index].slice(-16));
    }
  });

  it("prefers paragraph boundaries and falls back to hard cuts", () => {
    const first =
      "Chlorophyll absorbs red and blue light inside the chloroplast, where light energy is converted into chemical energy for the plant to store and use.";
    const second =
      "The Calvin cycle then fixes carbon dioxide from the air into glucose, using the energy carried by ATP and NADPH made during the light reactions.";
    const chunks = chunkText(`${first}\n\n${second}`, { targetChars: 200, overlapChars: 0 });
    expect(chunks).toEqual([first, second]);

    const unbroken = "x".repeat(250);
    const hard = chunkText(unbroken, { targetChars: 120, overlapChars: 0 });
    expect(hard.length).toBeGreaterThan(1);
    expect(hard.every((chunk) => chunk.length <= 120)).toBe(true);
    expect(hard.join("")).toHaveLength(250);
  });
});

describe("passage building across pages", () => {
  it("keeps PDF page numbers on every passage and splits long pages", () => {
    const longPage = "Every long paragraph talks about cellular respiration and ATP. ".repeat(30);
    const result: ExtractionResult = {
      kind: "pdf",
      pages: [
        { page: 3, text: longPage },
        { page: 4, text: "The citric acid cycle takes place in the mitochondrial matrix." },
      ],
      totalPages: 4,
      indexedPages: 2,
      charCount: longPage.length + 64,
      partial: false,
    };
    const { passages, truncated } = buildPassages(result);
    expect(truncated).toBe(false);
    expect(passages.length).toBeGreaterThan(2);

    const pageThree = passages.filter((passage) => passage.page === 3);
    const pageFour = passages.filter((passage) => passage.page === 4);
    expect(pageThree.length).toBeGreaterThan(1);
    expect(pageFour).toHaveLength(1);
    expect(pageFour[0].content).toContain("citric acid cycle");
    expect(passages.map((passage) => passage.chunkIndex)).toEqual(
      passages.map((_, index) => index),
    );
  });

  it("caps the number of stored passages and reports truncation", () => {
    const pages = Array.from({ length: MAX_PASSAGES_PER_FILE + 5 }, (_, index) => ({
      page: index + 1,
      text: `Page ${index + 1} contains a unique note.`,
    }));
    const { passages, truncated } = buildPassages({
      kind: "pdf",
      pages,
      totalPages: pages.length,
      indexedPages: pages.length,
      charCount: 1,
      partial: false,
    });
    expect(passages).toHaveLength(MAX_PASSAGES_PER_FILE);
    expect(passages[passages.length - 1].page).toBe(MAX_PASSAGES_PER_FILE);
    expect(truncated).toBe(true);
  });
});

describe("text file extraction", () => {
  it("extracts UTF-8 text into a single unpaginated passage source", async () => {
    const file = tempFile("notes.txt", "Line one.\n\nLine two.\r\n");
    const result = await extractTextFile(file, fs.statSync(file).size);
    expect(result).not.toBeNull();
    expect(result).toMatchObject({
      kind: "text",
      totalPages: 1,
      indexedPages: 1,
      partial: false,
    });
    expect(result?.pages).toEqual([{ page: null, text: "Line one.\n\nLine two." }]);
    expect(result?.charCount).toBe("Line one.\n\nLine two.".length);
  });

  it("rejects empty, binary and undecodable text files", async () => {
    const empty = tempFile("empty.txt", "   \n\t ");
    expect(await extractTextFile(empty, fs.statSync(empty).size)).toBeNull();

    const binary = tempFile(
      "fake.txt",
      Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x14, 0x00, 0x00, 0x00, 0x08]),
    );
    expect(await extractTextFile(binary, fs.statSync(binary).size)).toBeNull();

    const undecodable = tempFile("bad.txt", Buffer.alloc(64, 0xff));
    expect(await extractTextFile(undecodable, fs.statSync(undecodable).size)).toBeNull();
  });

  it("caps huge text files at the character limit and marks them partial", async () => {
    const file = tempFile("huge.txt", "photosynthesis ".repeat(45_000));
    const result = await extractTextFile(file, fs.statSync(file).size);
    expect(result).not.toBeNull();
    expect(result?.partial).toBe(true);
    expect(result?.charCount).toBeLessThanOrEqual(MAX_INDEX_CHARS);
    expect(result?.charCount).toBeGreaterThan(MAX_INDEX_CHARS - 20);
    expect(result?.pages).toHaveLength(1);
    expect(result?.pages[0].page).toBeNull();
  });
});

describe("PDF extraction", () => {
  it("extracts per-page text and page numbers", async () => {
    const pdf = makeTestPdf([
      "Mitochondria produce ATP through cellular respiration.",
      "The citric acid cycle takes place in the mitochondrial matrix.",
    ]);
    const file = tempFile("lab-report.pdf", pdf);
    const result = await extractPdfFile(file, pdf.length);
    expect(result).not.toBeNull();
    expect(result?.kind).toBe("pdf");
    expect(result?.totalPages).toBe(2);
    expect(result?.indexedPages).toBe(2);
    expect(result?.partial).toBe(false);
    expect(result?.pages.map((page) => page.page)).toEqual([1, 2]);
    expect(result?.pages[0].text).toContain("Mitochondria produce ATP");
    expect(result?.pages[1].text).toContain("citric acid cycle");
  });

  it("rejects oversized PDFs before reading them", async () => {
    await expect(
      extractPdfFile(path.join(tempDir, "missing.pdf"), MAX_INDEXABLE_FILE_BYTES + 1),
    ).rejects.toThrow(/too large to index/i);
  });
});
