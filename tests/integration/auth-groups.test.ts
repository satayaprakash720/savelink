import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  authenticateUser,
  createSession,
  createUser,
  deleteSession,
  getUserBySessionToken,
  sessionCookieOptions,
  updateUsername,
} from "@/lib/auth";
import {
  addMemberDirectly,
  createGroup,
  deleteGroup,
  getGroupForUser,
  getGroupMembersForUser,
  joinGroupByCode,
  listGroupsForUser,
  regenerateInviteCode,
  removeGroupMember,
  renameGroup,
} from "@/lib/groups";
import { setupTempDb, type TempDb } from "./helpers";

let db: TempDb;

beforeAll(() => {
  db = setupTempDb();
});

afterAll(() => {
  db.cleanup();
});

describe("accounts and sessions", () => {
  it("creates users, rejects duplicates and invalid input, and authenticates", async () => {
    const user = await createUser({ name: "Aung Myat", email: "Aung@Example.com", password: "password123" });
    expect(user.email).toBe("aung@example.com");

    await expect(
      createUser({ name: "Someone Else", email: "aung@example.com", password: "password123" }),
    ).rejects.toMatchObject({ status: 409 });

    await expect(createUser({ name: "X", email: "bad", password: "short" })).rejects.toThrow();

    expect(await authenticateUser("AUNG@example.com", "wrong-password")).toBeNull();
    expect(await authenticateUser("missing@example.com", "password123")).toBeNull();
    const loggedIn = await authenticateUser("aung@example.com", "password123");
    expect(loggedIn?.id).toBe(user.id);
  });

  it("builds usernames from the name and adds a number when taken", async () => {
    const first = await createUser({
      name: "Harry Potter",
      email: "harry1@example.com",
      password: "password123",
    });
    expect(first.username).toBe("harrypotter");

    const second = await createUser({
      name: "Harry Potter",
      email: "harry2@example.com",
      password: "password123",
    });
    expect(second.username).toBe("harrypotter-2");

    const third = await createUser({
      name: "Harry Potter",
      email: "harry3@example.com",
      password: "password123",
    });
    expect(third.username).toBe("harrypotter-3");
    expect((await authenticateUser("harrypotter-2", "password123"))?.id).toBe(second.id);

    const accented = await createUser({
      name: "José Álvarez",
      email: "jose@example.com",
      password: "password123",
    });
    expect(accented.username).toBe("josealvarez");

    const burmese = await createUser({
      name: "မင်းထက်",
      email: "mm1@example.com",
      password: "password123",
    });
    expect(burmese.username).toBe("user");

    const burmeseAgain = await createUser({
      name: "မင်းထက်",
      email: "mm2@example.com",
      password: "password123",
    });
    expect(burmeseAgain.username).toBe("user-2");
  });

  it("accepts a chosen @username, rejects duplicates, and lets people change it", async () => {
    const harry = await createUser({
      name: "Harry One",
      email: "harry.one@example.com",
      username: "@Harry",
      password: "password123",
    });
    expect(harry.username).toBe("harry");
    expect((await authenticateUser("@harry", "password123"))?.id).toBe(harry.id);

    await expect(
      createUser({
        name: "Second Harry",
        email: "harry.two@example.com",
        username: "HARRY",
        password: "password123",
      }),
    ).rejects.toMatchObject({ status: 409 });

    const blankChoice = await createUser({
      name: "Blank Choice",
      email: "blank.choice@example.com",
      username: "  @ ",
      password: "password123",
    });
    expect(blankChoice.username).toBe("blankchoice");

    const renamed = updateUsername(harry.id, "@Harry_Wizard");
    expect(renamed.username).toBe("harry_wizard");
    expect(updateUsername(harry.id, "harry_wizard").username).toBe("harry_wizard");
    expect((await authenticateUser("harry_wizard", "password123"))?.id).toBe(harry.id);
    expect(() => updateUsername(blankChoice.id, "@harry_wizard")).toThrow(/already taken/i);
    expect(() => updateUsername(harry.id, "@")).toThrow(/at least 3 characters/i);
  });

  it("marks session cookies Secure only for HTTPS requests unless overridden", () => {
    const original = process.env.COOKIE_SECURE;
    delete process.env.COOKIE_SECURE;
    try {
      expect(
        sessionCookieOptions(new Request("http://192.168.1.21:8000/api/auth/login")).secure,
      ).toBe(false);
      expect(sessionCookieOptions(new Request("https://linknest.app/api/auth/login")).secure).toBe(
        true,
      );
      expect(
        sessionCookieOptions(
          new Request("http://internal/api/auth/login", {
            headers: { "x-forwarded-proto": "https" },
          }),
        ).secure,
      ).toBe(true);
      process.env.COOKIE_SECURE = "true";
      expect(
        sessionCookieOptions(new Request("http://192.168.1.21:8000/api/auth/login")).secure,
      ).toBe(true);
    } finally {
      if (original === undefined) delete process.env.COOKIE_SECURE;
      else process.env.COOKIE_SECURE = original;
    }
  });

  it("creates, validates and deletes sessions", async () => {
    const user = await createUser({ name: "Session Tester", email: "session@example.com", password: "password123" });
    const { token } = createSession(user.id);
    expect(getUserBySessionToken(token)?.id).toBe(user.id);
    expect(getUserBySessionToken(undefined)).toBeNull();
    expect(getUserBySessionToken("not-a-real-token")).toBeNull();

    const other = createSession(user.id);
    deleteSession(other.token);
    expect(getUserBySessionToken(other.token)).toBeNull();
    expect(getUserBySessionToken(token)?.id).toBe(user.id);
  });
});

