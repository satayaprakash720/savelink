import { lexicalScore, tokenizeQuery } from "@/lib/search";
import type { AssistantCoachNote, AssistantCoachPlan, Item } from "@/lib/types";

/**
 * Local learning coach: turns the user's own saved links, notes and metadata
 * into a topic-specific knowledge check-in. Everything here is deterministic
 * and works without an AI key or network access.
 */

export type LearningArea = {
  label: string;
  keywords: string[];
  /** One concrete next step when this area is not covered yet. */
  action: string;
};

type Framework = {
  id: string;
  match: RegExp;
  areas: LearningArea[];
};

function area(label: string, keywords: string[], action: string): LearningArea {
  return { label, keywords, action };
}

const UI_DESIGN_AREAS: LearningArea[] = [
  area(
    "Visual hierarchy & layout",
    ["hierarchy", "layout", "grid", "composition", "alignment", "whitespace", "balance", "wireframe"],
    "Redesign one screen on a 12-column grid and note where your eye lands first, second and third.",
  ),
  area(
    "Typography & spacing",
    ["typography", "font", "fonts", "typeface", "line-height", "leading", "tracking", "readability", "spacing"],
    "Set a 3-step type scale (heading, body, caption) and check line length and spacing on one real page.",
  ),
  area(
    "Color & contrast",
    ["color", "colors", "colour", "palette", "contrast", "hue", "saturation", "dark mode"],
    "Build a 5-color palette (background, surface, text, accent, danger) and check every text pair for contrast.",
  ),
  area(
    "Components & design systems",
    ["component", "components", "design system", "design token", "tokens", "figma", "auto layout", "variants"],
    "Turn your three most-used components into reusable variants with default, hover and disabled states.",
  ),
  area(
    "Interaction & usability",
    ["interaction", "usability", "user flow", "prototype", "prototyping", "micro-interaction", "motion", "feedback"],
    "Prototype one key flow end to end and note every extra click, dead end or confusing label.",
  ),
  area(
    "Accessibility (WCAG)",
    ["accessibility", "a11y", "wcag", "screen reader", "keyboard", "focus state", "alt text", "aria"],
    "Run a keyboard-only and contrast pass on one screen and fix the first three issues you find.",
  ),
  area(
    "Critique & portfolio",
    ["critique", "case study", "portfolio", "redesign", "heuristic", "design review", "before and after"],
    "Write a short case study of your best piece: problem, constraints, two decisions, and what you would change.",
  ),
];

