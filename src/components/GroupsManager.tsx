"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Copy,
  Loader2,
  Plus,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useToast } from "@/components/Toast";
import { copyText } from "@/lib/clipboard";
import { avatarTone, formatInviteCode, initials } from "@/lib/format";
import type { Group } from "@/lib/types";

export function GroupsManager({ initialGroups }: { initialGroups: Group[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [groups] = useState<Group[]>(initialGroups);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setCreateError(null);
    if (name.trim().length < 2) {
      setCreateError("Give your group a name of at least 2 characters.");
      return;
    }
    setCreating(true);
    try {
      const response = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      let data: { group?: Group; error?: string } = {};
      try {
        data = (await response.json()) as typeof data;
      } catch {
        // handled below
      }
      if (!response.ok || !data.group) {
        throw new Error(data.error || "We couldn't create that group. Please try again.");
      }
      toast(`“${data.group.name}” is ready. Share the invite code with your friends.`);
      router.push(`/app/groups/${data.group.id}`);
      router.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : "We couldn't create that group.";
      setCreateError(message);
      setCreating(false);
    }
  }

  async function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (joining) return;
    setJoinError(null);
    if (!code.trim()) {
      setJoinError("Enter the invite code your friend shared with you.");
      return;
    }
    setJoining(true);
    try {
      const response = await fetch("/api/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      let data: { group?: Group; alreadyMember?: boolean; error?: string } = {};
      try {
        data = (await response.json()) as typeof data;
      } catch {
        // handled below
      }
      if (!response.ok || !data.group) {
        throw new Error(data.error || "We couldn't join that group. Please check the code and try again.");
      }
      toast(
        data.alreadyMember
          ? `You're already in “${data.group.name}” — opening it now.`
          : `You joined “${data.group.name}”!`,
      );
      router.push(`/app/groups/${data.group.id}`);
      router.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : "We couldn't join that group.";
      setJoinError(message);
      setJoining(false);
    }
  }

  async function handleCopy(group: Group) {
    const copied = await copyText(formatInviteCode(group.inviteCode));
    toast(
      copied
        ? `Invite code ${formatInviteCode(group.inviteCode)} copied.`
        : "Couldn't copy automatically — select the code and copy it.",
      copied ? "success" : "error",
    );
  }

  return (
    <div className="page-stack compact-page">
      <header className="page-head simple-head">
        <div>
          <p className="eyebrow">Together</p>
          <h1>Groups</h1>
          <p className="page-sub">One shared library for your team, class or crew — everyone adds links, everyone remembers more.</p>
        </div>
      </header>

      <div className="group-forms-grid">
        <section className="panel group-form-card">
          <h2>Create a group</h2>
          <form onSubmit={handleCreate} className="inline-form">
            <label htmlFor="group-name" className="sr-only">
              Group name
            </label>
            <input
              id="group-name"
              data-testid="group-name-input"
              type="text"
              placeholder="e.g. Weekend Builders"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={50}
              disabled={creating}
            />
            <button type="submit" className="btn btn-primary" disabled={creating} data-testid="create-group-button">
              {creating ? <Loader2 size={17} className="spin" aria-hidden="true" /> : <Plus size={17} aria-hidden="true" />}
              {creating ? "Creating…" : "Create group"}
            </button>
          </form>
          {createError && (
            <p className="form-error" role="alert">
              {createError}
            </p>
          )}
        </section>

        <section className="panel group-form-card">
          <h2>Join with an invite code</h2>
          <form onSubmit={handleJoin} className="inline-form">
            <label htmlFor="invite-code" className="sr-only">
              Invite code
            </label>
            <input
              id="invite-code"
              data-testid="invite-code-input"
              type="text"
              placeholder="ABCD-2345"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              maxLength={40}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="code-input"
              disabled={joining}
            />
            <button type="submit" className="btn btn-secondary" disabled={joining} data-testid="join-group-button">
              {joining ? <Loader2 size={17} className="spin" aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
              {joining ? "Joining…" : "Join group"}
            </button>
          </form>
          {joinError && (
            <p className="form-error" role="alert">
              {joinError}
            </p>
          )}
        </section>
      </div>

      <section className="home-section">
        <div className="section-row">
          <h2>Your groups</h2>
        </div>

        {groups.length > 0 ? (
          <div className="groups-grid">
            {groups.map((group) => (
              <article key={group.id} className="group-card" data-testid="group-card">
                <div className="group-card-head">
                  <span className={`avatar avatar-lg avatar-${avatarTone(group.id)}`}>
                    {initials(group.name)}
                  </span>
                  <div className="group-card-title">
                    <h3>{group.name}</h3>
                    <span className={`role-badge role-${group.role}`}>
                      {group.role === "owner" ? "You own this group" : "You're a member"}
                    </span>
                  </div>
                </div>

                <div className="group-card-stats">
                  <div>
                    <strong>{group.memberCount}</strong>
                    <span>{group.memberCount === 1 ? "member" : "members"}</span>
                  </div>
                  <div>
                    <strong>{group.itemCount}</strong>
                    <span>{group.itemCount === 1 ? "saved link" : "saved links"}</span>
                  </div>
                </div>

                <div className="group-invite-row">
                  <div>
                    <span>Invite code</span>
                    <code>{formatInviteCode(group.inviteCode)}</code>
                  </div>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => handleCopy(group)}
                    aria-label={`Copy invite code for ${group.name}`}
                    title="Copy invite code"
                  >
                    <Copy size={17} aria-hidden="true" />
                  </button>
                </div>

                <Link href={`/app/groups/${group.id}`} className="btn btn-secondary btn-full group-open-link">
                  Open group
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-card empty-card-compact">
            <h3>No groups yet</h3>
            <p>Create a group above or join one with an invite code.</p>
          </div>
        )}
      </section>
    </div>
  );
}
