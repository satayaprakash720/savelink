"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  Check,
  FolderLock,
  Link2,
  Loader2,
  Lock,
  Sparkles,
  StickyNote,
  Tags,
  Type,
  UsersRound,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useToast } from "@/components/Toast";
import { parseTagInput } from "@/lib/share";
import type { Group, Item } from "@/lib/types";

type QuickSaveProps = {
  groups: Group[];
  initialUrl?: string;
  initialTitle?: string;
  autoSave?: boolean;
};

/**
 * One-click quick-save form used by the /save page (bookmarklet + PWA share
 * target). Saved links and videos are kept permanently on the user's account.
 */
export function QuickSave({
  groups,
  initialUrl = "",
  initialTitle = "",
  autoSave = false,
}: QuickSaveProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState(initialTitle);
  const [tagsInput, setTagsInput] = useState("");
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [groupChoice, setGroupChoice] = useState("personal");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ item: Item; alreadyExists: boolean } | null>(null);
  const attemptedRef = useRef(false);

  async function submitLink() {
    if (submitting) return;
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setError("Paste a link to save.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: trimmedUrl,
          title: title.trim() || null,
          tags: parseTagInput(tagsInput),
          note: note.trim() || null,
          groupId: groupChoice === "personal" ? null : groupChoice,
        }),
      });
      let data: { item?: Item; alreadyExists?: boolean; error?: string } = {};
      try {
        data = (await response.json()) as typeof data;
      } catch {
        // handled below
      }
      if (!response.ok || !data.item) {
        throw new Error(data.error || "We couldn't save that link. Please check it and try again.");
      }
      setSaved({ item: data.item, alreadyExists: Boolean(data.alreadyExists) });
      toast(
        data.alreadyExists
          ? "This link was already in your library."
          : "Saved permanently to your account.",
        "success",
      );
      router.refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "We couldn't save that link. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitLink();
  }

  // One-click mode: bookmarklet and share-target arrivals save immediately.
  useEffect(() => {
    if (!autoSave || !initialUrl.trim() || attemptedRef.current) return;
    attemptedRef.current = true;
    void submitLink();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSave, initialUrl]);

  function resetForAnother() {
    setSaved(null);
    setUrl("");
    setTitle("");
    setTagsInput("");
    setNote("");
    setShowNote(false);
    setError(null);
    attemptedRef.current = true;
    window.history.replaceState(null, "", "/save");
  }

  if (saved) {
    return (
      <section className="panel quick-save quick-save-success" data-testid="quick-save-success">
        <span className="quick-save-success-icon" aria-hidden="true">
          <Check size={26} />
        </span>
        <div>
          <p className="eyebrow">{saved.alreadyExists ? "Already in your library" : "Saved"}</p>
          <h2>{saved.alreadyExists ? "You already saved this link." : "Saved permanently."}</h2>
          <p className="quick-save-saved-title" data-testid="quick-save-saved-title">
            {saved.item.title}
          </p>
          <p className="quick-save-saved-meta">
            <span className="file-expiry expiry-permanent" data-testid="quick-save-permanent">
              <Check size={13} aria-hidden="true" />
              Permanent · kept with your account on every device
            </span>
          </p>
          <div className="quick-save-success-actions">
            <Link
              href={`/app/item/${saved.item.id}`}
              className="btn btn-primary btn-sm"
              data-testid="quick-save-open-item"
            >
              Open saved link
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link href="/app/library" className="btn btn-secondary btn-sm">
              Go to library
            </Link>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={resetForAnother}
              data-testid="quick-save-another"
            >
              Save another link
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="panel quick-save" aria-labelledby="quick-save-heading">
      <div className="quick-save-head">
        <div>
          <p className="eyebrow">Quick save</p>
          <h2 id="quick-save-heading">Keep this video or website link forever.</h2>
        </div>
        <span className="files-hint">
          <Sparkles size={15} aria-hidden="true" />
          Optional title &amp; tags · kept permanently
        </span>
      </div>

      <form className="quick-save-form" onSubmit={handleSubmit}>
        <div className="quick-save-field">
          <label htmlFor="quick-save-url">
            <Link2 size={15} aria-hidden="true" />
            Video or website URL
          </label>
          <input
            id="quick-save-url"
            data-testid="quick-save-url"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://..."
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="quick-save-grid">
          <div className="quick-save-field">
            <label htmlFor="quick-save-title">
              <Type size={15} aria-hidden="true" />
              Title (optional)
            </label>
            <input
              id="quick-save-title"
              data-testid="quick-save-title"
              type="text"
              placeholder="A name you'll remember it by"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              disabled={submitting}
            />
          </div>
          <div className="quick-save-field">
            <label htmlFor="quick-save-tags">
              <Tags size={15} aria-hidden="true" />
              Tags (optional)
            </label>
            <input
              id="quick-save-tags"
              data-testid="quick-save-tags"
              type="text"
              placeholder="study, recipe, business"
              value={tagsInput}
              onChange={(event) => setTagsInput(event.target.value)}
              disabled={submitting}
            />
          </div>
        </div>

        <div className="quick-save-destinations" role="group" aria-label="Choose where to save">
          <span className="dest-label">
            <FolderLock size={15} aria-hidden="true" />
            Save to
          </span>
          <button
            type="button"
            className={`dest-pill${groupChoice === "personal" ? " is-selected" : ""}`}
            onClick={() => setGroupChoice("personal")}
            aria-pressed={groupChoice === "personal"}
            disabled={submitting}
          >
            <Lock size={13} aria-hidden="true" />
            Just me
          </button>
          {groups.map((group) => (
            <button
              key={group.id}
              type="button"
              className={`dest-pill${groupChoice === group.id ? " is-selected" : ""}`}
              onClick={() => setGroupChoice(group.id)}
              aria-pressed={groupChoice === group.id}
              disabled={submitting}
            >
              <UsersRound size={13} aria-hidden="true" />
              {group.name}
            </button>
          ))}
          <button
            type="button"
            className="note-toggle"
            onClick={() => setShowNote((value) => !value)}
            aria-expanded={showNote}
            disabled={submitting}
          >
            <StickyNote size={15} aria-hidden="true" />
            {showNote ? "Hide note" : note.trim() ? "Edit note" : "Add a note"}
          </button>
        </div>

        {showNote && (
          <textarea
            className="note-input"
            data-testid="quick-save-note"
            aria-label="Note about this link"
            placeholder="Why does this matter to you? (optional)"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={2000}
            rows={2}
            disabled={submitting}
          />
        )}

        {error && (
          <p className="form-error" role="alert" data-testid="quick-save-error">
            <AlertCircle size={15} aria-hidden="true" />
            {error}
          </p>
        )}

        <div className="quick-save-submit-row">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
            data-testid="quick-save-submit"
          >
            {submitting ? (
              <Loader2 size={18} className="spin" aria-hidden="true" />
            ) : (
              <Sparkles size={18} aria-hidden="true" />
            )}
            {submitting ? "Saving…" : "Save permanently"}
          </button>
          <Link href="/app" className="btn btn-ghost btn-sm">
            Back to home
          </Link>
        </div>
      </form>
    </section>
  );
}