describe("groups, invites and permissions", () => {
  it("runs the full group lifecycle with invite codes", async () => {
    const owner = await createUser({ name: "Owner One", email: "owner@example.com", password: "password123" });
    const friend = await createUser({ name: "Friend Two", email: "friend@example.com", password: "password123" });
    const stranger = await createUser({ name: "Stranger Three", email: "stranger@example.com", password: "password123" });

    expect(() => createGroup(owner.id, "A")).toThrow();

    const group = createGroup(owner.id, "  Weekend Builders  ");
    expect(group.name).toBe("Weekend Builders");
    expect(group.role).toBe("owner");
    expect(group.memberCount).toBe(1);
    expect(group.inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);

    const formattedCode = `${group.inviteCode.slice(0, 4)}-${group.inviteCode.slice(4)}`.toLowerCase();
    const joined = joinGroupByCode(friend.id, formattedCode);
    expect(joined.alreadyMember).toBe(false);
    expect(joined.group.role).toBe("member");
    expect(joined.group.memberCount).toBe(2);

    const rejoined = joinGroupByCode(friend.id, group.inviteCode);
    expect(rejoined.alreadyMember).toBe(true);

    await expect(async () => joinGroupByCode(stranger.id, "WRONG-CODE")).rejects.toThrow();
    await expect(async () => joinGroupByCode(stranger.id, "ABCD")).rejects.toThrow();

    expect(listGroupsForUser(friend.id).map((entry) => entry.id)).toContain(group.id);
    expect(listGroupsForUser(stranger.id)).toHaveLength(0);
    expect(getGroupForUser(group.id, stranger.id)).toBeNull();
    expect(getGroupMembersForUser(group.id, stranger.id)).toBeNull();
    expect(getGroupMembersForUser(group.id, friend.id)?.map((member) => member.role)).toEqual(["owner", "member"]);

    // Only the owner can rename or regenerate the code.
    await expect(async () => renameGroup(group.id, friend.id, "Hijacked")).rejects.toMatchObject({ status: 403 });
    await expect(async () => regenerateInviteCode(group.id, friend.id)).rejects.toMatchObject({ status: 403 });
    expect(renameGroup(group.id, owner.id, "Weekend Builders Club").name).toBe("Weekend Builders Club");

    const withNewCode = regenerateInviteCode(group.id, owner.id);
    expect(withNewCode.inviteCode).not.toBe(group.inviteCode);
    await expect(async () => joinGroupByCode(stranger.id, group.inviteCode)).rejects.toMatchObject({ status: 404 });
    const strangerJoined = joinGroupByCode(stranger.id, withNewCode.inviteCode);
    expect(strangerJoined.group.memberCount).toBe(3);

    // Members can't remove others or the owner; the owner can remove members; members can leave.
    await expect(async () => removeGroupMember(group.id, friend.id, stranger.id)).rejects.toMatchObject({ status: 403 });
    await expect(async () => removeGroupMember(group.id, owner.id, owner.id)).rejects.toMatchObject({ status: 400 });
    removeGroupMember(group.id, owner.id, friend.id);
    expect(getGroupForUser(group.id, friend.id)).toBeNull();
    removeGroupMember(group.id, stranger.id, stranger.id);
    expect(getGroupForUser(group.id, stranger.id)).toBeNull();
    expect(getGroupForUser(group.id, owner.id)?.memberCount).toBe(1);

    // Only the owner can delete; deleting removes the group everywhere.
    await expect(async () => deleteGroup(group.id, friend.id)).rejects.toMatchObject({ status: 403 });
    deleteGroup(group.id, owner.id);
    expect(getGroupForUser(group.id, owner.id)).toBeNull();
    expect(getGroupMembersForUser(group.id, owner.id)).toBeNull();
  });

  it("can add a member directly for seeding", async () => {
    const owner = await createUser({ name: "Seed Owner", email: "seedowner@example.com", password: "password123" });
    const friend = await createUser({ name: "Seed Friend", email: "seedfriend@example.com", password: "password123" });
    const group = createGroup(owner.id, "Seeded Group");
    addMemberDirectly(group.id, friend.id);
    addMemberDirectly(group.id, friend.id);
    expect(getGroupForUser(group.id, friend.id)?.memberCount).toBe(2);
  });
});
