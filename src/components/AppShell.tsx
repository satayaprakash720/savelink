"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Bookmark,
  Brain,
  FolderUp,
  House,
  LibraryBig,
  LogOut,
  Plus,
  Users,
  UsersRound,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { AssistantDock } from "@/components/AssistantDock";
import { FileTransfersProvider } from "@/components/FileTransfersProvider";
import { Logo } from "@/components/Logo";
import { useToast } from "@/components/Toast";
import { avatarTone, initials } from "@/lib/format";
import type { Group, PublicUser, StoredFile } from "@/lib/types";

type NavItem = {
  href: string;
  label: string;
  icon: typeof House;
  isActive: (pathname: string) => boolean;
};

const NAV_ITEMS: NavItem[] = [
  { href: "/app", label: "Home", icon: House, isActive: (path) => path === "/app" },
  {
    href: "/app/library",
    label: "My Library",
    icon: LibraryBig,
    isActive: (path) => path.startsWith("/app/library") || path.startsWith("/app/item"),
  },
  {
    href: "/app/files",
    label: "Files",
    icon: FolderUp,
    isActive: (path) => path.startsWith("/app/files"),
  },
  {
    href: "/app/recall",
    label: "Recall",
    icon: Brain,
    isActive: (path) => path.startsWith("/app/recall"),
  },
  {
    href: "/app/friends",
    label: "Friends",
    icon: Users,
    isActive: (path) => path.startsWith("/app/friends"),
  },
  {
    href: "/app/groups",
    label: "Groups",
    icon: UsersRound,
    isActive: (path) => path.startsWith("/app/groups"),
  },
];

export function AppShell({
  user,
  groups,
  initialFiles,
  children,
}: {
  user: PublicUser;
  groups: Group[];
  initialFiles: StoredFile[];
  children: ReactNode;
}) {
  const pathname = usePathname() || "/app";
  const router = useRouter();
  const { toast } = useToast();
  const [loggingOut, setLoggingOut] = useState(false);
  const userTone = avatarTone(user.id);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.push("/login");
      router.refresh();
    } catch {
      toast("We couldn't log you out. Please try again.", "error");
      setLoggingOut(false);
    }
  }

  return (
    <FileTransfersProvider initialFiles={initialFiles}>
      <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <Logo variant="light" href="/app" />
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`side-link${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={19} strokeWidth={2.1} aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="side-groups">
          <div className="side-heading">
            <span>Your groups</span>
            <Link href="/app/groups" className="side-heading-link" aria-label="Manage groups">
              <Plus size={16} aria-hidden="true" />
            </Link>
          </div>
          {groups.length === 0 ? (
            <p className="side-empty">
              Save links together with friends.{" "}
              <Link href="/app/groups">Create a group</Link>
            </p>
          ) : (
            <ul className="side-group-list">
              {groups.slice(0, 8).map((group) => (
                <li key={group.id}>
                  <Link
                    href={`/app/groups/${group.id}`}
                    className={`side-group-link${
                      pathname === `/app/groups/${group.id}` ? " is-active" : ""
                    }`}
                  >
                    <span className={`avatar avatar-xs avatar-${avatarTone(group.id)}`}>
                      {initials(group.name)}
                    </span>
                    <span className="side-group-name">{group.name}</span>
                    <span className="side-group-count">{group.itemCount}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="sidebar-foot">
          <div className="user-card">
            <span className={`avatar avatar-sm avatar-${userTone}`}>{initials(user.name)}</span>
            <div className="user-card-text">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-button icon-button-side"
            onClick={handleLogout}
            disabled={loggingOut}
            aria-label="Log out"
            title="Log out"
          >
            <LogOut size={18} aria-hidden="true" />
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="mobile-topbar">
          <Logo href="/app" />
          <div className="mobile-topbar-right">
            <span className={`avatar avatar-sm avatar-${userTone}`}>{initials(user.name)}</span>
            <button
              type="button"
              className="icon-button"
              onClick={handleLogout}
              disabled={loggingOut}
              aria-label="Log out"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="app-content">{children}</main>

        <nav className="bottom-nav" aria-label="Mobile navigation">
          {NAV_ITEMS.slice(0, 2).map((item) => {
            const Icon = item.icon;
            const active = item.isActive(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`bottom-link${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={21} aria-hidden="true" />
                <span>{item.label === "My Library" ? "Library" : item.label}</span>
              </Link>
            );
          })}
          <Link href="/app?add=1" className="bottom-add" aria-label="Save a new link">
            <span>
              <Bookmark size={21} aria-hidden="true" />
            </span>
            <small>Save</small>
          </Link>
          <Link
            href="/app/files"
            className={`bottom-link${pathname.startsWith("/app/files") ? " is-active" : ""}`}
            aria-current={pathname.startsWith("/app/files") ? "page" : undefined}
          >
            <FolderUp size={21} aria-hidden="true" />
            <span>Files</span>
          </Link>
          <Link
            href="/app/recall"
            className={`bottom-link${pathname.startsWith("/app/recall") ? " is-active" : ""}`}
            aria-current={pathname.startsWith("/app/recall") ? "page" : undefined}
          >
            <Brain size={21} aria-hidden="true" />
            <span>Recall</span>
          </Link>
          <Link
            href="/app/groups"
            className={`bottom-link${pathname.startsWith("/app/groups") ? " is-active" : ""}`}
            aria-current={pathname.startsWith("/app/groups") ? "page" : undefined}
          >
            <UsersRound size={21} aria-hidden="true" />
            <span>Groups</span>
          </Link>
          <Link
            href="/app/friends"
            className={`bottom-link${pathname.startsWith("/app/friends") ? " is-active" : ""}`}
            aria-current={pathname.startsWith("/app/friends") ? "page" : undefined}
          >
            <Users size={21} aria-hidden="true" />
            <span>Friends</span>
          </Link>
        </nav>
      </div>

      <AssistantDock />
      </div>
    </FileTransfersProvider>
  );
}
