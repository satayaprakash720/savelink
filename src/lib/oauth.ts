import crypto from "node:crypto";
import type Database from "better-sqlite3";
import { z } from "zod";
import { OAUTH_PASSWORD_SENTINEL, getUserById } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import { getDb, nowIso, usernameBaseFromIdentifier, usernameBaseFromName } from "@/lib/db";
import { safeNextPath } from "@/lib/share";
import {
  OAUTH_PROVIDERS,
  isOAuthProvider,
  normalizeOAuthErrorCode,
  oauthErrorMessage,
  type OAuthProvider,
} from "@/lib/oauth-shared";
import type { PublicUser } from "@/lib/types";

export {
  OAUTH_PROVIDERS,
  isOAuthProvider,
  normalizeOAuthErrorCode,
  oauthErrorMessage,
  type OAuthProvider,
};

/** Sign-in links must be finished within this window. */
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const GOOGLE_CALLBACK_PATH = "/api/auth/oauth/google/callback";
const GITHUB_CALLBACK_PATH = "/api/auth/oauth/github/callback";

type ProviderEndpoints = {
  authorizeUrl: string;
  tokenUrl: string;
  profileUrl: string;
  emailsUrl?: string;
  scopes: readonly string[];
};

const ENDPOINTS: Record<OAuthProvider, ProviderEndpoints> = {
  google: {
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    profileUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scopes: ["openid", "email", "profile"],
  },
  github: {
    authorizeUrl: "https://github.com/login/oauth/authorize",
    tokenUrl: "https://github.com/login/oauth/access_token",
    profileUrl: "https://api.github.com/user",
    emailsUrl: "https://api.github.com/user/emails",
    scopes: ["read:user", "user:email"],
  },
};

export type OAuthCredentials = { clientId: string; clientSecret: string };

function envKey(provider: OAuthProvider, suffix: "CLIENT_ID" | "CLIENT_SECRET"): string {
  return `${provider === "google" ? "GOOGLE" : "GITHUB"}_${suffix}`;
}

