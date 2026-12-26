import { describe, expect, it } from "vitest";
import { detectIntent, localAssistantReply } from "@/lib/assistant";
import {
  composeLocalAnswer,
  questionTokens,
  sanitizeAnswerCitations,
  type KnowledgePassage,
} from "@/lib/knowledge";

function makePassage(overrides: Partial<KnowledgePassage> = {}): KnowledgePassage {
  return {
    ref: "S1",
    kind: "item",
    sourceId: "item-1",
    title: "Launch Retro Notes",
    content: "The launch checklist says the beta invites go out on Monday morning.",
    href: "/app/item/item-1",
    score: 1.5,
    lexicalScore: 2,
    ...overrides,
  };
}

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
    expect(single).toContain("Launch Retro Notes [S1]");

    const passages = [
      makePassage(),
      makePassage({
        ref: "S2",
        sourceId: "item-2",
        title: "Planning Notes",
        content: "Beta invites were delayed by a week last quarter.",
      }),
      makePassage({ ref: "S3", content: "Third snippet." }),
      makePassage({ ref: "S4", content: "Fourth snippet." }),
    ];
    const multiple = composeLocalAnswer("When do beta invites go out?", passages);
    expect(multiple).toContain("closest passages");
    expect(multiple).toContain("[S1]");
    expect(multiple).toContain("[S2]");
    expect(multiple).toContain("Planning Notes [S2]");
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
