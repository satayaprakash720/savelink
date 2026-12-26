import { NextResponse } from "next/server";
import { createSession, sessionCookieName, sessionCookieOptions } from "@/lib/auth";
import { AppError } from "@/lib/errors";
import {
  buildOAuthErrorUrl,
  consumeOAuthState,
  exchangeOAuthCode,
  fetchOAuthProfile,
  getOAuthCredentials,
  isOAuthProvider,
  oauthBaseUrl,
  resolveOAuthUser,
} from "@/lib/oauth";
import { safeNextPath } from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ provider: string }> };

/**
 * Google/GitHub OAuth callback. Validates the single-use state, exchanges the
 * code (with PKCE + client secret) for a token, reads the verified profile,
 * links or creates the SaveLink account, sets the normal session cookie and
 * redirects back into the app. Provider tokens are never stored or exposed.
 */
export async function GET(request: Request, context: RouteContext) {
  const { provider } = await context.params;
  const base = oauthBaseUrl(request);
  const fail = (code: string, nextPath?: string | null) =>
    NextResponse.redirect(buildOAuthErrorUrl(base, code, nextPath), 302);

  if (!isOAuthProvider(provider) || !getOAuthCredentials(provider)) {
    return fail("unavailable");
  }

  const params = new URL(request.url).searchParams;
  const state = params.get("state")?.trim() ?? "";

  // The user pressed Cancel / denied access at the provider.
  if (params.get("error")) {
    const stored = state ? consumeOAuthState(state) : null;
    const nextPath = stored && stored.provider === provider ? stored.nextPath : null;
    return fail(params.get("error") === "access_denied" ? "cancelled" : "failed", nextPath);
  }

  const code = params.get("code")?.trim() ?? "";
  if (!code || !state) return fail("failed");

  const stored = consumeOAuthState(state);
  if (!stored || stored.provider !== provider) return fail("expired");

  try {
    const accessToken = await exchangeOAuthCode(provider, {
      code,
      redirectUri: stored.redirectUri,
      codeVerifier: stored.codeVerifier,
    });
    if (!accessToken) return fail("failed", stored.nextPath);

    const profile = await fetchOAuthProfile(provider, accessToken);
    if (!profile) return fail("failed", stored.nextPath);
    if (!profile.emailVerified) return fail("email_unverified", stored.nextPath);

    const result = resolveOAuthUser(provider, profile);
    const { token } = createSession(result.user.id);
    const destination = safeNextPath(stored.nextPath) ?? "/app";
    const response = NextResponse.redirect(new URL(destination, base), 302);
    response.cookies.set(sessionCookieName, token, sessionCookieOptions(request));
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    if (error instanceof AppError && error.code) {
      return fail(error.code, stored.nextPath);
    }
    console.error("[oauth] callback failed:", error);
    return fail("failed", stored.nextPath);
  }
}
