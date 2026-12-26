import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import {
  completeFileUpload,
  createFileRecord,
  createShareTokenForFile,
  deleteFileForUser,
  getFriendFileDownload,
  listFilesForFriend,
  writeFileChunk,
} from "@/lib/files";
import {
  acceptFriendRequest,
  areFriends,
  cancelFriendRequest,
  declineFriendRequest,
  getAcceptedFriend,
  listFriendsOverview,
  removeFriend,
  sendFriendRequest,
} from "@/lib/friends";
import { createGroup, joinGroupByCode } from "@/lib/groups";
import {
  deleteItemForUser,
  getItemForUser,
  insertItem,
  listAccessibleItems,
  listFriendItems,
  updateItemForUser,
} from "@/lib/items";
import { searchItems } from "@/lib/search";
import type { Analysis, PublicUser } from "@/lib/types";
import { expectAppError, setupTempDb, type TempDb } from "./helpers";

let db: TempDb;
let alice: PublicUser;
let bob: PublicUser;
let carol: PublicUser;
let aliceItemId = "";
let aliceGroupItemId = "";
let aliceFileId = "";
let aliceUploadingFileId = "";
const fileBytes = Buffer.from("a small shared file for accepted friends\n", "utf8");
let originalStorage: string | undefined;

function makeAnalysis(title: string, summary: string, keywords: string[]): Analysis {
  return {
    platform: "website",
    kind: "article",
    title,
    creator: "Test Author",
    description: summary,
    thumbnailUrl: null,
    transcript: "A transcript that friends are allowed to read in full.",
    transcriptSource: "manual",
    transcriptLanguage: "en",
    summary,
    summaryEn: null,
    keyPoints: ["First point"],
    actionSteps: ["First step"],
    keywords,
    language: "en",
    embedding: null,
    status: "ready",
    statusMessage: null,
  };
}

function expectErrorSync(fn: () => unknown, status: number, pattern?: RegExp): void {
  try {
    fn();
  } catch (error) {
    expectAppError(error, status, pattern);
    return;
  }
  throw new Error(`Expected an error with status ${status}`);
}

async function expectErrorAsync(promise: Promise<unknown>, status: number, pattern?: RegExp): Promise<void> {
  try {
    await promise;
  } catch (error) {
    expectAppError(error, status, pattern);
    return;
  }
  throw new Error(`Expected rejection with status ${status}`);
}

beforeAll(async () => {
  db = setupTempDb();
  originalStorage = process.env.FILE_STORAGE_DIR;
  process.env.FILE_STORAGE_DIR = path.join(db.dir, "files");
  process.env.LARGE_FILE_THRESHOLD_BYTES = String(1024 * 1024);

  alice = await createUser({
    name: "Alice Owner",
    username: "alice",
    email: "alice@test.local",
    password: "password123",
  });
  bob = await createUser({
    name: "Bob Friend",
    username: "bob",
    email: "bob@test.local",
    password: "password123",
  });
  carol = await createUser({
    name: "Carol Other",
    username: "carol",
    email: "carol@test.local",
    password: "password123",
  });

  const personal = insertItem({
    userId: alice.id,
    groupId: null,
    url: "https://example.com/aurora-notes",
    canonicalUrl: "https://example.com/aurora-notes",
    note: "Private note for friends: aurora borealis at midnight.",
    analysis: makeAnalysis(
      "Aurora Watching Guide",
      "How to find the northern lights on a clear night.",
      ["aurora", "night sky"],
    ),
  });
  aliceItemId = personal.id;

  const group = createGroup(alice.id, "Private Study Group");
  joinGroupByCode(carol.id, group.inviteCode);
  const groupItem = insertItem({
    userId: alice.id,
    groupId: group.id,
    url: "https://example.com/group-only",
    canonicalUrl: "https://example.com/group-only",
    note: "Only group members should read this.",
    analysis: makeAnalysis("Group Only Secret", "A shared group link.", ["group"]),
  });
  aliceGroupItemId = groupItem.id;

  const file = await createFileRecord(alice.id, {
    name: "friends-notes.txt",
    sizeBytes: fileBytes.length,
    mimeType: "text/plain",
  });
  aliceFileId = file.id;
  await writeFileChunk(alice.id, file.id, 0, fileBytes);
  completeFileUpload(alice.id, file.id);

  // An unfinished upload should never appear in a friend's file list.
  const uploading = await createFileRecord(alice.id, {
    name: "unfinished-upload.bin",
    sizeBytes: 32,
    mimeType: "application/octet-stream",
  });
  aliceUploadingFileId = uploading.id;
});

