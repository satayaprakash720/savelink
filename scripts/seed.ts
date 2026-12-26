import fs from "node:fs";
import path from "node:path";
import { createUser } from "@/lib/auth";
import { closeAllDbs, getDb, getDbPath, SEED_SOURCE_URLS } from "@/lib/db";
import { addMemberDirectly, createGroup, listGroupsForUser } from "@/lib/groups";
import { findDuplicateItem, insertItem } from "@/lib/items";
import type { Analysis } from "@/lib/types";

for (const file of [".env.local", ".env"]) {
  const full = path.join(process.cwd(), file);
  if (fs.existsSync(full)) {
    try {
      process.loadEnvFile(full);
    } catch {
      // ignore unreadable env files
    }
    break;
  }
}

const DEMO_EMAIL = "demo@linknest.app";
const DEMO_PASSWORD = "demo1234";
const FRIEND_EMAIL = "friend@linknest.app";
const FRIEND_PASSWORD = "friend1234";

function daysAgo(days: number, hours = 0): string {
  return new Date(Date.now() - (days * 24 + hours) * 60 * 60 * 1000).toISOString();
}

async function ensureUser(name: string, email: string, password: string) {
  const existing = getDb().prepare("SELECT id, name, email, created_at FROM users WHERE email = ?").get(email) as
    | { id: string; name: string; email: string; created_at: string }
    | undefined;
  if (existing) {
    return { id: existing.id, name: existing.name, email: existing.email, createdAt: existing.created_at, created: false };
  }
  const user = await createUser({ name, email, password });
  return { ...user, created: true };
}

function backdateItem(itemId: string, createdAt: string) {
  getDb()
    .prepare("UPDATE items SET created_at = ?, updated_at = ? WHERE id = ?")
    .run(createdAt, createdAt, itemId);
}

type SeedItem = {
  userId: string;
  groupId: string | null;
  url: string;
  canonicalUrl: string;
  note: string | null;
  ageDays: number;
  analysis: Analysis;
};

function seedItem(input: SeedItem): boolean {
  if (findDuplicateItem(input.canonicalUrl, input.userId, input.groupId)) return false;
  const created = insertItem({
    userId: input.userId,
    groupId: input.groupId,
    url: input.url,
    canonicalUrl: input.canonicalUrl,
    note: input.note,
    analysis: input.analysis,
  });
  backdateItem(created.id, daysAgo(input.ageDays));
  return true;
}

