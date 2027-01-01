import http from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { addMemberDirectly, createGroup, deleteGroup, joinGroupByCode, removeGroupMember } from "@/lib/groups";
import {
  getItemForUser,
  listAccessibleItems,
  updateItemForUser,
} from "@/lib/items";
import { addTranscript, reprocessItem, saveLink } from "@/lib/processor";
import { searchItems } from "@/lib/search";
import type { Item, PublicUser } from "@/lib/types";
import { expectAppError, setupTempDb, type TempDb } from "./helpers";

const PAGES: Record<string, { status: number; html: string }> = {
  article: {
    status: 200,
    html: `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<title>Deep Work: How Focus Builds Better Results</title>
<meta property="og:title" content="Deep Work: How Focus Builds Better Results">
<meta property="og:description" content="A practical guide to deep work, protecting your attention, and finishing meaningful work faster.">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Focus Notes">
<meta name="author" content="Maya Lin">
</head><body><header><nav><a href="/">Focus Notes home</a></nav></header>
<article>
<h1>Deep Work: How Focus Builds Better Results</h1>
<p>Deep work is the ability to focus without distraction on a cognitively demanding task. It is one of the most valuable skills in a world full of notifications and endless short videos.</p>
<p>When you switch between apps every few minutes, part of your attention stays stuck on the previous task. Researchers call this attention residue, and it makes every piece of work feel harder than it needs to be.</p>
<h2>Build a simple focus routine</h2>
<p>The first step is to choose one meaningful task before you open your laptop. Write down exactly what finished looks like so you know when to stop.</p>
<p>Next, block a ninety minute window with no messages, no social feeds, and no meetings. Put your phone in another room and close every browser tab you do not need.</p>
<p>Try keeping a small notebook beside you. When a distracting thought appears, write it down and return to the task instead of acting on it immediately.</p>
<p>Finally, end each focus session with a short review. Note what you finished, what slowed you down, and what you will do first next time.</p>
</article><footer>Test fixture page</footer></body></html>`,
  },
  video: {
    status: 200,
    html: `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<title>Simple Sourdough Bread at Home</title>
<meta property="og:title" content="Simple Sourdough Bread at Home">
<meta property="og:description" content="A beginner-friendly walkthrough of feeding a starter, shaping a loaf, and baking crusty sourdough bread in a home Dutch oven.">
<meta property="og:type" content="video.other">
<meta property="og:video" content="https://example.com/video/sourdough.mp4">
<meta property="og:site_name" content="Home Kitchen Lab">
<meta name="author" content="Ko Aung">
</head><body><article><h1>Simple Sourdough Bread at Home</h1>
<p>Watch the full lesson above. This short description covers feeding a starter, shaping a loaf, and baking it in a Dutch oven.</p>
</article></body></html>`,
  },
  burmese: {
    status: 200,
    html: `<!doctype html><html lang="my"><head>
<meta charset="utf-8">
<title>အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း</title>
<meta property="og:title" content="အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း">
<meta property="og:description" content="နေ့စဉ် စာအုပ် ဖတ်ခြင်းက ဗဟုသုတ တိုးစေပြီး စိတ်ကို အေးချမ်းစေသည်။">
<meta property="og:type" content="article">
<meta property="og:site_name" content="မြန်မာစာပေ">
</head><body><article>
<h1>အောင်မြင်မှုအတွက် စာအုပ်ဖတ်ခြင်း</h1>
<p>စာအုပ်ဖတ်ခြင်းသည် ဗဟုသုတနှင့် အတွေးအခေါ်ကို တိုးပွားစေသော အလေ့အကျင့်ဖြစ်သည်။ တစ်နေ့လျှင် မိနစ်နှစ်ဆယ်ခန့် စာအုပ်ဖတ်ပါ။</p>
<p>ဖတ်ပြီးသောအခါ သင်ယူခဲ့သည့် အချက်သုံးချက်ကို မှတ်စုစာအုပ်တွင် ရေးမှတ်ပါ။ တစ်ပတ်လျှင် စာအုပ်တစ်အုပ် ဖတ်ရန် ရည်မှန်းချက်ထားပြီး ဖုန်းကို ဘေးဖယ်ထားပါ။</p>
<p>စာဖတ်ခြင်းကို နေ့စဉ်အလေ့အကျင့်ဖြစ်လာသည်အထိ ဆက်လက်လုပ်ဆောင်ပါ။ စာအုပ်ကောင်းများကို မိတ်ဆွေများနှင့် မျှဝေပြီး ဆွေးနွေးပါ။</p>
</article></body></html>`,
  },
  broken: { status: 500, html: "<html><body>Server error</body></html>" },
};

