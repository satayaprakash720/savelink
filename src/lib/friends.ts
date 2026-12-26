import { z } from "zod";
import { getDb, nowIso, usernameBaseFromIdentifier } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type {
  Friend,
  FriendProfile,
  FriendRequest,
  FriendsOverview,
} from "@/lib/types";

const friendUsernameSchema = z
  .string()
  .trim()
  .min(1, "Enter a username to add a friend.")
  .max(64, "That username is too long.")
  .transform((value) => value.replace(/^@+/, "").toLowerCase())
  .refine((value) => value.length >= 3, "Enter a valid username (at least 3 characters).");

type UserProfileRow = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  created_at: string;
};

type FriendshipRow = {
  user_low_id: string;
  user_high_id: string;
  requested_by_id: string;
  status: "pending" | "accepted";
  created_at: string;
  accepted_at: string | null;
};

type OverviewRow = FriendshipRow & {
  friend_id: string;
  friend_name: string;
  friend_username: string | null;
  friend_email: string;
  friend_created_at: string;
};

function pairFor(first: string, second: string): [string, string] {
  return first < second ? [first, second] : [second, first];
}

function toFriendProfile(row: UserProfileRow): FriendProfile {
  return {
    id: row.id,
    name: row.name,
    username: row.username || usernameBaseFromIdentifier(row.email),
    createdAt: row.created_at,
  };
}

function getFriendshipRow(first: string, second: string): FriendshipRow | undefined {
  const [low, high] = pairFor(first, second);
  return getDb()
    .prepare("SELECT * FROM friendships WHERE user_low_id = ? AND user_high_id = ?")
    .get(low, high) as FriendshipRow | undefined;
}

function getFriendCounts(friendId: string, now: string): { itemCount: number; fileCount: number } {
  const db = getDb();
  const itemRow = db
    .prepare("SELECT COUNT(*) AS count FROM items WHERE user_id = ? AND group_id IS NULL")
    .get(friendId) as { count: number };
  const fileRow = db
    .prepare(
      `SELECT COUNT(*) AS count FROM shared_files
       WHERE user_id = ? AND status = 'complete'
         AND (expires_at IS NULL OR expires_at > ?)`,
    )
    .get(friendId, now) as { count: number };
  return { itemCount: itemRow.count, fileCount: fileRow.count };
}

/** True only when both accounts have an accepted mutual friendship. */
export function areFriends(first: string, second: string): boolean {
  if (!first || !second || first === second) return false;
  const friendship = getFriendshipRow(first, second);
  return friendship?.status === "accepted";
}

/**
 * Returns the public profile of an accepted friend for the viewer, or null
 * when they are not friends. Never includes the friend's email address.
 */
export function getAcceptedFriend(viewerId: string, friendId: string): Friend | null {
  if (!areFriends(viewerId, friendId)) return null;
  const row = getDb()
    .prepare("SELECT id, name, username, email, created_at FROM users WHERE id = ?")
    .get(friendId) as UserProfileRow | undefined;
  if (!row) return null;
  const friendship = getFriendshipRow(viewerId, friendId);
  if (!friendship) return null;
  return {
    ...toFriendProfile(row),
    friendsSince: friendship.accepted_at ?? friendship.created_at,
    ...getFriendCounts(friendId, nowIso()),
  };
}

export function listFriendsOverview(userId: string): FriendsOverview {
  const rows = getDb()
    .prepare(
      `SELECT f.user_low_id, f.user_high_id, f.requested_by_id, f.status, f.created_at,
              f.accepted_at,
              u.id AS friend_id, u.name AS friend_name, u.username AS friend_username,
              u.email AS friend_email, u.created_at AS friend_created_at
       FROM friendships f
       JOIN users u
         ON u.id = CASE WHEN f.user_low_id = ? THEN f.user_high_id ELSE f.user_low_id END
       WHERE f.user_low_id = ? OR f.user_high_id = ?
       ORDER BY f.created_at DESC`,
    )
    .all(userId, userId, userId) as OverviewRow[];

  const now = nowIso();
  const friends: Friend[] = [];
  const incoming: FriendRequest[] = [];
  const outgoing: FriendRequest[] = [];

  for (const row of rows) {
    const profile: FriendProfile = {
      id: row.friend_id,
      name: row.friend_name,
      username: row.friend_username || usernameBaseFromIdentifier(row.friend_email),
      createdAt: row.friend_created_at,
    };
    if (row.status === "accepted") {
      friends.push({
        ...profile,
        friendsSince: row.accepted_at ?? row.created_at,
        ...getFriendCounts(profile.id, now),
      });
    } else if (row.requested_by_id === userId) {
      outgoing.push({ user: profile, direction: "outgoing", createdAt: row.created_at });
    } else {
      incoming.push({ user: profile, direction: "incoming", createdAt: row.created_at });
    }
  }

  return { friends, incoming, outgoing };
}