afterAll(() => {
  if (originalStorage === undefined) delete process.env.FILE_STORAGE_DIR;
  else process.env.FILE_STORAGE_DIR = originalStorage;
  db.cleanup();
});

describe("friendships and friend-visible libraries", () => {
  it("validates usernames and sends pending requests without granting access yet", () => {
    expectErrorSync(() => sendFriendRequest(alice.id, "nobody-here"), 404);
    expectErrorSync(() => sendFriendRequest(alice.id, "  "), 400);
    expectErrorSync(() => sendFriendRequest(alice.id, alice.username), 400, /yourself/i);

    const request = sendFriendRequest(alice.id, "@BoB");
    expect(request.direction).toBe("outgoing");
    expect(request.user.id).toBe(bob.id);
    expect(request.user.username).toBe("bob");
    expect("email" in request.user).toBe(false);

    const aliceOverview = listFriendsOverview(alice.id);
    const bobOverview = listFriendsOverview(bob.id);
    expect(aliceOverview.friends).toEqual([]);
    expect(aliceOverview.outgoing).toHaveLength(1);
    expect(aliceOverview.outgoing[0].user.id).toBe(bob.id);
    expect(bobOverview.friends).toEqual([]);
    expect(bobOverview.incoming).toHaveLength(1);
    expect(bobOverview.incoming[0].user.id).toBe(alice.id);
    expect(JSON.stringify(bobOverview)).not.toContain("alice@test.local");
    expect(JSON.stringify(bobOverview)).not.toContain("bob@test.local");

    expectErrorSync(() => sendFriendRequest(alice.id, "bob"), 409, /already sent/i);
    expectErrorSync(() => sendFriendRequest(bob.id, "alice"), 409, /already sent you/i);
    expectErrorSync(() => acceptFriendRequest(alice.id, bob.id), 404);

    // Pending requests must not reveal links, notes, searches, or files.
    expect(areFriends(alice.id, bob.id)).toBe(false);
    expect(getAcceptedFriend(bob.id, alice.id)).toBeNull();
    expect(getItemForUser(aliceItemId, bob.id)).toBeNull();
    expectErrorSync(() => listFriendItems(bob.id, alice.id), 404);
    expectErrorSync(() => listFilesForFriend(bob.id, alice.id), 404);
    expectErrorSync(() => getFriendFileDownload(bob.id, alice.id, aliceFileId), 404);
    expectErrorSync(() => createShareTokenForFile(bob.id, aliceFileId), 404);
  });

  it("accepts a request and exposes read-only personal links, notes, files, and group privacy", async () => {
    acceptFriendRequest(bob.id, alice.id);
    expect(areFriends(alice.id, bob.id)).toBe(true);
    expect(areFriends(bob.id, alice.id)).toBe(true);

    const bobOverview = listFriendsOverview(bob.id);
    expect(bobOverview.incoming).toEqual([]);
    expect(bobOverview.friends).toHaveLength(1);
    const friend = bobOverview.friends[0];
    expect(friend.id).toBe(alice.id);
    expect(friend.username).toBe("alice");
    expect(friend.itemCount).toBe(1);
    expect(friend.fileCount).toBe(1);
    expect(friend.friendsSince).toBeTruthy();
    expect("email" in friend).toBe(false);
    expect(JSON.stringify(bobOverview)).not.toContain("alice@test.local");
    expectErrorSync(() => sendFriendRequest(alice.id, "bob"), 409, /already friends/i);

    // Personal saved links include the full note and transcript, read-only.
    const personalItem = getItemForUser(aliceItemId, bob.id);
    expect(personalItem).not.toBeNull();
    expect(personalItem?.note).toContain("Private note for friends");
    expect(personalItem?.transcript).toContain("friends are allowed to read");
    expect(personalItem?.canEdit).toBe(false);
    expect(personalItem?.canDelete).toBe(false);

    const friendItems = listFriendItems(bob.id, alice.id);
    expect(friendItems.map((item) => item.id)).toEqual([aliceItemId]);
    expect(friendItems[0].canEdit).toBe(false);
    expect(friendItems[0].canDelete).toBe(false);
    expect(friendItems.some((item) => item.id === aliceGroupItemId)).toBe(false);

    // Friends still cannot see each other's group-only or others' private items.
    expect(getItemForUser(aliceGroupItemId, bob.id)).toBeNull();
    expect(getItemForUser(aliceItemId, carol.id)).toBeNull();
    expect(listAccessibleItems(bob.id).map((item) => item.id)).not.toContain(aliceItemId);
    expectErrorSync(() => listFriendItems(carol.id, alice.id), 404);

    // Carol is in the group, so she sees the group link through group rules.
    expect(listAccessibleItems(carol.id).map((item) => item.id)).toContain(aliceGroupItemId);

    // Friends' items stay out of own-library search, but friend search finds them.
    expect((await searchItems(bob.id, { q: "aurora" })).items).toEqual([]);
    const friendSearch = await searchItems(bob.id, { friendId: alice.id, q: "aurora" });
    expect(friendSearch.items.map((item) => item.id)).toEqual([aliceItemId]);
    expect(friendSearch.items[0].canEdit).toBe(false);
    const friendBrowse = await searchItems(bob.id, { friendId: alice.id, q: "" });
    expect(friendBrowse.mode).toBe("browse");
    expect(friendBrowse.items.map((item) => item.id)).toEqual([aliceItemId]);
    await expectErrorAsync(searchItems(carol.id, { friendId: alice.id, q: "" }), 404);

    // Read-only: friends cannot edit or delete saved links.
    expectErrorSync(() => updateItemForUser(aliceItemId, bob.id, { title: "Hijacked" }), 403);
    expectErrorSync(() => deleteItemForUser(aliceItemId, bob.id), 403);

    // Completed, non-expired files are listed and downloadable; metadata is sanitized.
    const friendFiles = listFilesForFriend(bob.id, alice.id);
    expect(friendFiles.map((file) => file.id)).toEqual([aliceFileId]);
    expect(friendFiles.some((file) => file.id === aliceUploadingFileId)).toBe(false);
    expect(JSON.stringify(friendFiles)).not.toContain("shareToken");
    expect(JSON.stringify(friendFiles)).not.toContain("storageName");
    const download = getFriendFileDownload(bob.id, alice.id, aliceFileId);
    expect(download.file.name).toBe("friends-notes.txt");
    expect(fs.readFileSync(download.path).equals(fileBytes)).toBe(true);
    expectErrorSync(() => createShareTokenForFile(bob.id, aliceFileId), 404);
    expectErrorSync(() => deleteFileForUser(bob.id, aliceFileId), 404);
    expectErrorSync(() => getFriendFileDownload(carol.id, alice.id, aliceFileId), 404);
    expectErrorSync(() => getFriendFileDownload(bob.id, alice.id, aliceUploadingFileId), 404);
  });

  it("revokes access when a friendship is removed and handles cancel/decline", () => {
    expectErrorSync(() => removeFriend(bob.id, carol.id), 404);
    removeFriend(bob.id, alice.id);
    expect(areFriends(alice.id, bob.id)).toBe(false);
    expect(getAcceptedFriend(bob.id, alice.id)).toBeNull();
    expect(getItemForUser(aliceItemId, bob.id)).toBeNull();
    expectErrorSync(() => listFriendItems(bob.id, alice.id), 404);
    expectErrorSync(() => listFilesForFriend(bob.id, alice.id), 404);
    expectErrorSync(() => getFriendFileDownload(bob.id, alice.id, aliceFileId), 404);
    expect(listFriendsOverview(alice.id).friends).toEqual([]);

    // Outgoing requests can only be cancelled by the sender.
    sendFriendRequest(alice.id, "carol");
    expectErrorSync(() => cancelFriendRequest(carol.id, alice.id), 404);
    cancelFriendRequest(alice.id, carol.id);
    expect(listFriendsOverview(carol.id).incoming).toEqual([]);

    // Incoming requests can be declined only by the recipient.
    sendFriendRequest(carol.id, "alice");
    expectErrorSync(() => declineFriendRequest(alice.id, bob.id), 404);
    declineFriendRequest(alice.id, carol.id);
    expect(listFriendsOverview(alice.id).incoming).toEqual([]);
    expect(areFriends(alice.id, carol.id)).toBe(false);
    expectErrorSync(() => acceptFriendRequest(alice.id, carol.id), 404);

    // Cleanup: the database has no leftover accepted friendship rows.
    const count = getDb()
      .prepare("SELECT COUNT(*) AS count FROM friendships WHERE status = 'accepted'")
      .get() as { count: number };
    expect(count.count).toBe(0);
  });
});