let db: TempDb;
let server: http.Server;
let baseUrl: string;
let owner: PublicUser;
let friend: PublicUser;
let stranger: PublicUser;

beforeAll(async () => {
  db = setupTempDb();
  server = http.createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    const page = PAGES[pathname.replace(/^\//, "")];
    if (!page) {
      response.writeHead(404, { "content-type": "text/html; charset=utf-8" });
      response.end("<html><body>Not found</body></html>");
      return;
    }
    response.writeHead(page.status, { "content-type": "text/html; charset=utf-8" });
    response.end(page.html);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not start fixture server");
  baseUrl = `http://127.0.0.1:${address.port}`;

  owner = await createUser({ name: "Demo Owner", email: "owner@test.local", password: "password123" });
  friend = await createUser({ name: "Friend Member", email: "friend@test.local", password: "password123" });
  stranger = await createUser({ name: "Stranger Outside", email: "stranger@test.local", password: "password123" });
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
  db.cleanup();
});

async function expectAppErrorAsync(promise: Promise<unknown>, status: number, pattern?: RegExp) {
  try {
    await promise;
  } catch (error) {
    expectAppError(error, status, pattern);
    return;
  }
  throw new Error(`Expected the call to reject with status ${status}`);
}

function expectAppErrorSync(fn: () => unknown, status: number, pattern?: RegExp) {
  try {
    fn();
  } catch (error) {
    expectAppError(error, status, pattern);
    return;
  }
  throw new Error(`Expected the call to throw with status ${status}`);
}

const state: { article?: Item; video?: Item; burmese?: Item; groupArticle?: Item; groupVideo?: Item } = {};

describe("saving links and local analysis", () => {
  it("saves a regular article, builds a local summary, and ignores duplicate tracking variants", async () => {
    const first = await saveLink({
      userId: owner.id,
      rawUrl: `${baseUrl}/article?utm_source=share&ref=home`,
      note: "  Remember the 90 minute rule  ",
    });
    expect(first.alreadyExists).toBe(false);
    const item = first.item;
    state.article = item;

    expect(item.status).toBe("ready");
    expect(item.kind).toBe("article");
    expect(item.platform).toBe("website");
    expect(item.title).toBe("Deep Work: How Focus Builds Better Results");
    expect(item.creator).toBe("Maya Lin");
    expect(item.description).toContain("A practical guide to deep work");
    expect(item.summary).toContain("Deep work is the ability to focus");
    expect(item.summaryEn).toBeNull();
    expect(item.keyPoints.length).toBeGreaterThan(0);
    expect(item.language).toBe("en");
    expect(item.note).toBe("Remember the 90 minute rule");
    expect(item.transcript).toContain("ninety minute window");
    expect(item.transcriptSource).toBe("page");
    expect(item.keywords).toContain("focus");
    expect(item.statusMessage).toBeNull();
    expect(item.canEdit).toBe(true);
    expect(item.canDelete).toBe(true);
    expect(item.groupId).toBeNull();
    expect("embedding" in item).toBe(false);

    const duplicate = await saveLink({
      userId: owner.id,
      rawUrl: `${baseUrl}/article?utm_medium=email`,
      note: "A different note should not overwrite",
    });
    expect(duplicate.alreadyExists).toBe(true);
    expect(duplicate.item.id).toBe(item.id);
    expect(duplicate.item.note).toBe("Remember the 90 minute rule");

    // The same public link can be saved privately by another user and analysis
    // comes from cache without leaking the first user's note.
    const friendSave = await saveLink({ userId: friend.id, rawUrl: `${baseUrl}/article` });
    expect(friendSave.alreadyExists).toBe(false);
    expect(friendSave.item.id).not.toBe(item.id);
    expect(friendSave.item.note).toBeNull();
    expect(friendSave.item.summary).toBe(item.summary);
    expect(friendSave.item.status).toBe("ready");

    const cacheRow = getDb().prepare("SELECT * FROM link_cache WHERE canonical_url = ?").get(item.canonicalUrl) as
      | { summary: string }
      | undefined;
    expect(cacheRow?.summary).toBe(item.summary);
  });

  it("saves a video with only a description as partial, then completes it after a transcript is added", async () => {
    const saved = await saveLink({ userId: owner.id, rawUrl: `${baseUrl}/video` });
    const item = saved.item;
    state.video = item;

    expect(item.kind).toBe("video");
    expect(item.status).toBe("partial");
    expect(item.summary).toBeTruthy();
    expect(item.summary).toContain("sourdough");
    expect(item.transcript).toBeNull();
    expect(item.statusMessage).toMatch(/only on the title and description/i);

    await expectAppErrorAsync(
      addTranscript(owner.id, item.id, "Too short."),
      400,
      /too short/i,
    );

    const transcript =
      "Welcome to the home kitchen lab. Today we feed the sourdough starter with flour and water and let it rise until it doubles in size. Then we shape the loaf gently and bake it in a hot Dutch oven with the lid on for twenty minutes. Finally we remove the lid so the crust turns golden and crisp.";
    const completed = await addTranscript(owner.id, item.id, transcript, "manual");
    expect(completed.status).toBe("ready");
    expect(completed.transcriptSource).toBe("manual");
    expect(completed.transcript).toBe(transcript);
    expect(completed.statusMessage).toBeNull();
    expect(completed.summary).toContain("sourdough starter");
    expect(completed.summary).not.toBe(item.summary);
    expect(completed.keyPoints.length).toBeGreaterThan(0);
    state.video = completed;
  });

  it("saves and summarizes Myanmar content and finds it with Myanmar searches", async () => {
    const saved = await saveLink({ userId: owner.id, rawUrl: `${baseUrl}/burmese` });
    const item = saved.item;
    state.burmese = item;

    expect(item.status).toBe("ready");
    expect(item.language).toBe("my");
    expect(item.transcriptLanguage).toBe("my");
    expect(item.summary).toContain("စာအုပ်ဖတ်ခြင်း");
    expect(item.keywords.some((keyword) => /[\u1000-\u109F]/.test(keyword))).toBe(true);

    const myanmarQuery = "စာအုပ်";
    const byMyanmar = await searchItems(owner.id, { q: myanmarQuery });
    expect(byMyanmar.mode).toBe("keyword");
    expect(byMyanmar.items.map((entry) => entry.id)).toContain(item.id);

    const byWord = await searchItems(owner.id, { q: "ဖတ်ခြင်း" });
    expect(byWord.items[0]?.id).toBe(item.id);

    const byPhrase = await searchItems(owner.id, { q: "မှတ်စုစာအုပ်" });
    expect(byPhrase.items.map((entry) => entry.id)).toContain(item.id);

    const noResults = await searchItems(owner.id, { q: "zzzznotaword" });
    expect(noResults.items).toEqual([]);
    expect(noResults.mode).toBe("keyword");

    const byTitle = await searchItems(owner.id, { q: "deep work focus" });
    expect(byTitle.items[0]?.id).toBe(state.article?.id);
  });

  it("filters by library scope, platform, kind and keyword", async () => {
    const personal = listAccessibleItems(owner.id, { personal: true });
    expect(personal.map((item) => item.id).sort()).toEqual(
      [state.article!.id, state.video!.id, state.burmese!.id].sort(),
    );

    const videos = listAccessibleItems(owner.id, { kind: "video" });
    expect(videos.map((item) => item.id)).toEqual([state.video!.id]);

    const byTag = await searchItems(owner.id, { tag: "focus" });
    expect(byTag.items.map((item) => item.id)).toContain(state.article!.id);
    expect(byTag.items.map((item) => item.id)).not.toContain(state.video!.id);

    const byPlatform = await searchItems(owner.id, { platform: "website", q: "" });
    expect(byPlatform.items).toHaveLength(3);

    const noteSearch = await searchItems(owner.id, { q: "90 minute rule" });
    expect(noteSearch.items[0]?.id).toBe(state.article!.id);

    // Another user's private saves are never returned.
    const strangerSearch = await searchItems(stranger.id, { q: "deep work" });
    expect(strangerSearch.items).toEqual([]);
  });

  it("saves a fallback record when a site cannot be read, instead of failing", async () => {
    const saved = await saveLink({ userId: owner.id, rawUrl: `${baseUrl}/broken` });
    expect(saved.alreadyExists).toBe(false);
    expect(saved.item.status).toBe("failed");
    expect(saved.item.summary).toBeNull();
    expect(saved.item.statusMessage).toBeTruthy();
    expect(saved.item.title.length).toBeGreaterThan(0);

    const refreshed = await reprocessItem(owner.id, saved.item.id, { useCache: false });
    expect(refreshed.status).toBe("failed");
    expect(refreshed.summary).toBeNull();
  });
});

describe("editing and refreshing links", () => {
  it("lets the owner edit title, keywords and note, and preserves edits on refresh", async () => {
    const article = state.article!;

    const edited = updateItemForUser(article.id, owner.id, {
      title: "My own title for deep work",
      keywords: ["Custom Keyword", "focus", "custom keyword"],
      note: "",
    });
    expect(edited.title).toBe("My own title for deep work");
    expect(edited.keywords).toEqual(["custom keyword", "focus"]);
    expect(edited.note).toBeNull();

    const cleared = updateItemForUser(article.id, owner.id, { note: null });
    expect(cleared.note).toBeNull();

    const noted = updateItemForUser(article.id, owner.id, { note: "Read this on Sunday." });
    expect(noted.note).toBe("Read this on Sunday.");

    expectAppErrorSync(() => updateItemForUser(article.id, owner.id, {}), 400);
    expectAppErrorSync(() => updateItemForUser(article.id, owner.id, { title: "   " }), 400);
    expectAppErrorSync(() => updateItemForUser(article.id, owner.id, { note: "x".repeat(2001) }), 400);
    expectAppErrorSync(() => updateItemForUser(article.id, owner.id, { keywords: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"] }), 400);

    const refreshed = await reprocessItem(owner.id, article.id, { useCache: false });
    expect(refreshed.title).toBe("My own title for deep work");
    expect(refreshed.note).toBe("Read this on Sunday.");
    expect(refreshed.keywords).toContain("custom keyword");
    expect(refreshed.keywords).toContain("focus");
    expect(refreshed.status).toBe("ready");
    expect(refreshed.summary).toContain("Deep work");

    // Cached refresh should also keep the custom title.
    const cachedRefresh = await reprocessItem(owner.id, article.id);
    expect(cachedRefresh.title).toBe("My own title for deep work");

    // Private items are invisible and uneditable to other users.
    expect(getItemForUser(article.id, friend.id)).toBeNull();
    expectAppErrorSync(() => updateItemForUser(article.id, friend.id, { title: "Hijack" }), 404);
    await expectAppErrorAsync(reprocessItem(friend.id, article.id), 404);
  });

  it("keeps the saved summary by reusing the transcript when a refresh cannot read the page", async () => {
    const saved = await saveLink({ userId: owner.id, rawUrl: `${baseUrl}/article?edition=refresh-guard` });
    expect(saved.item.status).toBe("ready");
    expect(saved.item.summary).toContain("Deep work");

    // Simulate the page becoming temporarily unreadable.
    getDb()
      .prepare("UPDATE items SET url = ?, canonical_url = ? WHERE id = ?")
      .run(`${baseUrl}/broken`, `${baseUrl}/broken`, saved.item.id);

    const refreshed = await reprocessItem(owner.id, saved.item.id, { useCache: false });
    expect(refreshed.status).toBe("ready");
    expect(refreshed.summary).toContain("Deep work");
    expect(refreshed.transcript).toBeTruthy();
    expect(refreshed.title).toBe(saved.item.title);
  });
});

describe("group libraries and access control", () => {
  it("shares items with group members, limits edits, and revokes access when removed", async () => {
    const group = createGroup(owner.id, "Study Circle");
    joinGroupByCode(friend.id, group.inviteCode);

    const saved = await saveLink({
      userId: owner.id,
      rawUrl: `${baseUrl}/article?edition=group`,
      groupId: group.id,
      note: "Group note from the owner",
    });
    expect(saved.item.groupId).toBe(group.id);
    expect(saved.item.groupName).toBe("Study Circle");
    expect(saved.item.note).toBe("Group note from the owner");
    state.groupArticle = saved.item;

    // A group member can read it but cannot edit or delete someone else's link.
    const forFriend = getItemForUser(saved.item.id, friend.id);
    expect(forFriend?.id).toBe(saved.item.id);
    expect(forFriend?.canEdit).toBe(false);
    expect(forFriend?.canDelete).toBe(false);
    expectAppErrorSync(() => updateItemForUser(saved.item.id, friend.id, { title: "Not mine" }), 403);
    await expectAppErrorAsync(
      addTranscript(friend.id, saved.item.id, "A transcript that the member should not be able to attach to someone else's link."),
      403,
    );
    await expectAppErrorAsync(reprocessItem(friend.id, saved.item.id), 403);

    // Outsiders cannot see the group, its items, or save into it.
    expect(getItemForUser(saved.item.id, stranger.id)).toBeNull();
    await expectAppErrorAsync(
      saveLink({ userId: stranger.id, rawUrl: `${baseUrl}/video?edition=outsider`, groupId: group.id }),
      403,
    );
    const outsiderSearch = await searchItems(stranger.id, { q: "Group note" });
    expect(outsiderSearch.items).toEqual([]);

    // Members can add links; the group owner can edit any group item.
    const friendSaved = await saveLink({
      userId: friend.id,
      rawUrl: `${baseUrl}/video?edition=group`,
      groupId: group.id,
      note: "Friend's note",
    });
    expect(friendSaved.item.groupName).toBe("Study Circle");
    expect(friendSaved.item.canEdit).toBe(true);
    state.groupVideo = friendSaved.item;

    const ownerEditsFriendItem = updateItemForUser(friendSaved.item.id, owner.id, {
      title: "Owner renamed this group link",
    });
    expect(ownerEditsFriendItem.title).toBe("Owner renamed this group link");
    // The friend added that link, so they can still edit it themselves.
    expect(getItemForUser(friendSaved.item.id, friend.id)?.canEdit).toBe(true);

    // Scoped browsing and search.
    const groupBrowse = await searchItems(friend.id, { groupId: group.id });
    expect(groupBrowse.mode).toBe("browse");
    expect(groupBrowse.items.map((item) => item.id).sort()).toEqual(
      [saved.item.id, friendSaved.item.id].sort(),
    );
    const personalOnly = await searchItems(owner.id, { personal: true, q: "" });
    expect(personalOnly.items.map((item) => item.id)).not.toContain(saved.item.id);

    const groupSearch = await searchItems(friend.id, { q: "renamed", groupId: group.id });
    expect(groupSearch.items.map((item) => item.id)).toEqual([friendSaved.item.id]);
    const groupSearchAll = await searchItems(friend.id, { q: "renamed" });
    expect(groupSearchAll.items.map((item) => item.id)).toContain(friendSaved.item.id);

    // Removing a member immediately removes their access to group links.
    removeGroupMember(group.id, owner.id, friend.id);
    expect(getItemForUser(saved.item.id, friend.id)).toBeNull();
    expect(getItemForUser(friendSaved.item.id, friend.id)).toBeNull();
    const afterRemoval = await searchItems(friend.id, { q: "renamed" });
    expect(afterRemoval.items).toEqual([]);
    const friendGroups = listAccessibleItems(friend.id, { groupId: group.id });
    expect(friendGroups).toEqual([]);

    // The owner still has everything.
    expect(listAccessibleItems(owner.id, { groupId: group.id })).toHaveLength(2);
  });

  it("deletes a group's items when the owner deletes the group", async () => {
    const group = createGroup(owner.id, "Temporary Group");
    addMemberDirectly(group.id, friend.id);
    const saved = await saveLink({
      userId: owner.id,
      rawUrl: `${baseUrl}/burmese?edition=temp`,
      groupId: group.id,
    });
    expect(getItemForUser(saved.item.id, friend.id)?.id).toBe(saved.item.id);

    expectAppErrorSync(() => deleteGroup(group.id, friend.id), 403);
    deleteGroup(group.id, owner.id);

    expect(getItemForUser(saved.item.id, owner.id)).toBeNull();
    expect(getItemForUser(saved.item.id, friend.id)).toBeNull();
    const remaining = getDb().prepare("SELECT COUNT(*) AS count FROM items WHERE group_id = ?").get(group.id) as {
      count: number;
    };
    expect(remaining.count).toBe(0);
  });
});

describe("semantic search overlay", () => {
  it("uses embeddings when available and falls back to keyword search otherwise", async () => {
    const article = state.article!;
    const video = state.video!;
    const burmese = state.burmese!;

    const saveEmbedding = (id: string, vector: number[]) => {
      getDb().prepare("UPDATE items SET embedding = ? WHERE id = ?").run(JSON.stringify(vector), id);
    };
    saveEmbedding(article.id, [1, 0, 0]);
    saveEmbedding(video.id, [0, 1, 0]);
    saveEmbedding(burmese.id, [0, 0, 1]);

    const semantic = await searchItems(owner.id, {
      q: "attention and concentration",
      embedQuery: async () => [0.98, 0.05, 0.02],
    });
    expect(semantic.mode).toBe("semantic");
    expect(semantic.semanticAvailable).toBe(true);
    expect(semantic.items[0]?.id).toBe(article.id);
    expect(semantic.items.map((item) => item.id)).not.toContain(burmese.id);

    const lexicalStillWins = await searchItems(owner.id, {
      q: "sourdough",
      embedQuery: async () => [0.98, 0.05, 0.02],
    });
    expect(lexicalStillWins.items[0]?.id).toBe(video.id);

    // With no embedding provider configured, search stays lexical even though
    // some items have embeddings stored.
    const keywordOnly = await searchItems(owner.id, { q: "attention" });
    expect(keywordOnly.mode).toBe("keyword");
    expect(keywordOnly.semanticAvailable).toBe(false);
    expect(keywordOnly.items.map((item) => item.id)).toContain(article.id);
    expect(keywordOnly.items[0]?.transcript).toContain("attention");

    // A failing embedding call degrades gracefully.
    const failedEmbedding = await searchItems(owner.id, {
      q: "sourdough",
      embedQuery: async () => {
        throw new Error("embedding service down");
      },
    });
    expect(failedEmbedding.mode).toBe("keyword");
    expect(failedEmbedding.items[0]?.id).toBe(video.id);
  });
});

describe("quick-save custom title and tags", () => {
  it("saves a link permanently with a custom title and tags", async () => {
    const saved = await saveLink({
      userId: owner.id,
      rawUrl: `${baseUrl}/article?edition=quick-save`,
      title: "My own study title",
      tags: ["Study Notes", "exam prep", "study notes"],
      note: "Saved from the bookmarklet",
    });
    expect(saved.alreadyExists).toBe(false);
    expect(saved.item.title).toBe("My own study title");
    expect(saved.item.keywords.slice(0, 2)).toEqual(["study notes", "exam prep"]);
    expect(saved.item.note).toBe("Saved from the bookmarklet");
    expect(saved.item.groupId).toBeNull();

    // The saved link is in the user's library and searchable by its tags.
    const found = await searchItems(owner.id, { q: "exam prep" });
    expect(found.items.some((item) => item.id === saved.item.id)).toBe(true);
  });
});
