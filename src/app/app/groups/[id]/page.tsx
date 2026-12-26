import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GroupDetail } from "@/components/GroupDetail";
import { requirePageUser } from "@/lib/auth-server";
import { getGroupForUser, getGroupMembersForUser, listGroupsForUser } from "@/lib/groups";
import { listAccessibleItems } from "@/lib/items";

export const metadata: Metadata = { title: "Group" };

type PageProps = { params: Promise<{ id: string }> };

export default async function GroupPage({ params }: PageProps) {
  const user = await requirePageUser();
  const { id } = await params;
  const group = getGroupForUser(id, user.id);
  if (!group) notFound();
  const members = getGroupMembersForUser(id, user.id);
  if (!members) notFound();

  const items = listAccessibleItems(user.id, { groupId: id });
  const allGroups = listGroupsForUser(user.id);

  return (
    <GroupDetail
      group={group}
      members={members}
      currentUser={user}
      items={items}
      allGroups={allGroups}
    />
  );
}
