import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Download,
  FileText,
  FolderUp,
  Lock,
} from "lucide-react";
import { LibraryView } from "@/components/LibraryView";
import { requirePageUser } from "@/lib/auth-server";
import { formatBytes } from "@/lib/file-policy";
import { listFilesForFriend } from "@/lib/files";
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
  const files = listFilesForFriend(user.id, id);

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
              {friend.itemCount} {friend.itemCount === 1 ? "saved link" : "saved links"} ·{" "}
              {friend.fileCount} {friend.fileCount === 1 ? "file" : "files"} · Friends since{" "}
              {formatDate(friend.friendsSince)}
            </p>
          </div>
        </div>

        <div className="friend-readonly-note">
          <Lock size={16} aria-hidden="true" />
          <span>You can browse and download, but only {friend.name} can edit or delete.</span>
        </div>
      </section>

      <div className="group-layout">
        <div className="group-main">
          <section className="group-library-section">
            <div className="section-row">
              <div>
                <h2>Saved links &amp; notes</h2>
                <p>
                  Search {friend.name}&apos;s personal saved links. Open any link to read their
                  notes.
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
        </div>

        <aside className="group-side">
          <section className="panel friend-files-panel" data-testid="friend-file-list">
            <div className="panel-head">
              <div>
                <h2>
                  <FolderUp size={18} aria-hidden="true" /> Files{" "}
                  <span className="count-badge">{files.length}</span>
                </h2>
                <p>Completed uploads shared with friends, ready to download.</p>
              </div>
            </div>
            {files.length > 0 ? (
              <ul className="friend-file-items">
                {files.map((file) => (
                  <li
                    key={file.id}
                    className="friend-file-card"
                    data-testid="friend-file-card"
                    data-file-id={file.id}
                  >
                    <span className="file-icon" aria-hidden="true">
                      <FileText size={19} />
                    </span>
                    <div className="friend-file-text">
                      <strong>{file.name}</strong>
                      <span>
                        {formatBytes(file.sizeBytes)} · {formatDate(file.createdAt)}
                      </span>
                      {file.expiresAt ? (
                        <span className="file-expiry expiry-large">
                          Expires {formatDate(file.expiresAt)}
                        </span>
                      ) : (
                        <span className="file-expiry expiry-permanent">Permanent</span>
                      )}
                    </div>
                    <a
                      className="btn btn-secondary btn-xs"
                      href={`/api/friends/${friend.id}/files/${file.id}/download`}
                      data-testid="friend-file-download"
                    >
                      <Download size={14} aria-hidden="true" />
                      Download
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="friend-file-empty" data-testid="friend-files-empty">
                <FileText size={24} aria-hidden="true" />
                <p>{friend.name} hasn&apos;t uploaded any files yet.</p>
              </div>
            )}
            <p className="friend-file-policy">
              Completed files only. Expired large files are removed automatically.
            </p>
          </section>

          <div className="group-side-note">
            <Lock size={17} aria-hidden="true" />
            <p>
              Only accepted friends can see this page. Group libraries stay private to their own
              members, and Ask Your Nest searches only your own library.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
