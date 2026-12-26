import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { LibraryView } from "@/components/LibraryView";
import { requirePageUser } from "@/lib/auth-server";
import { avatarTone, formatDate, initials } from "@/lib/format";
import { getAcceptedFriend } from "@/lib/friends";
import { listFriendItems } from "@/lib/items";

export const metadata: Metadata = { title: "Friend's library" };
export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ id: string }> };

export default async function FriendLibraryPage({ params }: PageProps) {
  const user = await requirePageUser();
  const { id } = await params;
  const friend = getAcceptedFriend(user.id, id);
  if (!friend) notFound();

  const items = listFriendItems(user.id, id);

  return (
    <div className="page-stack group-page friend-page">
      <Link href="/app/friends" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        All friends
      </Link>

      <section className="group-hero friend-hero">
        <div className="group-hero-main">
          <span className={`avatar avatar-xl avatar-${avatarTone(friend.id)}`}>
            {initials(friend.name)}
          </span>
          <div className="group-hero-text">
            <p className="eyebrow eyebrow-light">Friend&apos;s library · read only</p>
            <div className="group-hero-title-row">
              <h1>{friend.name}</h1>
              <span className="friend-hero-handle">@{friend.username}</span>
            </div>
            <p className="group-hero-sub">
              {friend.itemCount} {friend.itemCount === 1 ? "saved link" : "saved links"} · Friends
              since {formatDate(friend.friendsSince)}
            </p>
          </div>
        </div>

        <div className="friend-readonly-note">
          <Lock size={16} aria-hidden="true" />
          <span>You can browse, but only {friend.name} can edit or delete.</span>
        </div>
      </section>

      <section className="group-library-section">
        <div className="section-row">
          <div>
            <h2>Saved links &amp; notes</h2>
            <p>
              Search {friend.name}&apos;s personal saved links. Open any link to read their notes.
            </p>
          </div>
        </div>
        <LibraryView
          groups={[]}
          initialItems={items}
          friendId={friend.id}
          friendName={friend.name}
          heading={`${friend.name}'s library`}
          subheading={`Search ${friend.name}'s saved links by title, keyword, or topic.`}
          compact
          showHeader={false}
        />
      </section>

      <div className="group-side-note">
        <Lock size={17} aria-hidden="true" />
        <p>
          Only accepted friends can see this page. Group libraries stay private to their own
          members, and Ask Your Nest searches only your own library.
        </p>
      </div>
    </div>
  );
}
