"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  AtSign,
  Check,
  Clock,
  Loader2,
  Pencil,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useToast } from "@/components/Toast";
import { avatarTone, formatDate, initials } from "@/lib/format";
import type { FriendRequest, FriendsOverview } from "@/lib/types";
import {
  isValidUsername,
  normalizeUsernameInput,
  USERNAME_RULES,
} from "@/lib/username";

type MutationResponse = { overview?: FriendsOverview; error?: string };

export function FriendsManager({
  initialOverview,
  currentUsername,
}: {
  initialOverview: FriendsOverview;
  currentUsername: string;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [overview, setOverview] = useState<FriendsOverview>(initialOverview);
  const [username, setUsername] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [displayUsername, setDisplayUsername] = useState(currentUsername);
  const [editingUsername, setEditingUsername] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState(currentUsername);
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);

  async function handleUpdateUsername(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingUsername) return;
    setUsernameError(null);
    const normalized = normalizeUsernameInput(usernameDraft);
    if (!isValidUsername(normalized)) {
      setUsernameError(`Choose a username with ${USERNAME_RULES}, like @harry.`);
      return;
    }
    if (normalized === displayUsername) {
      setEditingUsername(false);
      return;
    }
    setSavingUsername(true);
    try {
      const response = await fetch("/api/account/username", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: normalized }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        user?: { username?: string };
        error?: string;
      };
      if (!response.ok || !data.user?.username) {
        throw new Error(data.error || "We couldn't update your username. Please try again.");
      }
      setDisplayUsername(data.user.username);
      setUsernameDraft(data.user.username);
      setEditingUsername(false);
      toast(`Your username is now @${data.user.username}.`);
      router.refresh();
    } catch (error) {
      setUsernameError(
        error instanceof Error ? error.message : "We couldn't update your username. Please try again.",
      );
    } finally {
      setSavingUsername(false);
    }
  }

  async function handleSendRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSendError(null);
    const trimmed = username.trim().replace(/^@+/, "");
    if (!trimmed) {
      setSendError("Enter the username of the person you want to add.");
      return;
    }
    setSending(true);
    try {
      const response = await fetch("/api/friends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmed }),
      });
      const data = (await response.json().catch(() => ({}))) as MutationResponse & {
        request?: FriendRequest;
      };
      if (!response.ok || !data.overview) {
        throw new Error(data.error || "We couldn't send that friend request. Please try again.");
      }
      setOverview(data.overview);
      setUsername("");
      toast(`Friend request sent to @${data.request?.user.username ?? trimmed}.`);
      router.refresh();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "We couldn't send that friend request.";
      setSendError(message);
    } finally {
      setSending(false);
    }
  }

  async function handleRequestAction(
    request: FriendRequest,
    action: "accept" | "decline" | "cancel",
  ) {
    const key = `${action}:${request.user.id}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const response =
        action === "cancel"
          ? await fetch(`/api/friends/requests/${request.user.id}`, { method: "DELETE" })
          : await fetch(`/api/friends/requests/${request.user.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action }),
            });
      const data = (await response.json().catch(() => ({}))) as MutationResponse;
      if (!response.ok || !data.overview) {
        throw new Error(data.error || "We couldn't update that friend request.");
      }
      setOverview(data.overview);
      if (action === "accept") {
        toast(`You and ${request.user.name} are now friends.`);
      } else if (action === "decline") {
        toast(`Declined ${request.user.name}'s friend request.`);
      } else {
        toast(`Friend request to ${request.user.name} cancelled.`);
      }
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "We couldn't update that friend request.", "error");
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(friendId: string, friendName: string) {
    const key = `remove:${friendId}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const response = await fetch(`/api/friends/${friendId}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as MutationResponse;
      if (!response.ok || !data.overview) {
        throw new Error(data.error || "We couldn't remove that friend.");
      }
      setOverview(data.overview);
      toast(`${friendName} was removed from your friends.`);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "We couldn't remove that friend.", "error");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="page-stack compact-page">
      <header className="page-head simple-head">
        <div>
          <p className="eyebrow">Your circle</p>
          <h1>Friends</h1>
          <p className="page-sub">Follow people you learn from and browse each other&apos;s saved links, notes and files.</p>
        </div>
      </header>

      <section className="panel group-form-card friend-add-card">
        <h2>Add a friend</h2>
        <form onSubmit={handleSendRequest} className="inline-form">
          <label htmlFor="friend-username" className="sr-only">
            Friend&apos;s username
          </label>
          <input
            id="friend-username"
            data-testid="friend-username-input"
            type="text"
            placeholder="Username, e.g. @maya"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            maxLength={64}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={sending}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={sending}
            data-testid="add-friend-button"
          >
            {sending ? (
              <Loader2 size={17} className="spin" aria-hidden="true" />
            ) : (
              <UserPlus size={17} aria-hidden="true" />
            )}
            {sending ? "Sending…" : "Send request"}
          </button>
        </form>
        {sendError && (
          <p className="form-error" role="alert">
            {sendError}
          </p>
        )}
        <div className="friend-profile">
          <p className="friend-own-username" data-testid="own-username">
            Your username is <strong>@{displayUsername}</strong> — share it so friends can add you.
          </p>
          {!editingUsername && (
            <button
              type="button"
              className="btn btn-secondary btn-xs friend-username-edit"
              onClick={() => {
                setUsernameDraft(displayUsername);
                setUsernameError(null);
                setEditingUsername(true);
              }}
              data-testid="edit-username-button"
            >
              <Pencil size={13} aria-hidden="true" />
              Change
            </button>
          )}
        </div>
        {editingUsername && (
          <form className="friend-username-form" onSubmit={handleUpdateUsername}>
            <label htmlFor="own-username-input" className="sr-only">
              New username
            </label>
            <div className="field-control friend-username-control">
              <AtSign size={16} aria-hidden="true" />
              <input
                id="own-username-input"
                data-testid="own-username-input"
                type="text"
                placeholder="harry"
                value={usernameDraft}
                onChange={(event) => setUsernameDraft(event.target.value)}
                maxLength={31}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={savingUsername}
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary btn-xs"
              disabled={savingUsername}
              data-testid="save-username-button"
            >
              {savingUsername ? (
                <Loader2 size={14} className="spin" aria-hidden="true" />
              ) : (
                <Check size={14} aria-hidden="true" />
              )}
              {savingUsername ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={() => {
                setEditingUsername(false);
                setUsernameError(null);
                setUsernameDraft(displayUsername);
              }}
              disabled={savingUsername}
            >
              Cancel
            </button>
            <p className="friend-username-hint">
              Type it like <strong>@harry</strong> or just <strong>harry</strong>.
            </p>
            {usernameError && (
              <p className="form-error friend-username-error" role="alert">
                {usernameError}
              </p>
            )}
          </form>
        )}
        <p className="friend-privacy-note">
          Friends can browse each other&apos;s links, notes, and files — read-only.
        </p>
      </section>

      {overview.incoming.length > 0 && (
        <section className="home-section" data-testid="incoming-requests">
          <div className="section-row">
            <div>
              <h2>Friend requests</h2>
              <p>People who want to share libraries with you.</p>
            </div>
          </div>
          <ul className="friend-request-list">
            {overview.incoming.map((request) => (
              <li key={request.user.id} data-testid="incoming-request-row">
                <span className={`avatar avatar-md avatar-${avatarTone(request.user.id)}`}>
                  {initials(request.user.name)}
                </span>
                <div className="friend-request-text">
                  <strong>{request.user.name}</strong>
                  <span>
                    @{request.user.username} · {formatDate(request.createdAt)}
                  </span>
                </div>
                <div className="friend-request-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() => handleRequestAction(request, "accept")}
                    disabled={busyKey !== null}
                    aria-label={`Accept friend request from ${request.user.name}`}
                    data-testid={`accept-request-${request.user.id}`}
                  >
                    {busyKey === `accept:${request.user.id}` ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <Check size={14} aria-hidden="true" />
                    )}
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => handleRequestAction(request, "decline")}
                    disabled={busyKey !== null}
                    aria-label={`Decline friend request from ${request.user.name}`}
                    data-testid={`decline-request-${request.user.id}`}
                  >
                    {busyKey === `decline:${request.user.id}` ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <X size={14} aria-hidden="true" />
                    )}
                    Decline
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {overview.outgoing.length > 0 && (
        <section className="home-section" data-testid="outgoing-requests">
          <div className="section-row">
            <div>
              <h2>Waiting for a reply</h2>
              <p>Requests you&apos;ve sent. You&apos;ll see their library as soon as they accept.</p>
            </div>
          </div>
          <ul className="friend-request-list">
            {overview.outgoing.map((request) => (
              <li key={request.user.id} data-testid="outgoing-request-row">
                <span className={`avatar avatar-md avatar-${avatarTone(request.user.id)}`}>
                  {initials(request.user.name)}
                </span>
                <div className="friend-request-text">
                  <strong>{request.user.name}</strong>
                  <span>
                    @{request.user.username} · sent {formatDate(request.createdAt)}
                  </span>
                </div>
                <div className="friend-request-actions">
                  <span className="friend-status-pill">
                    <Clock size={13} aria-hidden="true" /> Pending
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-xs"
                    onClick={() => handleRequestAction(request, "cancel")}
                    disabled={busyKey !== null}
                    aria-label={`Cancel friend request to ${request.user.name}`}
                    data-testid={`cancel-request-${request.user.id}`}
                  >
                    {busyKey === `cancel:${request.user.id}` ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <X size={14} aria-hidden="true" />
                    )}
                    Cancel
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="home-section">
        <div className="section-row">
          <h2>Your friends</h2>
        </div>

        {overview.friends.length > 0 ? (
          <div className="friends-grid">
            {overview.friends.map((friend) => (
              <article
                key={friend.id}
                className="friend-card"
                data-testid="friend-card"
                data-friend-id={friend.id}
              >
                <div className="friend-card-head">
                  <span className={`avatar avatar-lg avatar-${avatarTone(friend.id)}`}>
                    {initials(friend.name)}
                  </span>
                  <div className="friend-card-title">
                    <h3>{friend.name}</h3>
                    <span>@{friend.username}</span>
                  </div>
                  <UserCheck size={19} aria-hidden="true" className="friend-card-check" />
                </div>

                <div className="group-card-stats">
                  <div>
                    <strong>{friend.itemCount}</strong>
                    <span>{friend.itemCount === 1 ? "saved link" : "saved links"}</span>
                  </div>
                  <div>
                    <strong>{friend.fileCount}</strong>
                    <span>{friend.fileCount === 1 ? "file" : "files"}</span>
                  </div>
                </div>

                <p className="friend-since">Friends since {formatDate(friend.friendsSince)}</p>

                <div className="friend-card-actions">
                  <Link
                    href={`/app/friends/${friend.id}`}
                    className="btn btn-primary btn-sm friend-open-link"
                    data-testid="open-friend-library"
                  >
                    View library
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                  <button
                    type="button"
                    className="btn btn-ghost-danger btn-sm"
                    onClick={() => handleRemove(friend.id, friend.name)}
                    disabled={busyKey !== null}
                    aria-label={`Remove ${friend.name} from friends`}
                    data-testid={`remove-friend-${friend.id}`}
                  >
                    {busyKey === `remove:${friend.id}` ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <UserMinus size={14} aria-hidden="true" />
                    )}
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-card empty-card-compact" data-testid="friends-empty">
            <h3>No friends yet</h3>
            <p>Send a request above to start sharing.</p>
          </div>
        )}
      </section>
    </div>
  );
}
