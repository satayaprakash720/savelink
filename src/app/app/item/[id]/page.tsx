import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ItemDetail } from "@/components/ItemDetail";
import { isAiConfigured } from "@/lib/ai";
import { requirePageUser } from "@/lib/auth-server";
import { getItemForUser } from "@/lib/items";

export const metadata: Metadata = { title: "Saved link" };

type PageProps = { params: Promise<{ id: string }> };

export default async function ItemPage({ params }: PageProps) {
  const user = await requirePageUser();
  const { id } = await params;
  const item = getItemForUser(id, user.id);
  if (!item) notFound();
  const isFriendItem = item.userId !== user.id && item.groupId === null;

  return (
    <ItemDetail
      initialItem={item}
      currentUserId={user.id}
      transcriptionEnabled={isAiConfigured()}
      backHref={isFriendItem ? `/app/friends/${item.userId}` : "/app/library"}
      backLabel={isFriendItem ? "Back to friend's library" : "Back to library"}
    />
  );
}
