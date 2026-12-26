import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/Logo";
import { QuickSave } from "@/components/QuickSave";
import { getSessionUser } from "@/lib/auth-server";
import { listGroupsForUser } from "@/lib/groups";
import { extractSharedUrl } from "@/lib/share";

export const metadata: Metadata = { title: "Quick save" };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function cleanTitle(raw: string | undefined, url: string): string {
  const value = (raw ?? "").trim();
  if (!value || value === url || /^https?:\/\//i.test(value)) return "";
  return value.slice(0, 200);
}

/**
 * PWA share_target endpoint and bookmarklet landing page. Accepts shared
 * url/text/title params, remembers them through login, and saves in one click.
 */
export default async function SavePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const sharedUrl = extractSharedUrl({
    url: first(params.url),
    text: first(params.text),
    title: first(params.title),
  });
  const title = cleanTitle(first(params.title), sharedUrl);

  const user = await getSessionUser();
  if (!user) {
    const query = new URLSearchParams();
    for (const key of ["url", "text", "title", "autosave"]) {
      const value = first(params[key]);
      if (value) query.set(key, value);
    }
    const target = `/save${query.toString() ? `?${query.toString()}` : ""}`;
    redirect(`/login?next=${encodeURIComponent(target)}`);
  }

  const groups = listGroupsForUser(user.id);
  const autoSave = Boolean(sharedUrl);

  return (
    <main className="save-page">
      <div className="save-shell">
        <header className="save-top">
          <Logo href="/app" />
          <Link href="/app" className="btn btn-ghost btn-sm">
            <ArrowLeft size={15} aria-hidden="true" />
            Back to SaveLink
          </Link>
        </header>
        <QuickSave
          groups={groups}
          initialUrl={sharedUrl}
          initialTitle={title}
          autoSave={autoSave}
        />
      </div>
    </main>
  );
}
