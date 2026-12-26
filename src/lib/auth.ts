import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { getDb, nowIso, usernameBaseFromIdentifier, usernameBaseFromName } from "@/lib/db";
import { AppError } from "@/lib/errors";
import type { PublicUser } from "@/lib/types";
import { normalizeUsernameInput, USERNAME_MAX_LENGTH, USERNAME_MIN_LENGTH, USERNAME_PATTERN, USERNAME_RULES } from "@/lib/username";

export const SESSION_DAYS = 30;
const SESSION_MAX_AGE_SECONDS = SESSION_DAYS * 24 * 60 * 60;

export const usernameSchema = z.preprocess(
  (value) => (typeof value === "string" ? normalizeUsernameInput(value) : value),
  z
    .string()
    .min(USERNAME_MIN_LENGTH, `Your username needs at least ${USERNAME_MIN_LENGTH} characters.`)
    .max(USERNAME_MAX_LENGTH, `Your username must be ${USERNAME_MAX_LENGTH} characters or fewer.`)
    .regex(USERNAME_PATTERN, `Choose a username with ${USERNAME_RULES}.`),
);

const optionalUsernameSchema = z.preprocess(
  (value) => {
    if (typeof value !== "string") return value;
    const normalized = normalizeUsernameInput(value);
    return normalized === "" ? undefined : normalized;
  },
  usernameSchema.optional(),
);

export const signupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Your name must be at least 2 characters.")
    .max(60, "Your name is too long."),
  username: optionalUsernameSchema,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "That email address is too long.")
    .email("Enter a valid email address."),
  password: z
    .string()
    .min(8, "Your password must be at least 8 characters.")
    .max(200, "That password is too long."),
});

export const loginSchema = z
  .object({
    email: z.string().trim().min(1, "Enter your email or username.").max(254).optional(),
    username: z.string().trim().min(1, "Enter your email or username.").max(64).optional(),
    identifier: z.string().trim().min(1, "Enter your email or username.").max(254).optional(),
    password: z.string().min(1, "Enter your password.").max(200),
  })
  .refine((value) => Boolean(value.email || value.username || value.identifier), {
    message: "Enter your email or username.",
    path: ["email"],
  });

type UserRow = {
  id: string;
  name: string;
  username: string | null;
  email: string;
  password_hash: string;
  created_at: string;
};

function toPublicUser(
  row: Pick<UserRow, "id" | "name" | "email" | "created_at"> & { username?: string | null },
): PublicUser {
  return {
    id: row.id,
    name: row.name,
    username: row.username || usernameBaseFromIdentifier(row.email),
    email: row.email,
    createdAt: row.created_at,
  };
}

/**
 * OAuth-only accounts have no password. This non-bcrypt sentinel keeps the
 * NOT NULL password_hash column unchanged while making password login fail:
 * authenticateUser only compares hashes that start with a bcrypt prefix.
 */
export const OAUTH_PASSWORD_SENTINEL = "!oauth-only";

