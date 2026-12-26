import { describe, expect, it } from "vitest";
import { buildBookmarklet, parseTagInput } from "@/lib/share";

describe("share helpers", () => {
  it("builds a bookmarklet that opens /save with url and title", () => {
    const code = buildBookmarklet("https://linknest.example/");
    expect(code.startsWith("javascript:")).toBe(true);
    expect(code).toContain("https://linknest.example/save?autosave=1&url=");
    expect(code).toContain("encodeURIComponent(location.href)");
    expect(code).toContain("encodeURIComponent(document.title)");
  });

  it("normalizes comma, semicolon and hash separated tags", () => {
    expect(parseTagInput("Study, #ai; study ,  recipe ,,")).toEqual(["Study", "ai", "recipe"]);
    expect(parseTagInput("")).toEqual([]);
  });
});