/** Returns null unless BOTH the client id and secret for this provider are set. */
export function getOAuthCredentials(provider: OAuthProvider): OAuthCredentials | null {
  const clientId = process.env[envKey(provider, "CLIENT_ID")]?.trim() ?? "";
  const clientSecret = process.env[envKey(provider, "CLIENT_SECRET")]?.trim() ?? "";
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** Providers whose client id + secret are configured (buttons are hidden otherwise). */
export function configuredOAuthProviders(): OAuthProvider[] {
  return OAUTH_PROVIDERS.filter((provider) => getOAuthCredentials(provider) !== null);
}

export { OAUTH_PASSWORD_SENTINEL };

/* ── Origin / redirect URI helpers ─────────────────────────────────────── */

function forwardedFirst(value: string | null): string {
  return (value ?? "").split(",")[0]?.trim() ?? "";
}

function hostnameOf(hostHeader: string): string {
  const normalized = hostHeader.trim().toLowerCase();
  if (normalized.startsWith("[")) {
    const end = normalized.indexOf("]");
    return end >= 0 ? normalized.slice(0, end + 1) : normalized;
  }
  return normalized.replace(/:\d+$/, "");
}

/**
 * Accepts a public https URL, or plain http only for localhost/127.0.0.1
 * (used for local development). Paths and trailing slashes are dropped.
 */
export function normalizeBaseUrl(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    if (url.protocol === "http:" && !LOCAL_HOSTNAMES.has(url.hostname.toLowerCase())) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * The public origin OAuth redirects should use. `OAUTH_BASE_URL` wins when
 * set (recommended behind tunnels/proxies); otherwise it follows the request
 * host headers, so localhost uses its own callback and a real HTTPS domain
 * uses its own. Providers only redirect to pre-registered URIs.
 */
export function oauthBaseUrl(request: Request): string {
  const override = normalizeBaseUrl(process.env.OAUTH_BASE_URL);
  if (override) return override;

  let requestOrigin = "http://localhost:3000";
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    // keep fallback
  }

  const hostHeader =
    forwardedFirst(request.headers.get("x-forwarded-host")) ||
    forwardedFirst(request.headers.get("host"));
  const safeHost = hostHeader && /^[a-z0-9.\-:[\]]+$/i.test(hostHeader) ? hostHeader : "";
  if (!safeHost) return requestOrigin;

  let proto = forwardedFirst(request.headers.get("x-forwarded-proto")).toLowerCase();
  if (proto !== "http" && proto !== "https") {
    proto = requestOrigin.startsWith("https://") ? "https" : "http";
  }
  return `${proto}://${safeHost}`;
}

export function oauthRedirectUri(provider: OAuthProvider, request: Request): string {
  return `${oauthBaseUrl(request)}${provider === "google" ? GOOGLE_CALLBACK_PATH : GITHUB_CALLBACK_PATH}`;
}

/**
 * Google rejects plain-HTTP redirect URIs except localhost. Buttons are shown
 * only when the site itself is reached over HTTPS (including behind a proxy
 * that sends X-Forwarded-Proto) or from localhost/127.0.0.1 for development.
 */
export function isOAuthOriginAllowed(headers: { get(name: string): string | null }): boolean {
  const override = normalizeBaseUrl(process.env.OAUTH_BASE_URL);
  if (override) return true;
  const proto = forwardedFirst(headers.get("x-forwarded-proto")).toLowerCase();
  const host =
    forwardedFirst(headers.get("x-forwarded-host")) || forwardedFirst(headers.get("host"));
  if (!host) return false;
  const hostname = hostnameOf(host);
  if (proto === "https") return true;
  return LOCAL_HOSTNAMES.has(hostname);
}

/* ── PKCE + state ──────────────────────────────────────────────────────── */

export function createCodeVerifier(): string {
  return crypto.randomBytes(32).toString("base64url");
}

export function codeChallengeFor(verifier: string): string {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

export function hashOAuthState(state: string): string {
  return crypto.createHash("sha256").update(state).digest("hex");
}

export function buildAuthorizeUrl(
  provider: OAuthProvider,
  params: { clientId: string; redirectUri: string; state: string; codeChallenge: string },
): string {
  const endpoints = ENDPOINTS[provider];
  const url = new URL(endpoints.authorizeUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("scope", endpoints.scopes.join(" "));
  url.searchParams.set("state", params.state);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  if (provider === "google") {
    url.searchParams.set("access_type", "online");
    url.searchParams.set("prompt", "select_account");
  }
  return url.toString();
}

/**
 * Stores a single-use, 10-minute sign-in state. Only the SHA-256 hash of the
 * state is persisted; the PKCE verifier and exact redirect URI stay server-side
 * until the callback consumes them. Expired rows are pruned on every start.
 */
export function createOAuthStateRecord(
  provider: OAuthProvider,
  nextPath: string | null,
  redirectUri: string,
): { state: string; codeVerifier: string } {
  const db = getDb();
  const state = crypto.randomBytes(32).toString("base64url");
  const codeVerifier = createCodeVerifier();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OAUTH_STATE_TTL_MS).toISOString();
  db.prepare("DELETE FROM oauth_states WHERE expires_at <= ?").run(now.toISOString());
  db.prepare(
    `INSERT INTO oauth_states
       (state_hash, provider, code_verifier, redirect_uri, next_path, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    hashOAuthState(state),
    provider,
    codeVerifier,
    redirectUri,
    safeNextPath(nextPath),
    now.toISOString(),
    expiresAt,
  );
  return { state, codeVerifier };
}

export type ConsumedOAuthState = {
  provider: OAuthProvider;
  codeVerifier: string;
  redirectUri: string;
  nextPath: string | null;
};

/** Reads and deletes a sign-in state in one step so it can never be replayed. */
export function consumeOAuthState(state: string): ConsumedOAuthState | null {
  if (!state || state.length > 500) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT state_hash, provider, code_verifier, redirect_uri, next_path, expires_at
       FROM oauth_states WHERE state_hash = ?`,
    )
    .get(hashOAuthState(state)) as
    | {
        state_hash: string;
        provider: string;
        code_verifier: string;
        redirect_uri: string;
        next_path: string | null;
        expires_at: string;
      }
    | undefined;
  if (!row) return null;
  db.prepare("DELETE FROM oauth_states WHERE state_hash = ?").run(row.state_hash);
  if (Date.parse(row.expires_at) <= Date.now()) return null;
  if (!isOAuthProvider(row.provider)) return null;
  return {
    provider: row.provider,
    codeVerifier: row.code_verifier,
    redirectUri: row.redirect_uri,
    nextPath: safeNextPath(row.next_path),
  };
}

/* ── Provider token + profile ──────────────────────────────────────────── */

const OAUTH_FETCH_TIMEOUT_MS = 15_000;
const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "SaveLink",
};

export async function exchangeOAuthCode(
  provider: OAuthProvider,
  params: { code: string; redirectUri: string; codeVerifier: string },
): Promise<string | null> {
  const credentials = getOAuthCredentials(provider);
  if (!credentials) return null;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    client_id: credentials.clientId,
    client_secret: credentials.clientSecret,
    code_verifier: params.codeVerifier,
  });
  try {
    const response = await fetch(ENDPOINTS[provider].tokenUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        "User-Agent": "SaveLink",
      },
      body,
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { access_token?: unknown };
    return typeof data.access_token === "string" && data.access_token
      ? data.access_token
      : null;
  } catch {
    return null;
  }
}