const FRAMEWORKS: Framework[] = [
  {
    id: "ui-design",
    match: /\b(?:ui|user\s+interface|interface|visual|graphic|interaction)\s+design\b|\bui\b|\bfigma\b/,
    areas: UI_DESIGN_AREAS,
  },
  {
    id: "ux-design",
    match: /\b(?:ux|user\s+experience|product\s+design|service\s+design)\b/,
    areas: [
      area(
        "User research",
        ["user research", "interview", "interviews", "survey", "persona", "user need", "discovery"],
        "Talk to two real users and save a one-line insight for each interview.",
      ),
      area(
        "Information architecture & flows",
        ["information architecture", "user flow", "journey map", "sitemap", "navigation", "flow"],
        "Map one end-to-end user flow, then cut every screen or step that does not earn its place.",
      ),
      area(
        "Wireframing & prototyping",
        ["wireframe", "prototype", "prototyping", "figma", "low fidelity", "mockup"],
        "Turn one flow into a clickable low-fidelity prototype and test it with someone unfamiliar with it.",
      ),
      area(
        "Usability testing",
        ["usability", "usability test", "user testing", "test script", "task completion", "observation"],
        "Run a 3-person usability test with one clear task and record where each person hesitates.",
      ),
      area(
        "Interaction design",
        ["interaction", "micro-interaction", "motion", "state", "error state", "empty state"],
        "Design the empty, loading, error and success states for one core screen.",
      ),
      area(
        "Accessibility & inclusive design",
        ["accessibility", "a11y", "wcag", "screen reader", "keyboard", "contrast", "inclusive"],
        "Run a keyboard-only pass on your main flow and fix the first three blockers.",
      ),
      area(
        "UX metrics & case studies",
        ["metric", "metrics", "case study", "portfolio", "kpi", "conversion", "success rate"],
        "Write a short case study with the problem, the research, the decisions and one measurable outcome.",
      ),
    ],
  },
  {
    id: "web-development",
    match:
      /\b(?:web\s+(?:design|designer|development|dev)|front-?end|html|css|javascript|typescript|react|next\.?js|vue|angular|tailwind|webflow|full-?stack|web\s+apps?)\b/,
    areas: [
      area(
        "Semantic HTML",
        ["html", "semantic", "accessibility", "forms", "landmarks"],
        "Rebuild one page using semantic landmarks (header, nav, main, section, footer) and proper form labels.",
      ),
      area(
        "CSS layout & responsive design",
        ["css", "flexbox", "grid", "responsive", "media quer", "layout", "mobile-first"],
        "Rebuild one existing layout with CSS Grid or Flexbox so it works at 390 px and 1440 px.",
      ),
      area(
        "JavaScript fundamentals",
        ["javascript", "typescript", "function", "closure", "async", "promise", "array methods", "dom"],
        "Write a short script that fetches and filters real data, then refactor it into small functions.",
      ),
      area(
        "Components & state",
        ["component", "components", "state", "react", "props", "hooks", "reusable"],
        "Build one reusable component with loading, empty and error states and use it twice.",
      ),
      area(
        "Accessibility & performance",
        ["accessibility", "a11y", "performance", "lighthouse", "core web vitals", "keyboard", "contrast"],
        "Run Lighthouse on one page and fix the two highest-impact accessibility or performance findings.",
      ),
      area(
        "Testing & debugging",
        ["test", "testing", "unit test", "debug", "debugging", "devtools", "error handling"],
        "Add one automated test for the most important user path and reproduce one bug with DevTools first.",
      ),
      area(
        "Projects & deployment",
        ["deploy", "deployment", "vercel", "netlify", "project", "portfolio", "git", "github"],
        "Ship a small project to a live URL and write a short README explaining one trade-off you made.",
      ),
    ],
  },
  {
    id: "programming",
    match:
      /\b(?:programming|coding|software\s+(?:engineering|development|dev)|python|java\b|kotlin|swift|ruby|golang|c\+\+|c#|rust|algorithms?|data\s+structures?|computer\s+science|backend|back-?end|node\.?js)\b/,
    areas: [
      area(
        "Language fundamentals",
        ["syntax", "variable", "function", "loop", "types", "basics", "fundamentals"],
        "Write a small program from scratch in your language and explain each line in a comment.",
      ),
      area(
        "Data structures & algorithms",
        ["array", "hash map", "linked list", "tree", "graph", "sorting", "searching", "complexity", "big o", "algorithm"],
        "Solve two easy problems using the right data structure and state their time complexity out loud.",
      ),
      area(
        "Problem solving & debugging",
        ["debug", "debugging", "problem solving", "error", "breakpoint", "test case"],
        "Take one failing problem, write down the smallest input that reproduces it and fix it step by step.",
      ),
      area(
        "Version control & collaboration",
        ["git", "github", "branch", "pull request", "code review", "commit"],
        "Create a branch, make a small change, open a pull request and review your own diff before merging.",
      ),
      area(
        "Testing & code quality",
        ["test", "testing", "unit test", "refactor", "clean code", "lint", "readability"],
        "Add a unit test for the trickiest function you wrote this week, then refactor it until the test is boring.",
      ),
      area(
        "Systems & architecture",
        ["architecture", "database", "api", "system design", "caching", "queue", "deployment", "docker"],
        "Sketch the architecture of a simple app you use: client, API, database, and one failure point.",
      ),
      area(
        "Projects & reading code",
        ["project", "portfolio", "open source", "read code", "clone", "build"],
        "Read one small open-source module top to bottom and write a 3-line summary of how it fits together.",
      ),
    ],
  },
  {
    id: "data-ai",
    match:
      /\b(?:data\s+(?:science|analysis|analytics|engineering)|machine\s+learning|deep\s+learning|\bml\b|\bai\b|artificial\s+intelligence|statistics|sql|pandas|analytics|prompt\s+engineering)\b/,
    areas: [
      area(
        "Statistics & probability",
        ["statistics", "probability", "distribution", "mean", "median", "hypothesis", "variance", "sample"],
        "Explain mean vs median vs outlier using one real dataset you care about.",
      ),
      area(
        "Data wrangling",
        ["pandas", "sql", "csv", "cleaning", "data cleaning", "etl", "dataframe", "query"],
        "Clean one messy dataset and document every assumption you made about missing values.",
      ),
      area(
        "Data visualization",
        ["visualization", "chart", "plot", "matplotlib", "dashboard", "tableau", "power bi"],
        "Turn one dataset into a single chart with a clear takeaway title, then remove everything that doesn't support it.",
      ),
      area(
        "Machine learning fundamentals",
        ["machine learning", "model", "regression", "classification", "overfitting", "training", "feature", "neural network"],
        "Train a simple baseline model, then compare it against one improvement and record why it helped.",
      ),
      area(
        "Evaluation & ethics",
        ["evaluation", "metrics", "precision", "recall", "bias", "ethics", "fairness", "validation"],
        "Pick the metric that matches the real goal and write down one way your model could be unfairly wrong.",
      ),
      area(
        "Deployment & tooling",
        ["deploy", "api", "docker", "mlops", "pipeline", "notebook", "gpu", "cloud"],
        "Package one notebook into a small script or API endpoint someone else can run.",
      ),
      area(
        "Domain projects",
        ["project", "portfolio", "case study", "competition", "kaggle"],
        "Finish one small end-to-end project: question, data, model, result, and what you would do next.",
      ),
    ],
  },
  {
    id: "language-learning",
    match:
      /\b(?:english|japanese|korean|chinese|mandarin|spanish|french|german|hindi|burmese|myanmar|thai|language|vocabulary|grammar|speaking|ielts|toefl)\b/,
    areas: [
      area(
        "High-frequency vocabulary",
        ["vocabulary", "words", "flashcard", "flashcards", "anki", "phrase", "phrases"],
        "Learn 20 high-frequency phrases for one everyday situation and use them in a short dialogue.",
      ),
      area(
        "Grammar in context",
        ["grammar", "tense", "sentence", "pattern", "structure"],
        "Take three sentences you actually use and write each one in the past, present and future.",
      ),
      area(
        "Listening",
        ["listening", "podcast", "audio", "video", "shadowing", "accent"],
        "Shadow a 2-minute clip: listen once for meaning, then repeat sentence by sentence.",
      ),
      area(
        "Speaking",
        ["speaking", "conversation", "pronunciation", "speak", "fluency"],
        "Record a 60-second answer to one question, listen back, and note one thing to improve.",
      ),
      area(
        "Reading",
        ["reading", "read", "article", "story", "book"],
        "Read one short article a day and save two new words with the sentence you found them in.",
      ),
      area(
        "Writing",
        ["writing", "write", "essay", "journal", "diary"],
        "Write a 5-sentence journal entry and ask someone (or Nest) to point out one recurring mistake.",
      ),
      area(
        "Spaced review",
        ["review", "spaced repetition", "recall", "practice", "habit"],
        "Turn today's new words into Recall cards and review them again tomorrow and in three days.",
      ),
    ],
  },
  {
    id: "business-marketing",
    match:
      /\b(?:marketing|business|startup|entrepreneur\w*|sales|branding|brand|seo|content\s+strategy|product\s+management|finance|investing|e-?commerce)\b/,
    areas: [
      area(
        "Customer & market research",
        ["customer", "market research", "interview", "audience", "persona", "problem", "demand"],
        "Talk to three potential customers and write down the exact words they use to describe the problem.",
      ),
      area(
        "Positioning & messaging",
        ["positioning", "messaging", "value proposition", "brand", "branding", "story", "audience"],
        "Write a one-sentence value proposition for one specific person and test it on three people.",
      ),
      area(
        "Channels & distribution",
        ["channel", "channels", "seo", "social", "email", "ads", "funnel", "content"],
        "Pick one channel, publish one focused piece, and record how people found it.",
      ),
      area(
        "Pricing & metrics",
        ["pricing", "price", "revenue", "metric", "metrics", "kpi", "conversion", "retention"],
        "Define the one number that matters this month and check it weekly against a baseline.",
      ),
      area(
        "Experiments & iteration",
        ["experiment", "a/b test", "test", "experiment", "launch", "iterate", "feedback"],
        "Run one small experiment with a clear hypothesis and a pass/fail number decided in advance.",
      ),
      area(
        "Operations & finance",
        ["finance", "budget", "cash flow", "operations", "process", "unit economics", "cost"],
        "Map your basic unit economics (cost to deliver vs price) on one page.",
      ),
      area(
        "Cases & storytelling",
        ["case study", "case studies", "portfolio", "story", "pitch", "deck"],
        "Write one short case study: the situation, what you tried, the result and what you learned.",
      ),
    ],
  },
  {
    id: "productivity-learning",
    match:
      /\b(?:productivity|time\s+management|habit|habits|focus|note-?taking|study\s+(?:skills|habits|techniques)|memory|memorization|deep\s+work)\b/,
    areas: [
      area(
        "Habits & routines",
        ["habit", "routine", "morning", "schedule", "consistency", "daily"],
        "Anchor one small habit to an existing daily cue and track it for seven days.",
      ),
      area(
        "Prioritisation",
        ["priority", "priorities", "important", "eisenhower", "planning", "goals", "goal"],
        "Choose the one task that would make today a win and schedule it before anything else.",
      ),
      area(
        "Deep work & attention",
        ["deep work", "focus", "distraction", "pomodoro", "attention", "phone", "multitasking"],
        "Block a 45-minute phone-free session for one demanding task and note what pulled your attention.",
      ),
      area(
        "Note-taking & knowledge capture",
        ["note", "notes", "note-taking", "summary", "summarize", "second brain", "knowledge", "link"],
        "Summarize one saved link in your own words and connect it to something you already know.",
      ),
      area(
        "Review & spaced repetition",
        ["review", "recall", "spaced repetition", "flashcard", "flashcards", "anki", "retrieval"],
        "Turn this week's notes into three Recall cards and review them tomorrow and in three days.",
      ),
      area(
        "Task tracking & planning",
        ["task", "todo", "to-do", "tracker", "kanban", "project", "deadline"],
        "Keep one visible list of the next three actions instead of a long backlog, and review it every morning.",
      ),
      area(
        "Reflection & energy",
        ["reflection", "journal", "sleep", "energy", "break", "burnout", "review"],
        "Write a 3-line end-of-day review: what worked, what drained you, and one change for tomorrow.",
      ),
    ],
  },
  {
    id: "design",
    match: /\bdesign(?:er|ing)?\b/,
    areas: UI_DESIGN_AREAS,
  },
];

const GENERIC_AREAS: LearningArea[] = [
  area(
    "Core concepts & vocabulary",
    ["fundamental", "fundamentals", "basics", "principle", "principles", "concept", "concepts", "theory", "introduction", "overview", "glossary"],
    "Save one beginner-friendly overview and write plain-language definitions of its five core concepts.",
  ),
  area(
    "Hands-on practice",
    ["practice", "exercise", "exercises", "project", "projects", "hands-on", "tutorial", "workout", "drill"],
    "Schedule two short practice sessions this week and save what you build or solve.",
  ),
  area(
    "Examples & case studies",
    ["case study", "case studies", "example", "examples", "teardown", "breakdown", "benchmark", "review"],
    "Collect two strong real-world examples and note what makes each one work.",
  ),
  area(
    "Tools & workflows",
    ["tool", "tools", "workflow", "process", "software", "setup", "template", "checklist", "framework"],
    "Pick one tool or workflow, save a quick-start guide, and document your own setup.",
  ),
  area(
    "Feedback & reflection",
    ["feedback", "critique", "reflection", "journal", "retrospective", "mistake", "improve", "progress"],
    "Share one piece of work for feedback and write down one thing you will change next time.",
  ),
  area(
    "Teaching & real-world application",
    ["teach", "explain", "apply", "application", "real-world", "presentation", "project"],
    "Explain the topic in your own words in a note, or apply it to one real task this week.",
  ),
];

const ACRONYMS = new Set([
  "ui", "ux", "ai", "ml", "css", "html", "js", "ts", "api", "sql", "aws", "seo", "php",
  "ios", "gpu", "kpi", "etl", "wcag", "a11y", "figma", "csv",
]);

/** Turns a lowercased topic such as "ui design" into a presentable "UI design". */
export function formatTopicLabel(topic: string): string {
  const clean = topic.replace(/\s+/g, " ").trim();
  if (!clean) return "this topic";
  const words = clean.split(" ").map((word, index) => {
    const lower = word.toLowerCase();
    if (ACRONYMS.has(lower)) return lower.toUpperCase();
    if (index === 0) return lower.charAt(0).toUpperCase() + lower.slice(1);
    return lower;
  });
  return words.join(" ").replace(/\bUI UX\b/, "UI/UX");
}

/** Trims a trailing "notes"/"knowledge" only when something remains ("ui design notes" -> "ui design"). */
export function cleanLearningTopic(topic: string): string {
  const trimmed = topic.trim();
  const shortened = trimmed.replace(/\s+(?:notes?|knowledge)$/i, "").trim();
  return shortened || trimmed;
}

export function pickLearningFramework(topic: string): { id: string; areas: LearningArea[] } {
  const clean = topic.toLowerCase();
  for (const framework of FRAMEWORKS) {
    if (framework.match.test(clean)) return { id: framework.id, areas: framework.areas };
  }
  return { id: "general", areas: GENERIC_AREAS };
}

export type TopicMatch = {
  item: Item;
  score: number;
};

/** Saved links/videos (with their notes) that are relevant to a topic. */
export function matchItemsForTopic(items: Item[], topic: string): TopicMatch[] {
  const clean = topic.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const tokens = tokenizeQuery(clean);
  if (!tokens.length) return [];
  const phrase = clean.toLowerCase();
  const matches: TopicMatch[] = [];
  for (const item of items) {
    const lexical = lexicalScore(item, clean);
    const haystack = [
      item.title,
      item.summary,
      item.summaryEn,
      item.description,
      item.note,
      item.keywords.join(" "),
      item.keyPoints.join(" "),
      item.actionSteps.join(" "),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    // lexicalScore uses substring matching, so a two-letter topic like "ui"
    // would otherwise match "build" or "guide". Require at least one topic
    // word to start at a real word boundary inside the item.
    const boundaryHit = tokens.some((token) => hasWordStart(haystack, token));
    if (!boundaryHit) continue;
    const phraseHit = phrase.length >= 3 && haystack.includes(phrase);
    const score = lexical.score + (phraseHit ? 2.5 : 0);
    if (score > 0) matches.push({ item, score });
  }
  return matches.sort(
    (a, b) => b.score - a.score || b.item.createdAt.localeCompare(a.item.createdAt),
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** True when `token` starts a word (prefix match, so "design" still hits "designing"). */
function hasWordStart(text: string, token: string): boolean {
  if (!token) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(token)}`, "i").test(text);
}

function keywordHit(text: string, keyword: string): boolean {
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(keyword)}([^a-z0-9]|$)`, "i");
  return pattern.test(text);
}

function itemText(item: Item): string {
  return [
    item.title,
    item.summary,
    item.summaryEn,
    item.description,
    item.note,
    item.keywords.join(" "),
    item.keyPoints.join(" "),
    item.actionSteps.join(" "),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function clipText(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

function shortTitle(title: string, max = 52): string {
  return clipText(title || "Saved link", max);
}

function clipNoteAroundTopic(note: string, topic: string, tokens: string[], max = 150): string {
  const clean = note.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const lower = clean.toLowerCase();
  let hit = -1;
  for (const needle of [topic.toLowerCase(), ...tokens]) {
    if (needle.length < 2) continue;
    const index = lower.indexOf(needle);
    if (index >= 0 && (hit === -1 || index < hit)) hit = index;
  }
  if (hit === -1) return `${clean.slice(0, max - 1).trimEnd()}…`;
  const start = Math.max(0, hit - 44);
  const slice = clean.slice(start, start + max).trim();
  return `${start > 0 ? "…" : ""}${slice}${start + max < clean.length ? "…" : ""}`;
}

type AreaEvaluation = {
  area: LearningArea;
  evidence: Item[];
  noteEvidence: Item | null;
};

function evaluateArea(areaDef: LearningArea, matches: TopicMatch[]): AreaEvaluation {
  const evidence: Item[] = [];
  let noteEvidence: Item | null = null;
  for (const { item } of matches) {
    const hit = areaDef.keywords.some((keyword) => keywordHit(itemText(item), keyword));
    if (!hit) continue;
    evidence.push(item);
    if (
      !noteEvidence &&
      item.note &&
      areaDef.keywords.some((keyword) => keywordHit(item.note ?? "", keyword))
    ) {
      noteEvidence = item;
    }
  }
  return { area: areaDef, evidence, noteEvidence };
}

function levelFor(
  matchCount: number,
  noteCount: number,
  coverageRatio: number,
): AssistantCoachPlan["level"] {
  if (matchCount === 0) return "starting";
  if (matchCount >= 3 && coverageRatio >= 0.5 && noteCount > 0) return "strong";
  if (matchCount >= 4 && coverageRatio >= 0.6) return "strong";
  return "building";
}

const LEVEL_LABELS: Record<AssistantCoachPlan["level"], string> = {
  starting: "Starting out",
  building: "Building momentum",
  strong: "Strong base",
};

/**
 * Builds a knowledge check-in for a topic from the user's own saved links,
 * notes, and metadata. Never throws and never invents saved items.
 */
export function buildLearningPlan(topic: string, items: Item[]): AssistantCoachPlan {
  const cleanTopic = topic.replace(/\s+/g, " ").trim();
  const topicLabel = formatTopicLabel(cleanTopic);
  const tokens = tokenizeQuery(cleanTopic);
  const matches = matchItemsForTopic(items, cleanTopic);
  const framework = pickLearningFramework(cleanTopic);

  const evaluations = framework.areas.map((definition) => evaluateArea(definition, matches));
  const covered = evaluations.filter((entry) => entry.evidence.length > 0);
  const uncovered = evaluations.filter((entry) => entry.evidence.length === 0);
  const coverageRatio = evaluations.length > 0 ? covered.length / evaluations.length : 0;

  const notes: AssistantCoachNote[] = matches
    .filter(({ item }) => Boolean(item.note && item.note.trim()))
    .slice(0, 2)
    .map(({ item }) => ({
      title: shortTitle(item.title, 60),
      excerpt: clipNoteAroundTopic(item.note ?? "", cleanTopic, tokens),
    }));
  const noteCount = matches.filter(({ item }) => Boolean(item.note && item.note.trim())).length;

  const strengths: string[] = [];
  for (const entry of covered.slice(0, 4)) {
    if (entry.noteEvidence) {
      strengths.push(
        `${entry.area.label} — you wrote about this in your note on “${shortTitle(entry.noteEvidence.title, 44)}”.`,
      );
    } else {
      strengths.push(
        `${entry.area.label} — covered in “${shortTitle(entry.evidence[0].title, 44)}”.`,
      );
    }
  }
  if (strengths.length === 0 && matches.length > 0) {
    strengths.push(
      `You saved ${matches.length === 1 ? "one relevant link" : `${matches.length} relevant links`}, but ${matches.length === 1 ? "it doesn't map" : "they don't map"} to the core areas yet.`,
    );
  }

  const gaps = uncovered.slice(0, 4).map((entry) => entry.area.label);
  if (gaps.length === 0) {
    gaps.push("No obvious gaps across the core areas — go deeper with a real project.");
  }

  const nextSteps: string[] = [];
  for (const entry of uncovered.slice(0, 3)) {
    nextSteps.push(`${entry.area.label}: ${entry.area.action}`);
  }
  if (uncovered.length === 0) {
    nextSteps.push(
      `Apply ${topicLabel}: pick one real task this week and deliberately use at least three of the areas above.`,
    );
    nextSteps.push(
      "Ask someone for feedback on the result and save the critique as a note so future check-ins can track it.",
    );
  }
  if (noteCount > 0) {
    nextSteps.push(
      `Turn your ${noteCount} note${noteCount === 1 ? "" : "s"} on ${topicLabel} into Recall cards and review them in two days.`,
    );
  } else if (matches.length > 0) {
    nextSteps.push(
      `Add a one-line note to “${shortTitle(matches[0].item.title, 46)}” saying what you will use it for — it sharpens the next check-in.`,
    );
  } else {
    nextSteps.push(
      `Save one trusted beginner guide on ${topicLabel} and add a one-line goal note; then ask Nest again to see your progress.`,
    );
  }

  const level = levelFor(matches.length, noteCount, coverageRatio);
  const coveredLabels = covered.map((entry) => entry.area.label);

  let snapshot: string;
  if (matches.length === 0) {
    snapshot = `Nothing in your saved links or notes covers ${topicLabel} yet. This path starts with the essentials and a first resource to save.`;
  } else {
    const evidenceSentence = `${matches.length} saved ${matches.length === 1 ? "item" : "items"} and ${noteCount} personal ${noteCount === 1 ? "note" : "notes"} about ${topicLabel}`;
    if (covered.length === 0) {
      snapshot = `I found ${evidenceSentence}, but none of the core areas are clearly covered yet. Use the path below to fill the gaps.`;
    } else if (uncovered.length === 0) {
      snapshot = `I found ${evidenceSentence}. You already cover all ${evaluations.length} core areas, so the next step is applying them in real work.`;
    } else {
      const strongPart = coveredLabels.slice(0, 2).join(" and ");
      snapshot = `I found ${evidenceSentence}. You already cover ${strongPart} (${covered.length} of ${evaluations.length} areas); the clearest gaps are ${gaps.slice(0, 3).join(", ")}.`;
    }
  }

  return {
    topic: topicLabel,
    level,
    levelLabel: LEVEL_LABELS[level],
    snapshot,
    stats: [
      { label: "Saved items", value: String(matches.length) },
      { label: "Your notes", value: String(noteCount) },
      { label: "Areas covered", value: `${covered.length}/${evaluations.length}` },
    ],
    notes,
    strengths,
    gaps,
    coveredAreas: coveredLabels,
    gapAreas: uncovered.map((entry) => entry.area.label),
    nextSteps: nextSteps.slice(0, 4),
  };
}

/** Web query used to fetch optional extra reading for a learning request. */
export function buildLearningSearchQuery(topic: string): string {
  const clean = topic.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  return `${clean} core skills learning roadmap`;
}

/** Short chat reply that introduces the structured plan card. */
export function composeLearningReply(plan: AssistantCoachPlan): string {
  if (plan.stats[0]?.value === "0") {
    return `I checked your library for ${plan.topic} — nothing on it is saved yet, so I mapped a starter path. Save one good resource per step and ask me again to track your progress.`;
  }
  return `I read through your saved items and notes on ${plan.topic}. ${plan.snapshot}`.replace(/\s+/g, " ").trim();
}
