import crypto from "node:crypto";
import { z } from "zod";
import { getDb, nowIso } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { Group, GroupMember, GroupRole } from "@/lib/types";

const GROUP_NAME = z
  .string()
  .trim()
  .min(2, "Group name must be at least 2 characters.")
  .max(50, "Group name must be 50 characters or fewer.");

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeInviteCode(): string {
  const bytes = crypto.randomBytes(8);
  let code = "";
  for (let i = 0; i < 8; i += 1) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

function uniqueInviteCode(): string {
  const db = getDb();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const code = makeInviteCode();
    const exists = db.prepare("SELECT 1 FROM groups WHERE invite_code = ?").get(code);
    if (!exists) return code;
  }
  throw new AppError("Could not create a group right now. Please try again.", 500);
}

export function normalizeInviteCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

type GroupRow = {
  id: string;
  name: string;
  owner_id: string;
  invite_code: string;
  role: GroupRole;
  member_count: number;
  item_count: number;
  created_at: string;
};

function rowToGroup(row: GroupRow): Group {
  return {
    id: row.id,
    name: row.name,
    ownerId: row.owner_id,
    inviteCode: row.invite_code,
    role: row.role,
    memberCount: row.member_count,
    itemCount: row.item_count,
    createdAt: row.created_at,
  };
}

const GROUP_SELECT = `
  SELECT g.id, g.name, g.owner_id, g.invite_code, g.created_at,
         gm.role,
         (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS member_count,
         (SELECT COUNT(*) FROM items i WHERE i.group_id = g.id) AS item_count
  FROM groups g
  JOIN group_members gm ON gm.group_id = g.id AND gm.user_id = ?
`;

export function getGroupForUser(groupId: string, userId: string): Group | null {
  const row = getDb()
    .prepare(`${GROUP_SELECT} WHERE g.id = ?`)
    .get(userId, groupId) as GroupRow | undefined;
  return row ? rowToGroup(row) : null;
}

export function listGroupsForUser(userId: string): Group[] {
  const rows = getDb()
    .prepare(`${GROUP_SELECT} ORDER BY (gm.role = 'owner') DESC, g.created_at ASC`)
    .all(userId) as GroupRow[];
  return rows.map(rowToGroup);
}

export function createGroup(userId: string, nameInput: string): Group {
  const name = GROUP_NAME.parse(nameInput);
  const db = getDb();
  const id = crypto.randomUUID();
  const now = nowIso();
  const inviteCode = uniqueInviteCode();

  db.transaction(() => {
    db.prepare(
      "INSERT INTO groups (id, name, owner_id, invite_code, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, name, userId, inviteCode, now);
    db.prepare(
      "INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)",
    ).run(id, userId, now);
  })();

  const group = getGroupForUser(id, userId);
  if (!group) throw new AppError("Could not create the group.", 500);
  return group;
}

export function joinGroupByCode(
  userId: string,
  rawCode: string,
): { group: Group; alreadyMember: boolean } {
  const code = normalizeInviteCode(rawCode);
  if (code.length !== 8) {
    throw new AppError("That invite code doesn't look right. It should have 8 letters and numbers.", 400);
  }
  const db = getDb();
  const groupRow = db
    .prepare("SELECT id, owner_id FROM groups WHERE invite_code = ?")
    .get(code) as { id: string; owner_id: string } | undefined;
  if (!groupRow) {
    throw new AppError("No group was found with that invite code.", 404);
  }

  const existing = db
    .prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupRow.id, userId);
  const alreadyMember = Boolean(existing);
  if (!alreadyMember) {
    db.prepare(
      "INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)",
    ).run(groupRow.id, userId, nowIso());
  }

  const group = getGroupForUser(groupRow.id, userId);
  if (!group) throw new AppError("Could not join the group.", 500);
  return { group, alreadyMember };
}

export function getGroupMembersForUser(groupId: string, userId: string): GroupMember[] | null {
  if (!getGroupForUser(groupId, userId)) return null;
  const rows = getDb()
    .prepare(
      `SELECT u.id, u.name, u.email, gm.role, gm.joined_at
       FROM group_members gm JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY (gm.role = 'owner') DESC, gm.joined_at ASC`,
    )
    .all(groupId) as Array<{
    id: string;
    name: string;
    email: string;
    role: GroupRole;
    joined_at: string;
  }>;
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    joinedAt: row.joined_at,
  }));
}

export function renameGroup(groupId: string, userId: string, nameInput: string): Group {
  const name = GROUP_NAME.parse(nameInput);
  const db = getDb();
  const group = db.prepare("SELECT owner_id FROM groups WHERE id = ?").get(groupId) as
    | { owner_id: string }
    | undefined;
  if (!group) throw new AppError("Group not found.", 404);
  if (group.owner_id !== userId) {
    throw new AppError("Only the group owner can rename this group.", 403);
  }
  db.prepare("UPDATE groups SET name = ? WHERE id = ?").run(name, groupId);
  const updated = getGroupForUser(groupId, userId);
  if (!updated) throw new AppError("Group not found.", 404);
  return updated;
}

export function regenerateInviteCode(groupId: string, userId: string): Group {
  const db = getDb();
  const group = db.prepare("SELECT owner_id FROM groups WHERE id = ?").get(groupId) as
    | { owner_id: string }
    | undefined;
  if (!group) throw new AppError("Group not found.", 404);
  if (group.owner_id !== userId) {
    throw new AppError("Only the group owner can create a new invite code.", 403);
  }
  db.prepare("UPDATE groups SET invite_code = ? WHERE id = ?").run(uniqueInviteCode(), groupId);
  const updated = getGroupForUser(groupId, userId);
  if (!updated) throw new AppError("Group not found.", 404);
  return updated;
}

/** Removes a member. The owner can remove others; members can remove themselves. */
export function removeGroupMember(groupId: string, requesterId: string, targetId: string): void {
  const db = getDb();
  const group = db.prepare("SELECT owner_id FROM groups WHERE id = ?").get(groupId) as
    | { owner_id: string }
    | undefined;
  if (!group) throw new AppError("Group not found.", 404);

  const requesterMember = db
    .prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupId, requesterId) as { role: GroupRole } | undefined;
  if (!requesterMember) throw new AppError("You are not a member of this group.", 403);

  const target = db
    .prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?")
    .get(groupId, targetId) as { role: GroupRole } | undefined;
  if (!target) throw new AppError("That person is not a member of this group.", 404);

  if (targetId === group.owner_id) {
    throw new AppError("The group owner can't be removed. Delete the group instead.", 400);
  }
  if (requesterId !== targetId && requesterMember.role !== "owner") {
    throw new AppError("Only the group owner can remove other members.", 403);
  }

  db.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").run(groupId, targetId);
}

export function deleteGroup(groupId: string, userId: string): void {
  const db = getDb();
  const group = db.prepare("SELECT owner_id FROM groups WHERE id = ?").get(groupId) as
    | { owner_id: string }
    | undefined;
  if (!group) throw new AppError("Group not found.", 404);
  if (group.owner_id !== userId) {
    throw new AppError("Only the group owner can delete this group.", 403);
  }
  db.prepare("DELETE FROM groups WHERE id = ?").run(groupId);
}

/** Used by the seed script and tests. */
export function addMemberDirectly(groupId: string, userId: string): void {
  getDb()
    .prepare(
      "INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)",
    )
    .run(groupId, userId, nowIso());
}
