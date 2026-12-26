import type { Metadata } from "next";
import { FriendsManager } from "@/components/FriendsManager";
import { requirePageUser } from "@/lib/auth-server";
import { listFriendsOverview } from "@/lib/friends";

export const metadata: Metadata = { title: "Friends" };
export const dynamic = "force-dynamic";

export default async function FriendsPage() {
  const user = await requirePageUser();
  const overview = listFriendsOverview(user.id);
  return <FriendsManager initialOverview={overview} currentUsername={user.username} />;
}