export type OAuthProfile = {
  provider: OAuthProvider;
  accountId: string;
  email: string;
  emailVerified: boolean;
  name: string;
  preferredUsername: string | null;
};

const emailSchema = z.string().trim().toLowerCase().max(254).email();

export function normalizeOAuthEmail(raw: string | null | undefined): string | null {
  const parsed = emailSchema.safeParse(raw ?? "");
  return parsed.success ? parsed.data : null;
}

type GoogleUserInfo = {
  sub?: unknown;
  email?: unknown;
  email_verified?: unknown;
  name?: unknown;
};

type GitHubUser = {
  id?: unknown;
  login?: unknown;
  name?: unknown;
};

type GitHubEmail = {
  email?: unknown;
  primary?: unknown;
  verified?: unknown;
};

async function fetchGoogleProfile(accessToken: string): Promise<OAuthProfile | null> {
  try {
    const response = await fetch(ENDPOINTS.google.profileUrl, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as GoogleUserInfo;
    const accountId =
      typeof data.sub === "string" || typeof data.sub === "number"
        ? String(data.sub).trim()
        : "";
    if (!accountId) return null;
    const email = typeof data.email === "string" ? normalizeOAuthEmail(data.email) ?? "" : "";
    return {
      provider: "google",
      accountId,
      email,
      emailVerified: data.email_verified === true && email.length > 0,
      name: typeof data.name === "string" ? data.name : "",
      preferredUsername: null,
    };
  } catch {
    return null;
  }
}

/** Primary verified email wins; otherwise any verified email; never unverified. */
export function pickGitHubVerifiedEmail(emails: unknown): {
  email: string;
  emailVerified: boolean;
} {
  if (!Array.isArray(emails)) return { email: "", emailVerified: false };
  const entries = emails
    .filter((entry): entry is GitHubEmail => Boolean(entry) && typeof entry === "object")
    .map((entry) => ({
      email:
        typeof entry.email === "string" ? normalizeOAuthEmail(entry.email) ?? "" : "",
      primary: entry.primary === true,
      verified: entry.verified === true,
    }))
    .filter((entry) => entry.email.length > 0);
  const chosen =
    entries.find((entry) => entry.primary && entry.verified) ??
    entries.find((entry) => entry.verified) ??
    entries.find((entry) => entry.primary) ??
    entries[0];
  if (!chosen) return { email: "", emailVerified: false };
  return { email: chosen.email, emailVerified: chosen.verified };
}

async function fetchGitHubProfile(accessToken: string): Promise<OAuthProfile | null> {
  try {
    const userResponse = await fetch(ENDPOINTS.github.profileUrl, {
      headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!userResponse.ok) return null;
    const user = (await userResponse.json()) as GitHubUser;
    const accountId =
      typeof user.id === "string" || typeof user.id === "number"
        ? String(user.id).trim()
        : "";
    if (!accountId) return null;

    const emailsResponse = await fetch(ENDPOINTS.github.emailsUrl as string, {
      headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!emailsResponse.ok) return null;
    const picked = pickGitHubVerifiedEmail(await emailsResponse.json());
    const login = typeof user.login === "string" ? user.login.trim() : "";
    const name = typeof user.name === "string" && user.name.trim() ? user.name : login;
    return {
      provider: "github",
      accountId,
      email: picked.email,
      emailVerified: picked.emailVerified && picked.email.length > 0,
      name,
      preferredUsername: login || null,
    };
  } catch {
    return null;
  }
}

export async function fetchOAuthProfile(
  provider: OAuthProvider,
  accessToken: string,
): Promise<OAuthProfile | null> {
  return provider === "google"
    ? fetchGoogleProfile(accessToken)
    : fetchGitHubProfile(accessToken);
}

/* ── Account linking / creation ────────────────────────────────────────── */

function cleanDisplayName(raw: string | null | undefined, email: string): string {
  const cleaned = (raw ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (cleaned.length >= 2) return cleaned;
  const local = (email.split("@")[0] ?? "")
    .replace(/[^a-zA-Z0-9 _.-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  if (local.length >= 2) return local;
  return "SaveLink user";
}

function uniqueUsername(
  db: Database.Database,
  hint: string | null | undefined,
  name: string,
  email: string,
): string {
  const fromHint = (hint ?? "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9_.-]+/g, "")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 30);
  let base = fromHint.length >= 3 ? fromHint : usernameBaseFromName(name);
  if (base.length < 3) base = usernameBaseFromIdentifier(email);
  if (base.length < 3) base = "user";
  base = base.slice(0, 30);
  const exists = db.prepare("SELECT id FROM users WHERE username = ?");
  let candidate = base;
  let suffix = 2;
  while (exists.get(candidate)) {
    const tail = `-${suffix}`;
    candidate = `${base.slice(0, 30 - tail.length)}${tail}`;
    suffix += 1;
  }
  return candidate;
}

export type OAuthSignInResult = {
  user: PublicUser;
  /** True when this OAuth sign-in created a brand-new SaveLink account. */
  isNewUser: boolean;
  /** True when the verified provider email matched an existing password account. */
  linkedExisting: boolean;
};

/**
 * Finds or creates the SaveLink account for a verified OAuth identity:
 * 1. Already-linked provider account → sign in to that user.
 * 2. Verified email matches an existing account → link the provider and sign in.
 * 3. Otherwise create a new account with a generated unique @username and an
 *    unusable non-bcrypt password sentinel (so password login stays disabled).
 */
export function resolveOAuthUser(
  provider: OAuthProvider,
  profile: OAuthProfile,
): OAuthSignInResult {
  const email = normalizeOAuthEmail(profile.email);
  if (!profile.emailVerified || !email) {
    throw new AppError(
      "Your Google or GitHub email isn't verified, so we can't sign you in.",
      400,
      "email_unverified",
    );
  }
  const accountId = profile.accountId.trim();
  if (!accountId) {
    throw new AppError("We couldn't read your profile. Please try again.", 400, "failed");
  }

  const db = getDb();
  const outcome = db.transaction((): {
    userId: string;
    isNewUser: boolean;
    linkedExisting: boolean;
  } => {
    const link = db
      .prepare("SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_account_id = ?")
      .get(provider, accountId) as { user_id: string } | undefined;
    if (link) {
      const existing = db.prepare("SELECT id FROM users WHERE id = ?").get(link.user_id) as
        | { id: string }
        | undefined;
      if (existing) {
        db.prepare(
          "UPDATE oauth_accounts SET email = ? WHERE provider = ? AND provider_account_id = ?",
        ).run(email, provider, accountId);
        return { userId: existing.id, isNewUser: false, linkedExisting: false };
      }
      // Orphaned link (should not happen with foreign keys): remove and rebuild.
      db.prepare("DELETE FROM oauth_accounts WHERE provider = ? AND provider_account_id = ?").run(
        provider,
        accountId,
      );
    }

    const byEmail = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as
      | { id: string }
      | undefined;
    if (byEmail) {
      db.prepare(
        `INSERT INTO oauth_accounts (provider, provider_account_id, user_id, email, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      ).run(provider, accountId, byEmail.id, email, nowIso());
      return { userId: byEmail.id, isNewUser: false, linkedExisting: true };
    }

    const userId = crypto.randomUUID();
    const name = cleanDisplayName(profile.name, email);
    const username = uniqueUsername(db, profile.preferredUsername, name, email);
    const createdAt = nowIso();
    db.prepare(
      `INSERT INTO users (id, name, username, email, password_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(userId, name, username, email, OAUTH_PASSWORD_SENTINEL, createdAt);
    db.prepare(
      `INSERT INTO oauth_accounts (provider, provider_account_id, user_id, email, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(provider, accountId, userId, email, createdAt);
    return { userId, isNewUser: true, linkedExisting: false };
  })();

  const user = getUserById(outcome.userId);
  if (!user) {
    throw new AppError("We couldn't load your account. Please try again.", 500, "failed");
  }
  return { user, isNewUser: outcome.isNewUser, linkedExisting: outcome.linkedExisting };
}

/* ── Redirect helpers ──────────────────────────────────────────────────── */

/** Builds the login-page redirect used for cancelled/failed OAuth attempts. */
export function buildOAuthErrorUrl(
  baseUrl: string,
  code: string,
  nextPath?: string | null,
): string {
  const params = new URLSearchParams({ oauthError: normalizeOAuthErrorCode(code) ?? "failed" });
  const safeNext = safeNextPath(nextPath);
  if (safeNext) params.set("next", safeNext);
  return `${baseUrl}/login?${params.toString()}`;
}
