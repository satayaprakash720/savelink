"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Trash2,
  UserMinus,
  UsersRound,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { LibraryView } from "@/components/LibraryView";
import { QuickAdd } from "@/components/QuickAdd";
import { useToast } from "@/components/Toast";
import { copyText } from "@/lib/clipboard";
import { avatarTone, formatInviteCode, initials } from "@/lib/format";
import type { Group, GroupMember, Item, PublicUser } from "@/lib/types";

type GroupDetailProps = {
  group: Group;
  members: GroupMember[];
  currentUser: PublicUser;
  items: Item[];
  allGroups: Group[];
};

export function GroupDetail({
  group: initialGroup,
  members: initialMembers,
  currentUser,
  items,
  allGroups,
}: GroupDetailProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [group, setGroup] = useState<Group>(initialGroup);
  const [members, setMembers] = useState<GroupMember[]>(initialMembers);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(initialGroup.name);
  const [savingName, setSavingName] = useState(false);
  const [copying, setCopying] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [pendingMemberId, setPendingMemberId] = useState<string | null>(null);
  const [leaveArmed, setLeaveArmed] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const [removingGroup, setRemovingGroup] = useState(false);

  const isOwner = group.role === "owner";

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingName) return;
    if (nameDraft.trim().length < 2) {
      toast("Group name must be at least 2 characters.", "error");
      return;
    }
    setSavingName(true);
    try {
      const response = await fetch(`/api/groups/${group.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nameDraft.trim() }),
      });
      const data = (await response.json().catch(() => ({}))) as { group?: Group; error?: string };
      if (!response.ok || !data.group) throw new Error(data.error || "Couldn't rename the group.");
      setGroup((current) => ({ ...current, name: data.group!.name }));
      setNameDraft(data.group.name);
      setEditingName(false);
      toast("Group name updated.");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't rename the group.", "error");
    } finally {
      setSavingName(false);
    }
  }

  async function handleCopy() {
    if (copying) return;
    setCopying(true);
    const formatted = formatInviteCode(group.inviteCode);
    const copied = await copyText(formatted);
    toast(
      copied
        ? `Invite code ${formatted} copied. Share it with your friends.`
        : "Couldn't copy automatically — select the code and copy it.",
      copied ? "success" : "error",
    );
    setCopying(false);
  }

  async function handleNewCode() {
    if (regenerating) return;
    setRegenerating(true);
    try {
      const response = await fetch(`/api/groups/${group.id}/invite`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { group?: Group; error?: string };
      if (!response.ok || !data.group) throw new Error(data.error || "Couldn't create a new invite code.");
      setGroup((current) => ({ ...current, inviteCode: data.group!.inviteCode }));
      toast("New invite code created. The old code no longer works.");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't create a new invite code.", "error");
    } finally {
      setRegenerating(false);
    }
  }

  async function handleRemoveMember(member: GroupMember) {
    if (pendingMemberId) return;
    setPendingMemberId(member.id);
    try {
      const response = await fetch(`/api/groups/${group.id}/members/${member.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Couldn't remove that member.");
      setMembers((current) => current.filter((entry) => entry.id !== member.id));
      setGroup((current) => ({ ...current, memberCount: Math.max(1, current.memberCount - 1) }));
      toast(`${member.name} was removed from the group.`);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't remove that member.", "error");
    } finally {
      setPendingMemberId(null);
    }
  }

  async function handleLeave() {
    if (removingGroup) return;
    setRemovingGroup(true);
    try {
      const response = await fetch(`/api/groups/${group.id}/members/${currentUser.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Couldn't leave the group.");
      toast(`You left “${group.name}”.`);
      router.push("/app/groups");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't leave the group.", "error");
      setRemovingGroup(false);
      setLeaveArmed(false);
    }
  }

  async function handleDeleteGroup() {
    if (removingGroup) return;
    setRemovingGroup(true);
    try {
      const response = await fetch(`/api/groups/${group.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "Couldn't delete the group.");
      toast(`“${group.name}” was deleted.`);
      router.push("/app/groups");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Couldn't delete the group.", "error");
      setRemovingGroup(false);
      setDeleteArmed(false);
    }
  }

  return (
    <div className="page-stack group-page">
      <Link href="/app/groups" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        All groups
      </Link>

      <section className="group-hero">
        <div className="group-hero-main">
          <span className={`avatar avatar-xl avatar-${avatarTone(group.id)}`}>{initials(group.name)}</span>
          <div className="group-hero-text">
            <p className="eyebrow eyebrow-light">Shared library</p>
            {editingName ? (
              <form className="group-rename-form" onSubmit={handleRename}>
                <label htmlFor="group-rename" className="sr-only">
                  Group name
                </label>
                <input
                  id="group-rename"
                  data-testid="group-rename-input"
                  type="text"
                  value={nameDraft}
                  onChange={(event) => setNameDraft(event.target.value)}
                  maxLength={50}
                  disabled={savingName}
                  autoFocus
                />
                <button
                  type="submit"
                  className="icon-button icon-button-lime"
                  disabled={savingName || nameDraft.trim().length < 2}
                  aria-label="Save group name"
                  data-testid="save-group-name"
                >
                  {savingName ? <Loader2 size={17} className="spin" aria-hidden="true" /> : <Check size={17} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="icon-button icon-button-ghost-light"
                  onClick={() => {
                    setEditingName(false);
                    setNameDraft(group.name);
                  }}
                  disabled={savingName}
                  aria-label="Cancel renaming"
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </form>
            ) : (
              <div className="group-hero-title-row">
                <h1>{group.name}</h1>
                {isOwner && (
                  <button
                    type="button"
                    className="icon-button icon-button-ghost-light"
                    onClick={() => {
                      setNameDraft(group.name);
                      setEditingName(true);
                    }}
                    aria-label="Rename group"
                    title="Rename group"
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
            <p className="group-hero-sub">
              {group.memberCount} {group.memberCount === 1 ? "member" : "members"} · {group.itemCount}{" "}
              {group.itemCount === 1 ? "saved link" : "saved links"} ·{" "}
              {isOwner ? "You own this group" : "You're a member"}
            </p>
          </div>
        </div>

        <div className="group-invite-box">
          <div className="group-invite-label">
            <KeyRound size={16} aria-hidden="true" />
            Invite code
          </div>
          <div className="group-invite-code-row">
            <code data-testid="group-invite-code">{formatInviteCode(group.inviteCode)}</code>
            <button
              type="button"
              className="btn btn-lime btn-sm"
              onClick={handleCopy}
              disabled={copying}
              data-testid="copy-invite-button"
            >
              {copying ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
              Copy code
            </button>
          </div>
          <p>
            Friends join from <strong>Groups → Join with an invite code</strong>.
            {isOwner && (
              <button
                type="button"
                className="link-button group-new-code"
                onClick={handleNewCode}
                disabled={regenerating}
              >
                {regenerating ? "Creating…" : "Create a new code"}
              </button>
            )}
          </p>
        </div>
      </section>

      <div className="group-layout">
        <div className="group-main">
          <section className="panel quick-add-panel">
            <div className="panel-head">
              <div>
                <h2>Add a link to this group</h2>
                <p>Everyone in {group.name} will be able to read and search it.</p>
              </div>
            </div>
            <QuickAdd groups={allGroups} fixedGroupId={group.id} compact />
          </section>

          <section className="group-library-section">
            <div className="section-row">
              <div>
                <h2>Shared links</h2>
                <p>Search everything the group has saved so far.</p>
              </div>
            </div>
            <LibraryView
              groups={allGroups}
              initialItems={items}
              lockedGroupId={group.id}
              compact
              showHeader={false}
            />
          </section>
        </div>

        <aside className="group-side">
          <section className="panel members-panel">
            <div className="panel-head">
              <div>
                <h2>
                  Members <span className="count-badge">{members.length}</span>
                </h2>
                <p>{isOwner ? "As the owner, you can remove members." : "The people sharing this library with you."}</p>
              </div>
            </div>
            <ul className="members-list">
              {members.map((member) => (
                <li key={member.id} data-testid="group-member-row">
                  <span className={`avatar avatar-sm avatar-${avatarTone(member.id)}`}>{initials(member.name)}</span>
                  <div className="member-text">
                    <strong>
                      {member.name}
                      {member.id === currentUser.id && <span className="you-badge">You</span>}
                    </strong>
                    <span>{member.email}</span>
                  </div>
                  {member.role === "owner" ? (
                    <span className="role-badge role-owner">
                      <Crown size={12} aria-hidden="true" /> Owner
                    </span>
                  ) : (
                    isOwner && (
                      <button
                        type="button"
                        className="btn btn-ghost-danger btn-xs member-remove"
                        onClick={() => handleRemoveMember(member)}
                        disabled={pendingMemberId === member.id}
                        aria-label={`Remove ${member.name} from the group`}
                        data-testid={`remove-member-${member.id}`}
                      >
                        {pendingMemberId === member.id ? (
                          <Loader2 size={14} className="spin" aria-hidden="true" />
                        ) : (
                          <UserMinus size={14} aria-hidden="true" />
                        )}
                        Remove
                      </button>
                    )
                  )}
                </li>
              ))}
            </ul>

            <div className="danger-zone">
              {isOwner ? (
                deleteArmed ? (
                  <div className="confirm-box" role="alertdialog" aria-label="Confirm deleting group">
                    <p>
                      <strong>Delete “{group.name}”?</strong> All links saved only in this group will
                      be removed for everyone. This can&apos;t be undone.
                    </p>
                    <div className="confirm-actions">
                      <button type="button" className="btn btn-secondary btn-xs" onClick={() => setDeleteArmed(false)} disabled={removingGroup}>
                        Keep group
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-xs"
                        onClick={handleDeleteGroup}
                        disabled={removingGroup}
                        data-testid="confirm-delete-group"
                      >
                        {removingGroup ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                        Delete group
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost-danger btn-sm btn-full"
                    onClick={() => setDeleteArmed(true)}
                    data-testid="delete-group-button"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    Delete group
                  </button>
                )
              ) : leaveArmed ? (
                <div className="confirm-box" role="alertdialog" aria-label="Confirm leaving group">
                  <p>
                    <strong>Leave “{group.name}”?</strong> You&apos;ll lose access to its shared
                    links until someone invites you again.
                  </p>
                  <div className="confirm-actions">
                    <button type="button" className="btn btn-secondary btn-xs" onClick={() => setLeaveArmed(false)} disabled={removingGroup}>
                      Stay
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-xs"
                      onClick={handleLeave}
                      disabled={removingGroup}
                      data-testid="confirm-leave-group"
                    >
                      {removingGroup ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <LogOut size={14} aria-hidden="true" />}
                      Leave group
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost-danger btn-sm btn-full"
                  onClick={() => setLeaveArmed(true)}
                  data-testid="leave-group-button"
                >
                  <LogOut size={15} aria-hidden="true" />
                  Leave group
                </button>
              )}
            </div>
          </section>

          <div className="group-side-note">
            <UsersRound size={17} aria-hidden="true" />
            <p>
              Links added to <strong>{group.name}</strong> are visible only to its members. Your
              “Just me” links stay private.
            </p>
          </div>
        </aside>
      </div>

    </div>
  );
}
