import type { ItemKind, Platform } from "@/lib/types";

/** Only the fields a flash card needs. Keeps the client payload small. */
export type RecallSource = {
  id: string;
  title: string;
  summary: string | null;
  keyPoints: string[];
  keywords: string[];
  platform: Platform;
  kind: ItemKind;
  url: string;
  groupName: string | null;
};

export type RecallCard = {
  id: string;
  itemId: string;
  title: string;
  summary: string;
  keyPoints: string[];
  keywords: string[];
  platform: Platform;
  kind: ItemKind;
  url: string;
  groupName: string | null;
};

const MAX_KEY_POINTS = 3;
const MAX_KEYWORDS = 4;

/**
 * One card per saved link that actually has a summary.
 * Links that still need a transcript are left out until they are ready.
 */
export function buildRecallCards(items: RecallSource[]): RecallCard[] {
  const seen = new Set<string>();
  const cards: RecallCard[] = [];

  for (const item of items) {
    const summary = item.summary?.trim();
    if (!summary || seen.has(item.id)) continue;
    seen.add(item.id);

    const title = item.title.trim() || "Untitled link";
    cards.push({
      id: item.id,
      itemId: item.id,
      title,
      summary,
      keyPoints: item.keyPoints
        .map((point) => point.trim())
        .filter(Boolean)
        .slice(0, MAX_KEY_POINTS),
      keywords: item.keywords
        .map((keyword) => keyword.trim())
        .filter(Boolean)
        .slice(0, MAX_KEYWORDS),
      platform: item.platform,
      kind: item.kind,
      url: item.url,
      groupName: item.groupName,
    });
  }

  return cards;
}

/** Fisher–Yates shuffle. Returns a new array and never mutates the input. */
export function shuffleRecallCards(
  cards: RecallCard[],
  random: () => number = Math.random,
): RecallCard[] {
  const result = [...cards];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}
