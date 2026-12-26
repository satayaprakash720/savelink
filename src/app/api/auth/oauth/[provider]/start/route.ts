import { NextResponse } from "next/server";
import {
  buildAuthorizeUrl,
  codeChallengeFor,
  createOAuthStateRecord,
  getOAuthCredentials,
  isOAuthOriginAllowed,
  isOAuthProvider,
  oauthBaseUrl,
  oauthRedirectUri,
} from "@/lib/oauth";
import { safeNextPath } from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ provider: string }> };

/**
 * Starts Google/GitHub sign-in: creates a single-use PKCE + state record and
 * redirects to the provider's consent screen. No secrets ever reach the browser.
 */
export async function GET(request: Request, context: RouteContext) {
  const { provider } = await context.params;
  const base = oauthBaseUrl(request);
  const fail = () =>
    NextResponse.redirect(new URL("/login?oauthError=unavailable", base), 302);

  if (!isOAuthProvider(provider)) return fail();
  const credentials = getOAuthCredentials(provider);
  if (!credentials) return fail();
  if (!isOAuthOriginAllowed(request.headers)) return fail();

  const nextPath = safeNextPath(new URL(request.url).searchParams.get("next"));
  const redirectUri = oauthRedirectUri(provider, request);
  const { state, codeVerifier } = createOAuthStateRecord(provider, nextPath, redirectUri);
  const authorizeUrl = buildAuthorizeUrl(provider, {
    clientId: credentials.clientId,
    redirectUri,
    state,
    codeChallenge: codeChallengeFor(codeVerifier),
  });

  const response = NextResponse.redirect(authorizeUrl, 302);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