/** Loads one account by id as the public user shape returned by auth APIs. */
export function getUserById(userId: string): PublicUser | null {
  const row = getDb()
    .prepare("SELECT id, name, username, email, created_at FROM users WHERE id = ?")
    .get(userId) as
    | { id: string; name: string; username: string | null; email: string; created_at: string }
    | undefined;
  if (!row) return null;
  return toPublicUser(row);
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createUser(input: {
  name: string;
  username?: string;
  email: string;
  password: string;
}): Promise<PublicUser> {
  const parsed = signupSchema.parse(input);
  const db = getDb();

  const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(parsed.email);
  if (existing) {
    throw new AppError("An account with this email already exists. Try logging in instead.", 409);
  }

  let username = parsed.username;
  if (username) {
    const taken = db.prepare("SELECT id FROM users WHERE username = ?").get(username);
    if (taken) {
      throw new AppError("That username is already taken. Try another one.", 409);
    }
  } else {
    // No username chosen: derive one from the person's name and add a number
    // when it is already taken ("harry", "harry-2", "harry-3", …).
    const base = usernameBaseFromName(parsed.name);
    username = base;
    let suffix = 2;
    while (db.prepare("SELECT id FROM users WHERE username = ?").get(username)) {
      const tail = `-${suffix}`;
      username = `${base.slice(0, 30 - tail.length)}${tail}`;
      suffix += 1;
    }
  }

  const id = crypto.randomUUID();
  const passwordHash = await bcrypt.hash(parsed.password, 10);
  const createdAt = nowIso();
  try {
    db.prepare(
      "INSERT INTO users (id, name, username, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, parsed.name, username, parsed.email, passwordHash, createdAt);
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw new AppError(
        "That email or username is already in use. Try logging in or pick another username.",
        409,
      );
    }
    throw error;
  }

  return { id, name: parsed.name, username, email: parsed.email, createdAt };
}

/**
 * Lets a signed-in person choose or change their @username. Leading "@" and
 * capitals are accepted, and usernames owned by someone else are rejected.
 */
export function updateUsername(userId: string, rawUsername: string): PublicUser {
  const username = usernameSchema.parse(rawUsername);
  const db = getDb();
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(userId) as UserRow | undefined;
  if (!row) {
    throw new AppError("Your account could not be found. Please log in again.", 404);
  }
  if (row.username === username) return toPublicUser(row);

  const taken = db
    .prepare("SELECT id FROM users WHERE username = ? AND id <> ?")
    .get(username, userId);
  if (taken) {
    throw new AppError("That username is already taken. Try another one.", 409);
  }

  try {
    db.prepare("UPDATE users SET username = ? WHERE id = ?").run(username, userId);
  } catch (error) {
    if (String(error).includes("UNIQUE")) {
      throw new AppError("That username is already taken. Try another one.", 409);
    }
    throw error;
  }
  return toPublicUser({ ...row, username });
}

/**
 * Logs in with either an email address or a username. Both are matched
 * case-insensitively and a leading "@" on usernames is ignored.
 */
export async function authenticateUser(identifier: string, password: string): Promise<PublicUser | null> {
  const passwordParsed = z.string().min(1).max(200).safeParse(password);
  const loginParsed = z.string().trim().min(1).max(254).safeParse(identifier);
  if (!passwordParsed.success || !loginParsed.success) return null;
  const normalized = loginParsed.data.toLowerCase().replace(/^@/, "");
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM users WHERE email = ? OR username = ?")
    .get(normalized, normalized) as UserRow | undefined;
  if (!row) {
    // Keep timing similar whether or not the account exists.
    await bcrypt.compare(
      passwordParsed.data,
      "$2a$10$7EqJtq98hPqEX7fNZaFWoO5Io7uG1sWQXkq6eBfQK9w5YcZ1V5q2e",
    );
    return null;
  }
  // OAuth-only accounts carry a non-bcrypt sentinel: never let a typed
  // password sign in to them. Still run a dummy compare to keep timing flat.
  const matches = row.password_hash.startsWith("$2")
    ? await bcrypt.compare(passwordParsed.data, row.password_hash)
    : (await bcrypt.compare(
        passwordParsed.data,
        "$2a$10$7EqJtq98hPqEX7fNZaFWoO5Io7uG1sWQXkq6eBfQK9w5YcZ1V5q2e",
      ),
      false);
  if (!matches) return null;
  return toPublicUser(row);
}

/** Creates a database session and returns the raw token (stored in a cookie). */
export function createSession(userId: string): { token: string; maxAge: number } {
  const db = getDb();
  const token = crypto.randomBytes(32).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000);
  db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now.toISOString());
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
  ).run(hashToken(token), userId, expires.toISOString(), now.toISOString());
  return { token, maxAge: SESSION_MAX_AGE_SECONDS };
}

export function getUserBySessionToken(token: string | undefined | null): PublicUser | null {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.email, u.created_at, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as
    | {
        id: string;
        name: string;
        username: string | null;
        email: string;
        created_at: string;
        expires_at: string;
      }
    | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
    return null;
  }
  return toPublicUser(row);
}

export function deleteSession(token: string | undefined | null): void {
  if (!token) return;
  getDb().prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(token));
}

export const sessionCookieName = "linknest_session";

/**
 * Marks the session cookie Secure when the app is really served over HTTPS.
 * A production build opened over a LAN address like http://192.168.x.x must
 * not set a Secure cookie, or phones reject it and boot the user back to login.
 * `COOKIE_SECURE` still overrides the automatic check when set.
 */
function requestIsHttps(request?: Request): boolean {
  if (!request) return false;
  const forwarded = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function sessionCookieOptions(request?: Request) {
  const secure =
    process.env.COOKIE_SECURE !== undefined
      ? process.env.COOKIE_SECURE === "true"
      : requestIsHttps(request);
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}