async function main() {
  console.log(`Seeding SaveLink database at ${getDbPath()} ...`);

  const demo = await ensureUser("Demo Explorer", DEMO_EMAIL, DEMO_PASSWORD);
  const friend = await ensureUser("Maya Lin", FRIEND_EMAIL, FRIEND_PASSWORD);

  let group = listGroupsForUser(demo.id).find((entry) => entry.name === "Weekend Builders" && entry.role === "owner");
  if (!group) {
    group = createGroup(demo.id, "Weekend Builders");
  }
  addMemberDirectly(group.id, friend.id);

  const seeded: string[] = [];

  if (
    seedItem({
      userId: demo.id,
      groupId: null,
      url: SEED_SOURCE_URLS.deepWork,
      canonicalUrl: SEED_SOURCE_URLS.deepWork,
      note: "Read again before the next study week — the 90 minute block idea is the one to try first.",
      ageDays: 0.1,
      analysis: {
        platform: "website",
        kind: "article",
        title: "Deep Work: How Focus Builds Better Results",
        creator: "Maya Lin",
        description: "A practical guide to deep work, protecting your attention, and finishing meaningful work faster.",
        thumbnailUrl: null,
        transcript: null,
        transcriptSource: "page",
        transcriptLanguage: "en",
        summary:
          "Deep work is the ability to focus without distraction on a demanding task, and it gets easier when you protect a fixed block of time. Choose one meaningful task, remove notifications and extra tabs, and write down distracting thoughts instead of acting on them. A short review at the end of each session helps you improve the routine.",
        summaryEn: null,
        keyPoints: [
          "Switching between apps leaves attention residue that makes every task feel harder.",
          "Decide exactly what finished looks like before you open your laptop.",
          "Block a ninety minute window with no messages, feeds, or meetings.",
          "Capture distracting thoughts on paper and return to the task.",
          "Finish each session with a short review of what worked.",
        ],
        actionSteps: [
          "Pick one meaningful task for tomorrow morning and write it down.",
          "Put your phone in another room for the first 45 minutes of work.",
          "Keep a notebook beside you to park distracting thoughts.",
        ],
        keywords: ["deep work", "focus", "productivity", "attention", "study habits", "distraction"],
        language: "en",
        embedding: null,
        status: "ready",
        statusMessage: null,
      },
    })
  ) {
    seeded.push("Deep Work article");
  }

  if (
    seedItem({
      userId: demo.id,
      groupId: group.id,
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      canonicalUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      note: "Good reminder that a tiny study routine beats cramming.",
      ageDays: 1.2,
      analysis: {
        platform: "youtube",
        kind: "video",
        title: "5 Study Habits That Actually Stick",
        creator: "Learning Lab",
        description: "Five small habits that make studying easier to start and easier to remember.",
        thumbnailUrl: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
        transcript: null,
        transcriptSource: "captions",
        transcriptLanguage: "en",
        summary:
          "Small study habits work better than last-minute cramming because they make starting easy and repeat learning over time. Keep your phone away from your desk, plan one short session before opening your notes, and explain ideas in your own words to check that you really understand them.",
        summaryEn: null,
        keyPoints: [
          "Study in short, planned sessions instead of one long cramming night.",
          "Keep your phone in another room so the first five minutes are easier.",
          "Say or write key ideas in your own words to find gaps early.",
          "End each session by writing two questions to review next time.",
          "Review notes briefly a day later to lock the ideas in.",
        ],
        actionSteps: [
          "Plan a 25 minute session for your next topic.",
          "Explain the main idea out loud without looking at your notes.",
          "Write two review questions before you close the book.",
        ],
        keywords: ["study habits", "learning", "focus", "memory", "students", "revision"],
        language: "en",
        embedding: null,
        status: "ready",
        statusMessage: null,
      },
    })
  ) {
    seeded.push("Study habits video");
  }

  if (
    seedItem({
      userId: demo.id,
      groupId: null,
      url: SEED_SOURCE_URLS.readingHabits,
      canonicalUrl: SEED_SOURCE_URLS.readingHabits,
      note: "စာဖတ်ခြင်းအလေ့အကျင့်ကို နေ့စဉ်လုပ်ဖို့ သတိရပါ။",
      ageDays: 2.4,
      analysis: {
        platform: "website",
        kind: "article",
        title: "အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း",
        creator: null,
        description: "နေ့စဉ် စာအုပ် ဖတ်ခြင်းက ဗဟုသုတ တိုးစေပြီး စိတ်ကို အေးချမ်းစေသည်။",
        thumbnailUrl: null,
        transcript: null,
        transcriptSource: "page",
        transcriptLanguage: "my",
        summary:
          "နေ့စဉ် စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတနှင့် အတွေးအခေါ်ကို တိုးပွားစေပြီး စိတ်ကိုလည်း အေးချမ်းစေသည်။ မိနစ်နှစ်ဆယ်ခန့် ဖတ်ပြီးတိုင်း သင်ယူခဲ့သည့် အချက်သုံးချက်ကို မှတ်စုစာအုပ်တွင် ရေးမှတ်ရန် နှင့် တစ်ပတ်လျှင် စာအုပ်တစ်အုပ် ဖတ်ရန် ရည်မှန်းထားရန် လိုအပ်သည်။",
        summaryEn:
          "Reading books every day grows your knowledge and thinking while helping your mind feel calm. Read for around twenty minutes, write down three ideas you learned in a notebook, and aim to finish one book each week.",
        keyPoints: [
          "နေ့စဉ် မိနစ်နှစ်ဆယ်ခန့် စာဖတ်ခြင်းဖြင့် စာဖတ်အလေ့အကျင့်ကို စတင်နိုင်သည်။",
          "ဖတ်ပြီးတိုင်း သင်ယူခဲ့သည့် အချက်သုံးချက်ကို မှတ်စုစာအုပ်တွင် ရေးမှတ်ပါ။",
          "တစ်ပတ်လျှင် စာအုပ်တစ်အုပ် ဖတ်ရန် ရည်မှန်းချက်ထားပါ။",
          "ဖုန်းကို ဘေးဖယ်ထားပြီး စာဖတ်ချိန်ကို အာရုံမပျက်အောင် ထိန်းသိမ်းပါ။",
        ],
        actionSteps: [
          "ယနေ့ မိနစ်နှစ်ဆယ် စာဖတ်ရန် အချိန်သတ်မှတ်ပါ။",
          "ဖတ်ပြီးနောက် အချက်သုံးချက်ကို မှတ်စုစာအုပ်တွင် ရေးပါ။",
        ],
        keywords: ["စာဖတ်ခြင်း", "reading", "ဗဟုသုတ", "knowledge", "habit", "myanmar"],
        language: "my",
        embedding: null,
        status: "ready",
        statusMessage: null,
      },
    })
  ) {
    seeded.push("Myanmar reading article");
  }

  if (
    seedItem({
      userId: friend.id,
      groupId: group.id,
      url: SEED_SOURCE_URLS.validateIdea,
      canonicalUrl: SEED_SOURCE_URLS.validateIdea,
      note: "Let's try this checklist for our weekend project.",
      ageDays: 0.6,
      analysis: {
        platform: "website",
        kind: "article",
        title: "How to Validate a Business Idea in One Weekend",
        creator: "Weekend Builders Notes",
        description: "A simple weekend checklist for testing whether people actually want your idea.",
        thumbnailUrl: null,
        transcript: null,
        transcriptSource: "page",
        transcriptLanguage: "en",
        summary:
          "You can test a business idea in a weekend by talking to real people instead of polishing a plan. Describe the problem in one sentence, ask ten possible customers what they do today, and offer a small manual version of the solution before building anything. If people won't give time or money for the small version, change the idea.",
        summaryEn: null,
        keyPoints: [
          "Write the problem and the person you help in one clear sentence.",
          "Talk to ten potential customers about what they do today.",
          "Offer a manual or concierge version before writing software.",
          "Look for real signals such as time, deposits, or introductions.",
          "Treat a polite 'sounds nice' as a no and keep testing.",
        ],
        actionSteps: [
          "Write your idea as one problem sentence.",
          "Message five people today and ask how they handle the problem now.",
          "Build the smallest manual version you can deliver this weekend.",
        ],
        keywords: ["startup", "validation", "customer interviews", "business idea", "weekend project", "entrepreneurship"],
        language: "en",
        embedding: null,
        status: "ready",
        statusMessage: null,
      },
    })
  ) {
    seeded.push("Startup validation article");
  }

  console.log(`Users ready: ${demo.email} / ${DEMO_PASSWORD} and ${friend.email} / ${FRIEND_PASSWORD}`);
  console.log(`Group ready: "${group.name}" (owner: demo) with Maya Lin as a member.`);
  console.log(`Demo invite code: ${group.inviteCode}`);
  console.log(seeded.length ? `Added sample links: ${seeded.join(", ")}` : "Sample links already present.");
  console.log("Done.");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(() => {
    closeAllDbs();
  });
