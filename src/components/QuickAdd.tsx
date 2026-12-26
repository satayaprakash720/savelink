"use client";

import { useRouter } from "next/navigation";
import {
  FolderLock,
  Link2,
  Loader2,
  Lock,
  Sparkles,
  StickyNote,
  Tags,
  Type,
  UsersRound,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useToast } from "@/components/Toast";
import { parseTagInput } from "@/lib/share";
import type { Group, Item } from "@/lib/types";

const PROCESS_STEPS = [
  "Opening the link…",
  "Looking for captions and page text…",
  "Finding the key ideas and keywords…",
  "Writing the summary…",
  "Saving it to your library…",
];

type QuickAddProps = {
  groups: Group[];
  initialUrl?: string;
  autoFocus?: boolean;
  fixedGroupId?: string;
  compact?: boolean;
};

export function QuickAdd({
  groups,
  initialUrl = "",
  autoFocus = false,
  fixedGroupId,
  compact = false,
}: QuickAddProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [groupChoice, setGroupChoice] = useState<string>(fixedGroupId ?? "personal");
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!autoFocus) return;
    const input = inputRef.current;
    const container = containerRef.current;
    if (container) {
      container.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const timer = window.setTimeout(() => input?.focus({ preventScroll: true }), 250);
    return () => window.clearTimeout(timer);
  }, [autoFocus]);

  useEffect(() => {
    if (!submitting) {
      setStage(0);
      return;
    }
    const timer = window.setInterval(() => {
      setStage((current) => Math.min(current + 1, PROCESS_STEPS.length - 1));
    }, 1900);
    return () => window.clearInterval(timer);
  }, [submitting]);

  const fixedGroup = fixedGroupId ? groups.find((group) => group.id === fixedGroupId) : undefined;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!url.trim()) {
      setError("Paste a link first — YouTube, TikTok, Instagram, or any website.");
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const response = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.trim(),
          groupId: groupChoice === "personal" ? null : groupChoice,
          note: note.trim() || null,
          title: title.trim() || null,
          tags: parseTagInput(tagsInput),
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

      toast(
        data.alreadyExists
          ? "This link is already saved there — opening it for you."
          : "Saved! Your summary is ready below.",
        "success",
      );
      router.push(`/app/item/${data.item.id}`);
      router.refresh();
    } catch (submitError) {
      const message =
        submitError instanceof Error
          ? submitError.message
          : "We couldn't save that link. Please try again.";
      setError(message);
      setSubmitting(false);
    }
  }

  return (
    <section
      ref={containerRef}
      id="add-link"
      className={`quick-add${compact ? " quick-add-compact" : ""}`}
      aria-label="Save a new link"
    >
      {!compact && (
        <div className="quick-add-head">
          <div>
            <p className="eyebrow">Save something new</p>
            <h2>Paste a link. Keep the idea.</h2>
          </div>
          <span className="quick-add-hint">
            <Sparkles size={15} aria-hidden="true" />
            Summary, key points &amp; keywords in seconds
          </span>
        </div>
      )}

      <form className="quick-add-form" onSubmit={handleSubmit}>
        <div className="url-field">
          <Link2 size={20} aria-hidden="true" />
          <input
            ref={inputRef}
            data-testid="link-url-input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            aria-label="Link to save"
            placeholder="Paste a YouTube, TikTok, Reel or any link…"
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            disabled={submitting}
          />
          {url && !submitting && (
            <button
              type="button"
              className="url-clear"
              onClick={() => {
                setUrl("");
                setError(null);
                inputRef.current?.focus();
              }}
              aria-label="Clear link"
            >
              <X size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="btn btn-primary quick-add-submit"
          disabled={submitting}
          data-testid="save-link-button"
        >
          {submitting ? (
            <Loader2 size={18} className="spin" aria-hidden="true" />
          ) : (
            <Sparkles size={18} aria-hidden="true" />
          )}
          {submitting ? "Working…" : "Save & summarize"}
        </button>
      </form>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <div className="quick-add-extra">
        {fixedGroupId ? (
          <div className="fixed-destination">
            <UsersRound size={16} aria-hidden="true" />
            <span>
              Saving to <strong>{fixedGroup?.name ?? "this group"}</strong>
            </span>
          </div>
        ) : (
          <div className="destinations" role="group" aria-label="Choose where to save">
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
          </div>
        )}

        <div className="quick-add-toggles">
          <button
            type="button"
            className="note-toggle"
            onClick={() => setShowDetails((value) => !value)}
            aria-expanded={showDetails}
            disabled={submitting}
            data-testid="title-tags-toggle"
          >
            <Tags size={15} aria-hidden="true" />
            {showDetails ? "Hide title & tags" : title.trim() || tagsInput.trim() ? "Edit title & tags" : "Add title & tags"}
          </button>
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
      </div>

      {showDetails && (
        <div className="quick-add-details">
          <div className="quick-add-detail-field">
            <Type size={15} aria-hidden="true" />
            <input
              data-testid="link-title-input"
              type="text"
              aria-label="Custom title (optional)"
              placeholder="Title (optional) — your own name for this link"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={200}
              disabled={submitting}
            />
          </div>
          <div className="quick-add-detail-field">
            <Tags size={15} aria-hidden="true" />
            <input
              data-testid="link-tags-input"
              type="text"
              aria-label="Tags (optional)"
              placeholder="Tags (optional) — e.g. study, recipe, work"
              value={tagsInput}
              onChange={(event) => setTagsInput(event.target.value)}
              disabled={submitting}
            />
          </div>
        </div>
      )}

      {showNote && (
        <textarea
          className="note-input"
          data-testid="link-note-input"
          aria-label="Why are you saving this link?"
          placeholder="Why does this matter to you? Add a reminder for future you… (optional)"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={2000}
          rows={2}
          disabled={submitting}
        />
      )}

      {submitting && (
        <div className="processing-strip" role="status" data-testid="processing-indicator">
          <span className="processing-dot" aria-hidden="true" />
          <span className="processing-text">{PROCESS_STEPS[stage]}</span>
          <span className="processing-bar" aria-hidden="true">
            <span style={{ width: `${((stage + 1) / PROCESS_STEPS.length) * 100}%` }} />
          </span>
        </div>
      )}
    </section>
  );
}
