import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth";
import { createGroup, joinGroupByCode } from "@/lib/groups";
import { insertItem } from "@/lib/items";
import { retrieveKnowledge } from "@/lib/knowledge";
import type { Analysis, PublicUser } from "@/lib/types";
import { setupTempDb, type TempDb } from "./helpers";

let db: TempDb;
let owner: PublicUser;
let other: PublicUser;

beforeAll(async () => {
  db = setupTempDb();
  process.env.OPENAI_API_KEY = "";

  const makeUser = (prefix: string) =>
    createUser({
      name: `Knowledge ${prefix}`,
      username: `knowledge-${prefix}`,
      email: `knowledge-${prefix}@test.local`,
      password: "password123",
    });
  owner = await makeUser("owner");
  other = await makeUser("other");
});

afterAll(() => {
  db.cleanup();
});

function makeAnalysis(overrides: Partial<Analysis> = {}): Analysis {
  return {
    platform: "website",
    kind: "article",
    title: "A saved link",
    creator: null,
    description: null,
    thumbnailUrl: null,
    transcript: null,
    transcriptSource: null,
    transcriptLanguage: null,
    summary: null,
    summaryEn: null,
    keyPoints: [],
    actionSteps: [],
    keywords: [],
    language: "en",
    embedding: null,
    status: "ready",
    statusMessage: null,
    ...overrides,
  };
}

describe("Ask Your Nest link retrieval", () => {
  it("retrieves saved links using existing access rules and never leaks private items", async () => {
    const personal = insertItem({
      userId: owner.id,
      groupId: null,
      url: "https://example.test/private-routine",
      canonicalUrl: "https://example.test/private-routine",
      note: null,
      analysis: makeAnalysis({
        title: "Private Routine",
        summary: "The privateperson routine is a secret morning stretch.",
        keywords: ["privateperson", "routine"],
      }),
    });

    const group = createGroup(owner.id, "Knowledge Team");
    const joined = joinGroupByCode(other.id, group.inviteCode);
    expect(joined.alreadyMember).toBe(false);
    const groupItem = insertItem({
      userId: owner.id,
      groupId: group.id,
      url: "https://example.test/kaizen-notes",
      canonicalUrl: "https://example.test/kaizen-notes",
      note: null,
      analysis: makeAnalysis({
        title: "Kaizen Notes",
        summary: "Kaizen means continuous small improvements every day.",
        keyPoints: ["Ask the team for one small improvement each week."],
        keywords: ["kaizen", "improvement"],
      }),
    });

    // A group member can ask about the shared link and gets a clickable source.
    const groupResult = await retrieveKnowledge(other.id, "What does kaizen mean?");
    expect(groupResult.passages.length).toBeGreaterThan(0);
    const groupPassage = groupResult.passages.find((passage) => passage.sourceId === groupItem.id);
    expect(groupPassage).toBeDefined();
    expect(groupPassage).toMatchObject({
      kind: "item",
      title: "Kaizen Notes",
      href: `/app/item/${groupItem.id}`,
    });
    expect(groupPassage?.content).toContain("continuous small improvements");
    const groupSource = groupResult.sources.find((source) => source.ref === groupPassage?.ref);
    expect(groupSource).toMatchObject({
      kind: "item",
      itemId: groupItem.id,
      href: `/app/item/${groupItem.id}`,
      title: "Kaizen Notes",
    });

    // The owner's personal link stays invisible to the other user (and vice versa).
    const otherPrivate = await retrieveKnowledge(other.id, "What is the privateperson routine?");
    expect(otherPrivate.passages.filter((p) => p.sourceId === personal.id)).toEqual([]);
    expect(otherPrivate.passages).toEqual([]);

    const ownerPrivate = await retrieveKnowledge(owner.id, "What is the privateperson routine?");
    const ownerPassage = ownerPrivate.passages.find((passage) => passage.sourceId === personal.id);
    expect(ownerPassage).toMatchObject({ kind: "item", title: "Private Routine" });
    expect(ownerPassage?.content).toContain("secret morning stretch");
  });
});
