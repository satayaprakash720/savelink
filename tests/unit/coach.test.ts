import { describe, expect, it } from "vitest";
import {
  buildLearningPlan,
  buildLearningSearchQuery,
  composeLearningReply,
  formatTopicLabel,
  matchItemsForTopic,
  pickLearningFramework,
} from "@/lib/coach";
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
    note: null,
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

const UI_DESIGN_ITEM = makeItem({
  id: "ui-1",
  title: "Designing Interfaces That Feel Effortless",
  summary: "A practical guide to visual hierarchy, layout grids and color contrast for interface designers.",
  keyPoints: ["Use a clear visual hierarchy on every screen."],
  keywords: ["ui design", "visual hierarchy", "typography"],
  note: "My UI design notes: visual hierarchy and typography make a screen feel calm. I still need to practise spacing and accessibility.",
  createdAt: "2026-01-12T10:00:00.000Z",
});

const SOURDOUGH_ITEM = makeItem({
  id: "bread-1",
  kind: "video",
  platform: "youtube",
  title: "Simple Sourdough Bread at Home",
  summary: "Today we bake a country sourdough loaf in a Dutch oven.",
  keywords: ["sourdough", "baking", "bread"],
  createdAt: "2026-01-11T10:00:00.000Z",
});

const WEB_ITEM = makeItem({
  id: "web-1",
  title: "React & CSS Grid Crash Course",
  summary: "Build responsive layouts with CSS Grid and reusable React components.",
  keyPoints: ["Use flexbox and grid for responsive design."],
  keywords: ["web development", "react", "css grid", "frontend"],
  note: "I practised CSS grid layouts today. Still confused about useEffect and testing.",
  createdAt: "2026-01-13T10:00:00.000Z",
});

describe("learning coach topic matching", () => {
  it("formats topic labels for display", () => {
    expect(formatTopicLabel("ui design")).toBe("UI design");
    expect(formatTopicLabel("ux design")).toBe("UX design");
    expect(formatTopicLabel("ui ux design")).toBe("UI/UX design");
    expect(formatTopicLabel("web development")).toBe("Web development");
    expect(formatTopicLabel("")).toBe("this topic");
  });

  it("picks a fitting framework and falls back to generic areas", () => {
    expect(pickLearningFramework("ui design").id).toBe("ui-design");
    expect(pickLearningFramework("ux design").id).toBe("ux-design");
    expect(pickLearningFramework("web development").id).toBe("web-development");
    expect(pickLearningFramework("python programming").id).toBe("programming");
    expect(pickLearningFramework("machine learning").id).toBe("data-ai");
    expect(pickLearningFramework("japanese").id).toBe("language-learning");
    expect(pickLearningFramework("digital marketing").id).toBe("business-marketing");
    expect(pickLearningFramework("quantum mechanics").id).toBe("general");
    expect(pickLearningFramework("quantum mechanics").areas.length).toBeGreaterThanOrEqual(5);
  });

  it("finds relevant saved items, including matches that live only in notes", () => {
    const matched = matchItemsForTopic([UI_DESIGN_ITEM, SOURDOUGH_ITEM], "ui design");
    expect(matched.map((entry) => entry.item.id)).toEqual(["ui-1"]);
    expect(matchItemsForTopic([UI_DESIGN_ITEM, SOURDOUGH_ITEM], "")).toEqual([]);
    expect(matchItemsForTopic([UI_DESIGN_ITEM], "quantum mechanics")).toEqual([]);
  });

  it("does not match short topics inside longer words like 'build' or 'guide'", () => {
    const builderItem = makeItem({
      id: "build-1",
      title: "How to Build a Weekly Guide",
      summary: "A guide to building habits and quiet routines.",
      keywords: ["habits", "routine"],
      note: "Building a routine helped me focus.",
    });
    expect(matchItemsForTopic([builderItem], "ui design")).toEqual([]);
    expect(matchItemsForTopic([builderItem], "ui")).toEqual([]);

    const realUiItem = makeItem({
      id: "ui-2",
      title: "UI notes",
      summary: "Interface polish for a design system.",
      keywords: ["ui"],
    });
    expect(matchItemsForTopic([builderItem, realUiItem], "ui").map((entry) => entry.item.id)).toEqual([
      "ui-2",
    ]);
  });

  it("builds a web search query for extra reading", () => {
    expect(buildLearningSearchQuery("ui design")).toBe("ui design core skills learning roadmap");
    expect(buildLearningSearchQuery("  ")).toBe("");
  });
});

