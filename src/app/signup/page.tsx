import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { getSessionUser } from "@/lib/auth-server";
import {
  configuredOAuthProviders,
  isOAuthOriginAllowed,
  oauthErrorMessage,
} from "@/lib/oauth";
import { safeNextPath } from "@/lib/share";

export const metadata: Metadata = { title: "Create your account" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignupPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const nextPath = safeNextPath(first(params.next));
  const user = await getSessionUser();
  if (user) redirect(nextPath ?? "/app");
  const demoEnabled =
    process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_DEMO_ENABLED === "true";
  const requestHeaders = await headers();
  const oauthProviders = isOAuthOriginAllowed(requestHeaders)
    ? configuredOAuthProviders()
    : [];
  const oauthError = oauthErrorMessage(first(params.oauthError));
  return (
    <AuthForm
      mode="signup"
      demoEnabled={demoEnabled}
      nextPath={nextPath ?? undefined}
      oauthProviders={oauthProviders}
      initialError={oauthError}
    />
  );
}
