import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as startOAuth } from "@/app/api/auth/oauth/[provider]/start/route";
import { GET as callbackOAuth } from "@/app/api/auth/oauth/[provider]/callback/route";
import { authenticateUser, createUser, getUserBySessionToken } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { OAUTH_STATE_TTL_MS } from "@/lib/oauth";
import { setupTempDb, type TempDb } from "./helpers";

const BASE = "https://savelink.test";
const originalEnv = { ...process.env };
let db: TempDb;

type RouteContext = { params: Promise<{ provider: string }> };

function ctx(provider: string): RouteContext {
  return { params: Promise.resolve({ provider }) };
}

beforeEach(() => {
  db = setupTempDb();
  process.env.OAUTH_BASE_URL = BASE;
  process.env.GOOGLE_CLIENT_ID = "google-client-id";
  process.env.GOOGLE_CLIENT_SECRET = "google-client-secret";
  process.env.GITHUB_CLIENT_ID = "github-client-id";
  process.env.GITHUB_CLIENT_SECRET = "github-client-secret";
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  db.cleanup();
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockProviderFetch(
  routes: Record<string, (init?: RequestInit) => Response | Promise<Response>>,
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const handler = routes[url];
    if (!handler) throw new Error(`Unexpected fetch: ${url}`);
    return handler(init);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function startFlow(provider: string, next?: string) {
  const query = next ? `?next=${encodeURIComponent(next)}` : "";
  const response = await startOAuth(
    new Request(`${BASE}/api/auth/oauth/${provider}/start${query}`, {
      headers: { host: "savelink.test" },
    }),
    ctx(provider),
  );
  const location = response.headers.get("location") ?? "";
  const url = new URL(location);
  return {
    response,
    url,
    state: url.searchParams.get("state") ?? "",
    redirectUri: url.searchParams.get("redirect_uri") ?? "",
  };
}

function callbackRequest(provider: string, params: Record<string, string>): Request {
  const url = new URL(`${BASE}/api/auth/oauth/${provider}/callback`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Request(url, { headers: { host: "savelink.test" } });
}

function redirectTarget(response: Response): URL {
  return new URL(response.headers.get("location") ?? "");
}

function setCookieHeader(response: Response): string {
  return response.headers.get("set-cookie") ?? "";
}

function sessionCookieValue(response: Response): string | null {
  const match = setCookieHeader(response).match(/linknest_session=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

describe("Google / GitHub OAuth flow", () => {
  it("creates a new Google account, sets a session cookie, and reuses it next time", async () => {
    const first = await startFlow("google", "/app/friends");
    expect(first.response.status).toBe(302);
    expect(first.url.origin + first.url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(first.url.searchParams.get("client_id")).toBe("google-client-id");
    expect(first.redirectUri).toBe(`${BASE}/api/auth/oauth/google/callback`);
    expect(first.url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(first.url.searchParams.get("code_challenge")).toBeTruthy();
    expect(first.state).toBeTruthy();
    expect(first.redirectUri).not.toContain("code_verifier");

    const tokenBodies: URLSearchParams[] = [];
    mockProviderFetch({
      "https://oauth2.googleapis.com/token": (init) => {
        tokenBodies.push(new URLSearchParams(String(init?.body ?? "")));
        return jsonResponse({ access_token: "google-access-token" });
      },
      "https://openidconnect.googleapis.com/v1/userinfo": () =>
        jsonResponse({
          sub: "google-sub-1001",
          email: "New.User@Example.com",
          email_verified: true,
          name: "New User",
        }),
    });

    const callback = await callbackOAuth(
      callbackRequest("google", { code: "google-code-1", state: first.state }),
      ctx("google"),
    );
    expect(callback.status).toBe(302);
    expect(redirectTarget(callback).href).toBe(`${BASE}/app/friends`);
    const cookie = setCookieHeader(callback);
    expect(cookie).toContain("linknest_session=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=lax");

    const token = sessionCookieValue(callback);
    expect(token).toBeTruthy();
    const user = getUserBySessionToken(token);
    expect(user?.email).toBe("new.user@example.com");
    expect(user?.name).toBe("New User");
    expect(user?.username).toBe("newuser");

    // PKCE verifier and secret were sent to the token endpoint; the verifier is not the state.
    expect(tokenBodies).toHaveLength(1);
    expect(tokenBodies[0].get("grant_type")).toBe("authorization_code");
    expect(tokenBodies[0].get("code")).toBe("google-code-1");
    expect(tokenBodies[0].get("client_secret")).toBe("google-client-secret");
    expect(tokenBodies[0].get("redirect_uri")).toBe(`${BASE}/api/auth/oauth/google/callback`);
    expect(tokenBodies[0].get("code_verifier")).toBeTruthy();
    expect(tokenBodies[0].get("code_verifier")).not.toBe(first.state);

    const link = getDb()
      .prepare("SELECT provider, provider_account_id, user_id, email FROM oauth_accounts WHERE user_id = ?")
      .get(user!.id) as
      | { provider: string; provider_account_id: string; user_id: string; email: string }
      | undefined;
    expect(link).toEqual({
      provider: "google",
      provider_account_id: "google-sub-1001",
      user_id: user!.id,
      email: "new.user@example.com",
    });

    // OAuth-only accounts have no usable password.
    expect(await authenticateUser("new.user@example.com", "password123")).toBeNull();

    // Second sign-in with the same Google identity reuses the account.
    const second = await startFlow("google");
    const again = await callbackOAuth(
      callbackRequest("google", { code: "google-code-2", state: second.state }),
      ctx("google"),
    );
    expect(again.status).toBe(302);
    expect(redirectTarget(again).href).toBe(`${BASE}/app`);
    expect(getUserBySessionToken(sessionCookieValue(again))?.id).toBe(user!.id);
    const count = getDb().prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number };
    expect(count.c).toBe(1);
  });

  it("links GitHub to an existing password account with the same verified email", async () => {
    const existing = await createUser({
      name: "Existing Person",
      email: "existing@example.com",
      password: "password123",
    });
    const flow = await startFlow("github", "/app/library");
    expect(flow.url.origin + flow.url.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(flow.redirectUri).toBe(`${BASE}/api/auth/oauth/github/callback`);
    expect(flow.url.searchParams.get("scope")).toBe("read:user user:email");

    const fetchMock = mockProviderFetch({
      "https://github.com/login/oauth/access_token": (init) => {
        const body = new URLSearchParams(String(init?.body ?? ""));
        expect(body.get("client_id")).toBe("github-client-id");
        expect(body.get("client_secret")).toBe("github-client-secret");
        expect(body.get("code_verifier")).toBeTruthy();
        return jsonResponse({ access_token: "github-access-token", token_type: "bearer" });
      },
      "https://api.github.com/user": (init) => {
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe("Bearer github-access-token");
        return jsonResponse({ id: 424242, login: "existing-dev", name: "Existing Dev" });
      },
      "https://api.github.com/user/emails": () =>
        jsonResponse([
          { email: "private@example.com", primary: false, verified: true },
          { email: "existing@example.com", primary: true, verified: true },
        ]),
    });

    const response = await callbackOAuth(
      callbackRequest("github", { code: "github-code-1", state: flow.state }),
      ctx("github"),
    );
    expect(response.status).toBe(302);
    expect(redirectTarget(response).href).toBe(`${BASE}/app/library`);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(getUserBySessionToken(sessionCookieValue(response))?.id).toBe(existing.id);

    // Existing password login still works, and the account is linked once.
    expect((await authenticateUser("existing@example.com", "password123"))?.id).toBe(existing.id);
    const links = getDb()
      .prepare("SELECT provider, provider_account_id, email FROM oauth_accounts WHERE user_id = ?")
      .all(existing.id) as Array<{ provider: string; provider_account_id: string; email: string }>;
    expect(links).toEqual([
      { provider: "github", provider_account_id: "424242", email: "existing@example.com" },
    ]);
    const userCount = getDb().prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number };
    expect(userCount.c).toBe(1);
  });

  it("creates GitHub accounts with unique usernames for colliding logins", async () => {
    await createUser({
      name: "Someone",
      email: "someone@example.com",
      username: "octocat",
      password: "password123",
    });
    const fetchMock = mockProviderFetch({
      "https://github.com/login/oauth/access_token": () => jsonResponse({ access_token: "tok" }),
      "https://api.github.com/user": () =>
        jsonResponse({ id: 99, login: "octocat", name: "Mona Octocat" }),
      "https://api.github.com/user/emails": () =>
        jsonResponse([{ email: "mona@example.com", primary: true, verified: true }]),
    });
    const flow = await startFlow("github");
    const response = await callbackOAuth(
      callbackRequest("github", { code: "c1", state: flow.state }),
      ctx("github"),
    );
    expect(response.status).toBe(302);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const user = getUserBySessionToken(sessionCookieValue(response));
    expect(user?.email).toBe("mona@example.com");
    expect(user?.name).toBe("Mona Octocat");
    expect(user?.username).toBe("octocat-2");
  });

  it("rejects unverified emails before creating an account", async () => {
    const flow = await startFlow("google", "/app/friends");
    mockProviderFetch({
      "https://oauth2.googleapis.com/token": () => jsonResponse({ access_token: "tok" }),
      "https://openidconnect.googleapis.com/v1/userinfo": () =>
        jsonResponse({
          sub: "google-unverified",
          email: "unverified@example.com",
          email_verified: false,
          name: "Unverified User",
        }),
    });
    const response = await callbackOAuth(
      callbackRequest("google", { code: "code", state: flow.state }),
      ctx("google"),
    );
    expect(response.status).toBe(302);
    const target = redirectTarget(response);
    expect(target.pathname).toBe("/login");
    expect(target.searchParams.get("oauthError")).toBe("email_unverified");
    expect(target.searchParams.get("next")).toBe("/app/friends");
    expect(setCookieHeader(response)).not.toContain("linknest_session=");
    expect((getDb().prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c).toBe(0);
  });

  it("handles provider cancel, single-use state replay, expiry, and missing credentials", async () => {
    const first = await startFlow("google", "/app/recall");
    const cancelled = await callbackOAuth(
      callbackRequest("google", { error: "access_denied", state: first.state }),
      ctx("google"),
    );
    expect(cancelled.status).toBe(302);
    expect(redirectTarget(cancelled).searchParams.get("oauthError")).toBe("cancelled");
    expect(redirectTarget(cancelled).searchParams.get("next")).toBe("/app/recall");
    expect(setCookieHeader(cancelled)).not.toContain("linknest_session=");

    // The cancel consumed the state: it cannot be replayed with a code.
    const replay = await callbackOAuth(
      callbackRequest("google", { code: "replayed", state: first.state }),
      ctx("google"),
    );
    expect(replay.status).toBe(302);
    expect(redirectTarget(replay).searchParams.get("oauthError")).toBe("expired");

    // Expired states are rejected and removed.
    const expiring = await startFlow("github");
    getDb()
      .prepare("UPDATE oauth_states SET expires_at = ?")
      .run(new Date(Date.now() - OAUTH_STATE_TTL_MS).toISOString());
    const expired = await callbackOAuth(
      callbackRequest("github", { code: "late", state: expiring.state }),
      ctx("github"),
    );
    expect(redirectTarget(expired).searchParams.get("oauthError")).toBe("expired");

    // Unknown state and provider errors.
    const unknown = await callbackOAuth(
      callbackRequest("google", { code: "x", state: "not-a-real-state" }),
      ctx("google"),
    );
    expect(redirectTarget(unknown).searchParams.get("oauthError")).toBe("expired");

    // Missing credentials hide the provider.
    delete process.env.GITHUB_CLIENT_ID;
    const unavailable = await startFlow("github");
    expect(unavailable.response.status).toBe(302);
    expect(redirectTarget(unavailable.response).pathname).toBe("/login");
    expect(redirectTarget(unavailable.response).searchParams.get("oauthError")).toBe("unavailable");
    const unsupported = await startFlow("apple");
    expect(redirectTarget(unsupported.response).searchParams.get("oauthError")).toBe("unavailable");
  });

  it("returns a clean error when the token or profile request fails", async () => {
    const flow = await startFlow("google", "/app");
    mockProviderFetch({
      "https://oauth2.googleapis.com/token": () => jsonResponse({ error: "invalid_grant" }, 400),
    });
    const failed = await callbackOAuth(
      callbackRequest("google", { code: "bad", state: flow.state }),
      ctx("google"),
    );
    expect(failed.status).toBe(302);
    expect(redirectTarget(failed).searchParams.get("oauthError")).toBe("failed");
    expect(setCookieHeader(failed)).not.toContain("linknest_session=");
  });
});
