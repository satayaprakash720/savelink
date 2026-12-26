import type { Metadata } from "next";
import { LibraryView } from "@/components/LibraryView";
import { requirePageUser } from "@/lib/auth-server";
import { listGroupsForUser } from "@/lib/groups";
import { listAccessibleItems, type ItemFilters } from "@/lib/items";

export const metadata: Metadata = { title: "My Library" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const PLATFORM_VALUES = new Set([
  "youtube",
  "tiktok",
  "instagram",
  "facebook",
  "x",
  "linkedin",
  "reddit",
  "spotify",
  "website",
]);
const KIND_VALUES = new Set(["video", "article", "page"]);

export default async function LibraryPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePageUser();
  const params = await searchParams;
  const groups = listGroupsForUser(user.id);

  const scopeRaw = first(params.scope) ?? "all";
  const platform = first(params.platform) ?? "all";
  const kind = first(params.kind) ?? "all";
  const q = (first(params.q) ?? "").slice(0, 200);

  let initialScope = "all";
  const filters: ItemFilters = {};
  if (scopeRaw === "personal") {
    initialScope = "personal";
    filters.personal = true;
  } else if (scopeRaw.startsWith("group:")) {
    const groupId = scopeRaw.slice("group:".length);
    if (groups.some((group) => group.id === groupId)) {
      initialScope = scopeRaw;
      filters.groupId = groupId;
    }
  }
  if (PLATFORM_VALUES.has(platform)) filters.platform = platform;
  if (KIND_VALUES.has(kind)) filters.kind = kind;

  const initialItems = listAccessibleItems(user.id, filters);

  return (
    <div className="page-stack">
      <LibraryView
        groups={groups}
        initialItems={initialItems}
        initialQuery={q}
        initialScope={initialScope}
        initialPlatform={PLATFORM_VALUES.has(platform) ? platform : "all"}
        initialKind={KIND_VALUES.has(kind) ? kind : "all"}
      />
    </div>
  );
}
