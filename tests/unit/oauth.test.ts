import { afterEach, describe, expect, it } from "vitest";
import {
  buildAuthorizeUrl,
  buildOAuthErrorUrl,
  codeChallengeFor,
  createCodeVerifier,
  normalizeBaseUrl,
  normalizeOAuthEmail,
  oauthBaseUrl,
  oauthErrorMessage,
  oauthRedirectUri,
  pickGitHubVerifiedEmail,
  isOAuthOriginAllowed,
  normalizeOAuthErrorCode,
} from "@/lib/oauth";

const originalEnv = { ...process.env };

afterEach(() => {
  for (const key of ["OAUTH_BASE_URL", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

describe("OAuth base URL and origin helpers", () => {
  it("normalizes https origins and localhost http origins only", () => {
    expect(normalizeBaseUrl("https://savelink.example.ts.net/some/path/?x=1#top")).toBe(
      "https://savelink.example.ts.net",
    );
    expect(normalizeBaseUrl("http://localhost:8000/")).toBe("http://localhost:8000");
    expect(normalizeBaseUrl("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    expect(normalizeBaseUrl("http://[::1]:3000")).toBe("http://[::1]:3000");
    expect(normalizeBaseUrl("http://192.168.1.21:8000")).toBeNull();
    expect(normalizeBaseUrl("http://savelink.example.com")).toBeNull();
    expect(normalizeBaseUrl("ftp://localhost")).toBeNull();
    expect(normalizeBaseUrl("https://user:pass@example.com")).toBeNull();
    expect(normalizeBaseUrl("")).toBeNull();
    expect(normalizeBaseUrl(null)).toBeNull();
  });

  it("prefers OAUTH_BASE_URL and otherwise follows proxy headers", () => {
    delete process.env.OAUTH_BASE_URL;
    const proxied = new Request("http://127.0.0.1:8000/api/auth/oauth/google/start", {
      headers: {
        "x-forwarded-host": "savelink-vm.tail1234.ts.net",
        "x-forwarded-proto": "https",
      },
    });
    expect(oauthBaseUrl(proxied)).toBe("https://savelink-vm.tail1234.ts.net");
    expect(oauthRedirectUri("google", proxied)).toBe(
      "https://savelink-vm.tail1234.ts.net/api/auth/oauth/google/callback",
    );
    expect(oauthRedirectUri("github", proxied)).toBe(
      "https://savelink-vm.tail1234.ts.net/api/auth/oauth/github/callback",
    );

    const local = new Request("http://localhost:8000/api/auth/oauth/github/start");
    expect(oauthBaseUrl(local)).toBe("http://localhost:8000");
    expect(oauthRedirectUri("github", local)).toBe(
      "http://localhost:8000/api/auth/oauth/github/callback",
    );

    process.env.OAUTH_BASE_URL = "https://savelink.example.com/";
    expect(oauthBaseUrl(local)).toBe("https://savelink.example.com");
    expect(oauthRedirectUri("google", local)).toBe(
      "https://savelink.example.com/api/auth/oauth/google/callback",
    );
  });

  it("shows OAuth only from HTTPS or localhost origins", () => {
    delete process.env.OAUTH_BASE_URL;
    expect(isOAuthOriginAllowed(new Headers({ host: "localhost:8000" }))).toBe(true);
    expect(isOAuthOriginAllowed(new Headers({ host: "127.0.0.1:8000" }))).toBe(true);
    expect(
      isOAuthOriginAllowed(
        new Headers({ host: "savelink.example.com", "x-forwarded-proto": "https" }),
      ),
    ).toBe(true);
    expect(isOAuthOriginAllowed(new Headers({ host: "10.75.87.13:8000" }))).toBe(false);
    expect(isOAuthOriginAllowed(new Headers())).toBe(false);
    process.env.OAUTH_BASE_URL = "https://savelink.example.com";
    expect(isOAuthOriginAllowed(new Headers({ host: "10.75.87.13:8000" }))).toBe(true);
  });
});

describe("OAuth PKCE, state and provider URLs", () => {
  it("derives a known S256 code challenge and random verifiers", () => {
    expect(codeChallengeFor("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
    const a = createCodeVerifier();
    const b = createCodeVerifier();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(43);
  });

  it("builds provider authorize URLs with PKCE and the right scopes", () => {
    const google = new URL(
      buildAuthorizeUrl("google", {
        clientId: "google-client",
        redirectUri: "https://savelink.example.com/api/auth/oauth/google/callback",
        state: "state-123",
        codeChallenge: "challenge-abc",
      }),
    );
    expect(google.origin + google.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(google.searchParams.get("client_id")).toBe("google-client");
    expect(google.searchParams.get("redirect_uri")).toBe(
      "https://savelink.example.com/api/auth/oauth/google/callback",
    );
    expect(google.searchParams.get("response_type")).toBe("code");
    expect(google.searchParams.get("scope")).toBe("openid email profile");
    expect(google.searchParams.get("state")).toBe("state-123");
    expect(google.searchParams.get("code_challenge")).toBe("challenge-abc");
    expect(google.searchParams.get("code_challenge_method")).toBe("S256");
    expect(google.searchParams.get("prompt")).toBe("select_account");

    const github = new URL(
      buildAuthorizeUrl("github", {
        clientId: "github-client",
        redirectUri: "https://savelink.example.com/api/auth/oauth/github/callback",
        state: "state-456",
        codeChallenge: "challenge-def",
      }),
    );
    expect(github.origin + github.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(github.searchParams.get("scope")).toBe("read:user user:email");
    expect(github.searchParams.get("code_challenge")).toBe("challenge-def");
    expect(github.searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("normalizes emails and picks a verified GitHub email", () => {
    expect(normalizeOAuthEmail("  User@Example.COM ")).toBe("user@example.com");
    expect(normalizeOAuthEmail("not-an-email")).toBeNull();

    expect(
      pickGitHubVerifiedEmail([
        { email: "unverified@example.com", primary: true, verified: false },
        { email: "verified@example.com", primary: false, verified: true },
      ]),
    ).toEqual({ email: "verified@example.com", emailVerified: true });

    expect(
      pickGitHubVerifiedEmail([
        { email: "secondary@example.com", primary: false, verified: true },
        { email: "primary@example.com", primary: true, verified: true },
      ]),
    ).toEqual({ email: "primary@example.com", emailVerified: true });

    expect(
      pickGitHubVerifiedEmail([{ email: "only-unverified@example.com", primary: true, verified: false }]),
    ).toEqual({ email: "only-unverified@example.com", emailVerified: false });
    expect(pickGitHubVerifiedEmail([{ email: "bad", verified: true }])).toEqual({
      email: "",
      emailVerified: false,
    });
    expect(pickGitHubVerifiedEmail(null)).toEqual({ email: "", emailVerified: false });
  });

  it("keeps OAuth error codes allow-listed with friendly copy", () => {
    expect(normalizeOAuthErrorCode("cancelled")).toBe("cancelled");
    expect(normalizeOAuthErrorCode("<script>")).toBe("failed");
    expect(normalizeOAuthErrorCode(undefined)).toBeNull();
    expect(oauthErrorMessage("cancelled")).toMatch(/cancelled/i);
    expect(oauthErrorMessage("email_unverified")).toMatch(/isn.t verified/i);
    expect(oauthErrorMessage("expired")).toMatch(/expired/i);
    expect(oauthErrorMessage("unavailable")).toMatch(/isn.t available/i);
    expect(oauthErrorMessage(null)).toBeNull();

    expect(buildOAuthErrorUrl("https://savelink.example.com", "cancelled", "/app/friends")).toBe(
      "https://savelink.example.com/login?oauthError=cancelled&next=%2Fapp%2Ffriends",
    );
    expect(buildOAuthErrorUrl("https://savelink.example.com", "failed", "https://evil.test")).toBe(
      "https://savelink.example.com/login?oauthError=failed",
    );
  });
});
