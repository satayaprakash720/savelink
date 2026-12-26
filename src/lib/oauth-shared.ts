/**
 * Client-safe OAuth metadata and copy. No Node APIs live here so both the
 * server OAuth routes and the AuthForm client component can import it.
 */
export const OAUTH_PROVIDERS = ["google", "github"] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const OAUTH_PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  github: "GitHub",
};

export function isOAuthProvider(value: string): value is OAuthProvider {
  return (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

/** Turns a short `?oauthError=` code into a concise, user-facing message. */
export function oauthErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  switch (code) {
    case "cancelled":
      return "Sign-in was cancelled.";
    case "expired":
      return "That sign-in link expired. Please try again.";
    case "email_unverified":
      return "Your Google or GitHub email isn't verified, so we couldn't sign in.";
    case "unavailable":
      return "That sign-in option isn't available right now.";
    case "failed":
      return "We couldn't sign in with Google or GitHub. Please try again.";
    default:
      return "We couldn't sign you in. Please try again.";
  }
}

/** Keeps only known error codes so stray query values can never be echoed. */
export function normalizeOAuthErrorCode(value: string | null | undefined): string | null {
  if (!value) return null;
  return ["cancelled", "expired", "email_unverified", "unavailable", "failed"].includes(value)
    ? value
    : "failed";
}
