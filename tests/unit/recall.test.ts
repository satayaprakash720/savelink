import { describe, expect, it } from "vitest";
import {
  buildRecallCards,
  shuffleRecallCards,
  type RecallSource,
} from "@/lib/recall";

function source(overrides: Partial<RecallSource> = {}): RecallSource {
  return {
    id: "item-1",
    title: "Deep Work: How Focus Builds Better Results",
    summary: "Deep work is the ability to focus without distraction.",
    keyPoints: ["One", "Two", "Three", "Four"],
    keywords: ["focus", "habits", "study", "notebook", "extra"],
    platform: "website",
    kind: "article",
    url: "https://example.com/deep-work",
    groupName: null,
    ...overrides,
  };
}

describe("buildRecallCards", () => {
  it("builds a card from a summarized item and trims its lists", () => {
    const cards = buildRecallCards([source()]);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      id: "item-1",
      itemId: "item-1",
      title: "Deep Work: How Focus Builds Better Results",
      summary: "Deep work is the ability to focus without distraction.",
      keyPoints: ["One", "Two", "Three"],
      keywords: ["focus", "habits", "study", "notebook"],
      platform: "website",
      kind: "article",
      groupName: null,
    });
  });

  it("skips items without a usable summary, dedupes ids and cleans blanks", () => {
    const cards = buildRecallCards([
      source({ id: "empty", summary: "   " }),
      source({ id: "none", summary: null }),
      source({
        id: "good",
        title: "  Myanmar reading  ",
        keyPoints: ["  ", "Keep this"],
        keywords: ["  ", "စာအုပ်"],
        groupName: "Weekend Builders",
      }),
      source({ id: "good", title: "Duplicate" }),
    ]);

    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      id: "good",
      title: "Myanmar reading",
      keyPoints: ["Keep this"],
      keywords: ["စာအုပ်"],
      groupName: "Weekend Builders",
    });
  });

  it("falls back to a readable title when the title is blank", () => {
    const cards = buildRecallCards([source({ title: "   " })]);
    expect(cards[0].title).toBe("Untitled link");
  });
});

describe("shuffleRecallCards", () => {
  const cards = buildRecallCards([
    source({ id: "a" }),
    source({ id: "b" }),
    source({ id: "c" }),
    source({ id: "d" }),
  ]);

  it("returns a new order without mutating the input", () => {
    const randomValues = [0.1, 0.7, 0.3];
    let call = 0;
    const shuffled = shuffleRecallCards(cards, () => randomValues[call++]);

    expect(shuffled.map((card) => card.id)).toEqual(["b", "d", "c", "a"]);
    expect(cards.map((card) => card.id)).toEqual(["a", "b", "c", "d"]);
    expect(shuffled).not.toBe(cards);
  });

  it("always keeps every card when using real randomness", () => {
    const shuffled = shuffleRecallCards(cards);
    expect(shuffled.map((card) => card.id).sort()).toEqual(["a", "b", "c", "d"]);
  });
});