describe("learning plan analysis", () => {
  it("analyses the user's notes and saved items for UI design", () => {
    const plan = buildLearningPlan("ui design", [UI_DESIGN_ITEM, SOURDOUGH_ITEM]);

    expect(plan.topic).toBe("UI design");
    expect(plan.level).toBe("building");
    expect(plan.levelLabel).toBe("Building momentum");
    expect(plan.stats).toEqual([
      { label: "Saved items", value: "1" },
      { label: "Your notes", value: "1" },
      { label: "Areas covered", value: "4/7" },
    ]);
    expect(plan.notes).toHaveLength(1);
    expect(plan.notes[0].title).toContain("Designing Interfaces");
    expect(plan.notes[0].excerpt).toContain("visual hierarchy");
    expect(plan.coveredAreas).toEqual(
      expect.arrayContaining([
        "Visual hierarchy & layout",
        "Typography & spacing",
        "Color & contrast",
        "Accessibility (WCAG)",
      ]),
    );
    expect(plan.strengths.join("\n")).toContain("you wrote about this in your note");
    expect(plan.gapAreas).toEqual(
      expect.arrayContaining([
        "Components & design systems",
        "Interaction & usability",
        "Critique & portfolio",
      ]),
    );
    expect(plan.gaps).toEqual(plan.gapAreas.slice(0, 4));
    expect(plan.nextSteps.length).toBeGreaterThanOrEqual(3);
    expect(plan.nextSteps.join("\n")).toContain("Components & design systems");
    expect(plan.nextSteps.join("\n")).toContain("Turn your 1 note on UI design into Recall cards");
    expect(plan.snapshot).toContain("1 saved item and 1 personal note about UI design");
    expect(plan.snapshot).toContain("4 of 7 areas");
    expect(plan.snapshot).not.toContain("Sourdough");
  });

  it("stays honest when nothing in the library covers the topic", () => {
    const plan = buildLearningPlan("ui design", [SOURDOUGH_ITEM]);

    expect(plan.level).toBe("starting");
    expect(plan.levelLabel).toBe("Starting out");
    expect(plan.stats).toEqual([
      { label: "Saved items", value: "0" },
      { label: "Your notes", value: "0" },
      { label: "Areas covered", value: "0/7" },
    ]);
    expect(plan.notes).toEqual([]);
    expect(plan.strengths).toEqual([]);
    expect(plan.gaps.length).toBeGreaterThanOrEqual(3);
    expect(plan.snapshot).toContain("Nothing in your saved links or notes covers UI design yet");
    expect(plan.nextSteps.join("\n")).toContain("Save one trusted beginner guide on UI design");
    expect(composeLearningReply(plan)).toContain("nothing on it is saved yet");

    const empty = buildLearningPlan("ui design", []);
    expect(empty.stats[0].value).toBe("0");
  });

  it("uses the right areas for other topics", () => {
    const plan = buildLearningPlan("web development", [WEB_ITEM]);
    expect(plan.coveredAreas).toEqual(
      expect.arrayContaining(["CSS layout & responsive design", "Components & state"]),
    );
    expect(plan.gapAreas).not.toContain("CSS layout & responsive design");
    expect(plan.notes[0].excerpt).toContain("CSS grid");
    expect(composeLearningReply(plan)).toContain("Web development");
  });

  it("caps suggestions and recommends the next review step when notes exist", () => {
    const itemWithNotes = makeItem({
      id: "notes-1",
      title: "Study Notes on Machine Learning",
      summary: "Covers statistics, data cleaning, model training and evaluation metrics for machine learning.",
      keywords: ["machine learning", "statistics", "model training", "evaluation"],
      note: "Machine learning notes: practise pandas data cleaning and check precision and recall.",
    });
    const plan = buildLearningPlan("machine learning", [itemWithNotes]);
    expect(plan.notes.length).toBeLessThanOrEqual(2);
    expect(plan.strengths.length).toBeLessThanOrEqual(4);
    expect(plan.gaps.length).toBeLessThanOrEqual(4);
    expect(plan.nextSteps.length).toBeLessThanOrEqual(4);
    expect(plan.nextSteps[plan.nextSteps.length - 1]).toContain("Recall cards");
    expect(plan.stats[0].value).toBe("1");
  });
});
