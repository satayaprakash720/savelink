import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  FolderUp,
  Film,
  Plus,
  Share2,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { BookmarkletCard } from "@/components/BookmarkletCard";
import { CoachCallout } from "@/components/CoachCallout";
import { FileCountdown, PermanentBadge } from "@/components/FileCountdown";
import { ItemCard } from "@/components/ItemCard";
import { QuickAdd } from "@/components/QuickAdd";
import { requirePageUser } from "@/lib/auth-server";
import { FILE_POLICY_NOTICE, formatBytes } from "@/lib/file-policy";
import { listFilesForUser } from "@/lib/files";
import { avatarTone, firstName, initials, statusLabel } from "@/lib/format";
import { listGroupsForUser } from "@/lib/groups";
import { listAccessibleItems } from "@/lib/items";
import { extractSharedUrl } from "@/lib/share";

export const metadata: Metadata = { title: "Home" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePageUser();
  const params = await searchParams;
  const items = listAccessibleItems(user.id);
  const groups = listGroupsForUser(user.id);
  const files = listFilesForUser(user.id);
  const recentFiles = files.slice(0, 3);

  const sharedUrl = extractSharedUrl({
    url: first(params.url),
    text: first(params.text),
    title: first(params.title),
  });
  const focusAdd = first(params.add) === "1" || Boolean(sharedUrl);

  const stats = [
    {
      label: "Links saved",
      value: items.length,
      hint: items.length ? "Across your libraries" : "Your memory starts here",
      icon: Bookmark,
      tone: "lime",
    },
    {
      label: "Summaries ready",
      value: items.filter((item) => Boolean(item.summary)).length,
      hint: "Ready to read in seconds",
      icon: Sparkles,
      tone: "coral",
    },
    {
      label: "Videos understood",
      value: items.filter((item) => item.kind === "video").length,
      hint: "No rewatch needed",
      icon: Film,
      tone: "sky",
    },
    {
      label: "Shared groups",
      value: groups.length,
      hint: groups.length ? "Learning together" : "Invite a friend",
      icon: UsersRound,
      tone: "gold",
    },
  ];

  const recent = items.slice(0, 3);
  const readyCount = items.filter((item) => item.status === "ready").length;
  const needsHelp = items.filter((item) => item.status !== "ready");
  const firstNeedsHelp = needsHelp[0];

  return (
    <div className="page-stack">
      <header className="page-head">
        <div>
          <p className="eyebrow">Home</p>
          <h1>
            {greeting()}, {firstName(user.name)}.
          </h1>
          <p className="page-sub">
            {items.length === 0
              ? "No saved links yet."
              : `${items.length} saved link${items.length === 1 ? "" : "s"}${
                  readyCount ? ` · ${readyCount} ready` : ""
                }`}
          </p>
        </div>
        <Link href="/app/library" className="btn btn-secondary btn-sm page-head-action">
          Open library
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </header>

      {sharedUrl && (
        <div className="share-banner" role="status">
          <Share2 size={17} aria-hidden="true" />
          <span>We caught this link from your share menu. Choose where to save it below.</span>
        </div>
      )}

      <QuickAdd groups={groups} initialUrl={sharedUrl} autoFocus={focusAdd} />

      <CoachCallout />

      <div className="home-tools-grid">
        <section className="panel dashboard-files-panel" data-testid="dashboard-file-notice">
          <div className="dashboard-files-head">
            <div className="dashboard-files-copy">
              <p className="eyebrow">Files</p>
              <h2>Recent files</h2>
            </div>
            <Link href="/app/files" className="btn btn-primary btn-sm">
              <FolderUp size={16} aria-hidden="true" />
              Open Files
            </Link>
          </div>
          <div className="file-policy">
            <AlertCircle size={17} aria-hidden="true" />
            <p>{FILE_POLICY_NOTICE}</p>
          </div>
          {recentFiles.length > 0 ? (
            <ul className="dashboard-file-list">
              {recentFiles.map((file) => (
                <li key={file.id} className="dashboard-file-row">
                  <span className="dashboard-file-name">
                    {file.name}
                    <small>{formatBytes(file.sizeBytes)}</small>
                  </span>
                  {file.status !== "complete" ? (
                    <span className="file-expiry expiry-incomplete">Upload not finished</span>
                  ) : file.expiresAt ? (
                    <FileCountdown expiresAt={file.expiresAt} />
                  ) : (
                    <PermanentBadge />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="dashboard-files-empty">No files yet.</p>
          )}
        </section>

        <BookmarkletCard />
      </div>

      <section className="stats-grid" aria-label="Your SaveLink at a glance">
        {stats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="stat-card">
              <span className={`stat-icon stat-icon-${stat.tone}`}>
                <Icon size={19} aria-hidden="true" />
              </span>
              <div>
                <strong className="stat-value">{stat.value}</strong>
                <span className="stat-label">{stat.label}</span>
                <small>{stat.hint}</small>
              </div>
            </div>
          );
        })}
      </section>

      <section className="home-section">
        <div className="section-row">
          <div>
            <h2>Recently saved</h2>
            <p>Pick up where you left off.</p>
          </div>
          {items.length > 0 && (
            <Link href="/app/library" className="text-link">
              View all {items.length > 3 ? `(${items.length})` : ""}
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>

        {recent.length > 0 ? (
          <div className="items-grid">
            {recent.map((item) => (
              <ItemCard key={item.id} item={item} />
            ))}
          </div>
        ) : (
          <div className="empty-card empty-home">
            <div className="empty-illustration" aria-hidden="true">
              <span className="empty-ring empty-ring-one" />
              <span className="empty-ring empty-ring-two" />
              <span className="empty-icon">
                <Sparkles size={28} />
              </span>
              <span className="empty-chip empty-chip-one">
                <span className="mini-dot mini-dot-red" /> Video
              </span>
              <span className="empty-chip empty-chip-two">
                <span className="mini-dot mini-dot-green" /> Article
              </span>
              <span className="empty-chip empty-chip-three">
                <span className="mini-dot mini-dot-pink" /> Reel
              </span>
            </div>
            <div className="empty-copy">
              <h3>Your library starts with one link</h3>
              <p>
                Paste a link in the box above. SaveLink will read it, write a summary, pull out the
                keywords, and keep it ready whenever you need it.
              </p>
              <a href="#add-link" className="btn btn-primary btn-sm">
                <Plus size={16} aria-hidden="true" />
                Add your first link
              </a>
            </div>
          </div>
        )}
      </section>

      <section className="home-section">
        <div className="section-row">
          <div>
            <h2>Your groups</h2>
            <p>Shared libraries where you and your friends save links together.</p>
          </div>
          <Link href="/app/groups" className="text-link">
            {groups.length ? "Manage groups" : "Create a group"}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        {groups.length > 0 ? (
          <div className="group-preview-grid">
            {groups.slice(0, 3).map((group) => (
              <Link key={group.id} href={`/app/groups/${group.id}`} className="group-preview-card">
                <span className={`avatar avatar-md avatar-${avatarTone(group.id)}`}>
                  {initials(group.name)}
                </span>
                <div className="group-preview-text">
                  <strong>{group.name}</strong>
                  <span>
                    {group.memberCount} member{group.memberCount === 1 ? "" : "s"} · {group.itemCount}{" "}
                    link{group.itemCount === 1 ? "" : "s"}
                  </span>
                </div>
                <span className="group-preview-arrow">
                  <ArrowRight size={17} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="group-invite-card">
            <div className="group-invite-icon" aria-hidden="true">
              <UsersRound size={26} />
            </div>
            <div className="group-invite-copy">
              <h3>Learn together, remember together</h3>
              <p>
                Create a group library, share one invite code with your friends, and search the
                same great links without sending them back and forth.
              </p>
            </div>
            <Link href="/app/groups" className="btn btn-primary btn-sm">
              <Plus size={16} aria-hidden="true" />
              Create a group
            </Link>
          </div>
        )}
      </section>

      {firstNeedsHelp && (
        <p className="page-footnote">
          {needsHelp.length === 1
            ? "1 saved link could use a little help — look for the"
            : `${needsHelp.length} saved links could use a little help — look for the`}{" "}
          “{statusLabel(firstNeedsHelp.status)}” badge in your library.
        </p>
      )}
    </div>
  );
}