/**
 * Sends a friend request by username. The friendship only becomes visible once
 * the other person accepts it.
 */
export function sendFriendRequest(requesterId: string, rawUsername: string): FriendRequest {
  const username = friendUsernameSchema.parse(rawUsername);
  const db = getDb();
  const target = db
    .prepare("SELECT id, name, username, email, created_at FROM users WHERE username = ?")
    .get(username) as UserProfileRow | undefined;
  if (!target) {
    throw new AppError("We couldn't find anyone with that username.", 404);
  }
  if (target.id === requesterId) {
    throw new AppError("You can't send a friend request to yourself.", 400);
  }

  const targetUsername = target.username || usernameBaseFromIdentifier(target.email);
  const existing = getFriendshipRow(requesterId, target.id);
  if (existing) {
    if (existing.status === "accepted") {
      throw new AppError(`You're already friends with @${targetUsername}.`, 409);
    }
    if (existing.requested_by_id === requesterId) {
      throw new AppError(`You've already sent a friend request to @${targetUsername}.`, 409);
    }
    throw new AppError(
      `@${targetUsername} already sent you a friend request. Accept it below.`,
      409,
    );
  }

  const [low, high] = pairFor(requesterId, target.id);
  const now = nowIso();
  db.prepare(
    `INSERT INTO friendships (user_low_id, user_high_id, requested_by_id, status, created_at, accepted_at)
     VALUES (?, ?, ?, 'pending', ?, NULL)`,
  ).run(low, high, requesterId, now);

  return {
    user: toFriendProfile(target),
    direction: "outgoing",
    createdAt: now,
  };
}

/** Accepts an incoming request from `requesterId`. */
export function acceptFriendRequest(userId: string, requesterId: string): void {
  const friendship = getFriendshipRow(userId, requesterId);
  if (
    !friendship ||
    friendship.status !== "pending" ||
    friendship.requested_by_id !== requesterId
  ) {
    throw new AppError("Friend request not found.", 404);
  }
  getDb()
    .prepare("UPDATE friendships SET status = 'accepted', accepted_at = ? WHERE user_low_id = ? AND user_high_id = ?")
    .run(nowIso(), friendship.user_low_id, friendship.user_high_id);
}

/** Declines an incoming request from `requesterId`. */
export function declineFriendRequest(userId: string, requesterId: string): void {
  const friendship = getFriendshipRow(userId, requesterId);
  if (
    !friendship ||
    friendship.status !== "pending" ||
    friendship.requested_by_id !== requesterId
  ) {
    throw new AppError("Friend request not found.", 404);
  }
  getDb()
    .prepare("DELETE FROM friendships WHERE user_low_id = ? AND user_high_id = ?")
    .run(friendship.user_low_id, friendship.user_high_id);
}

/** Cancels the viewer's own outgoing request to `recipientId`. */
export function cancelFriendRequest(userId: string, recipientId: string): void {
  const friendship = getFriendshipRow(userId, recipientId);
  if (
    !friendship ||
    friendship.status !== "pending" ||
    friendship.requested_by_id !== userId
  ) {
    throw new AppError("Friend request not found.", 404);
  }
  getDb()
    .prepare("DELETE FROM friendships WHERE user_low_id = ? AND user_high_id = ?")
    .run(friendship.user_low_id, friendship.user_high_id);
}

/** Removes an accepted friendship from either side. */
export function removeFriend(userId: string, friendId: string): void {
  const friendship = getFriendshipRow(userId, friendId);
  if (!friendship || friendship.status !== "accepted") {
    throw new AppError("Friend not found.", 404);
  }
  getDb()
    .prepare("DELETE FROM friendships WHERE user_low_id = ? AND user_high_id = ?")
    .run(friendship.user_low_id, friendship.user_high_id);
}
