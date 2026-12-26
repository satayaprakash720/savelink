import type { Metadata } from "next";
import { GroupsManager } from "@/components/GroupsManager";
import { requirePageUser } from "@/lib/auth-server";
import { listGroupsForUser } from "@/lib/groups";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage() {
  const user = await requirePageUser();
  const groups = listGroupsForUser(user.id);
  return <GroupsManager initialGroups={groups} />;
}
