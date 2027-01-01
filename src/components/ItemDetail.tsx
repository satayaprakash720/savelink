"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Info,
  Languages,
  Lightbulb,
  ListChecks,
  Loader2,
  Mic,
  Pencil,
  Play,
  RefreshCw,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { PermanentBadge } from "@/components/PermanentBadge";
import { useToast } from "@/components/Toast";
import { PlatformGlyph } from "@/components/ItemCard";
import { copyText } from "@/lib/clipboard";
import { getVideoEmbed, isDirectVideoUrl } from "@/lib/embed";
import {
  formatDate,
  formatPlatform,
  kindLabel,
  platformTone,
  statusLabel,
  statusTone,
  transcriptSourceLabel,
  truncate,
} from "@/lib/format";
import type { Item, ItemStatus, RecapLength, RecapResult } from "@/lib/types";

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  my: "မြန်မာ",
  es: "Español",
  hi: "हिन्दी",
  ja: "日本語",
  zh: "中文",
  ko: "한국어",
  th: "ไทย",
  ar: "العربية",
  fr: "Français",
  de: "Deutsch",
  pt: "Português",
  id: "Bahasa Indonesia",
  vi: "Tiếng Việt",
  ms: "Bahasa Melayu",
  ru: "Русский",
};

function languageName(code: string | null): string {
  if (!code) return "";
  const key = code.slice(0, 2).toLowerCase();
  return LANGUAGE_NAMES[key] ?? code.toUpperCase();
}

function StatusIcon({ status, size = 16 }: { status: ItemStatus; size?: number }) {
  const props = { size, "aria-hidden": true as const };
  switch (status) {
    case "ready":
      return <CheckCircle2 {...props} />;
    case "needs_transcript":
      return <Mic {...props} />;
    case "failed":
      return <AlertCircle {...props} />;
    default:
      return <Info {...props} />;
  }
}

function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

function fileSizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type ItemDetailProps = {
  initialItem: Item;
  currentUserId: string;
  transcriptionEnabled: boolean;
  backHref?: string;
  backLabel?: string;
};

export function ItemDetail({
  initialItem,
  currentUserId,
  transcriptionEnabled,
  backHref = "/app/library",
  backLabel = "Back to library",
}: ItemDetailProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [item, setItem] = useState<Item>(initialItem);

  const [editing, setEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(initialItem.title);
  const [keywordsDraft, setKeywordsDraft] = useState(initialItem.keywords.join(", "));
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [noteDraft, setNoteDraft] = useState(initialItem.note ?? "");
  const [savingNote, setSavingNote] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);

  const [deleteArmed, setDeleteArmed] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [helpOpen, setHelpOpen] = useState(
    !initialItem.summary && initialItem.status !== "partial",
  );
  const [transcriptText, setTranscriptText] = useState("");
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [savingTranscript, setSavingTranscript] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [imageFailed, setImageFailed] = useState(false);
  const [recap, setRecap] = useState<RecapResult | null>(null);
  const [recapLoading, setRecapLoading] = useState<RecapLength | null>(null);
  const [recapError, setRecapError] = useState<string | null>(null);
  const [summaryLang, setSummaryLang] = useState<"en" | "my">("en");
  const [recapLang, setRecapLang] = useState<"en" | "my">("en");
  const [transcriptLang, setTranscriptLang] = useState<"original" | "en" | "my">(
    initialItem.transcriptEn ? "en" : "original",
  );

  const noteDirty = noteDraft.trim() !== (item.note ?? "");
  const embed = getVideoEmbed(item.url, item.platform, item.kind);
  const directVideo = isDirectVideoUrl(item.url);
  const showCoverImage = Boolean(item.thumbnailUrl) && !imageFailed;
  const isPartial = item.status === "partial";
  const showHelpPanel = item.status !== "ready";
  const transcriptTitle = item.kind === "video" ? "Full transcript" : "Full page text";

  function startEditing() {
    setTitleDraft(item.title);
    setKeywordsDraft(item.keywords.join(", "));
    setEditError(null);
    setEditing(true);
  }

  async function handleSaveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingEdit) return;
    setEditError(null);

    const title = titleDraft.trim();
    const keywords = keywordsDraft
      .split(",")
      .map((keyword) => keyword.trim())
      .filter(Boolean);
    if (!title) {
      setEditError("Title cannot be empty.");
      return;
    }
    if (keywords.length > 12) {
      setEditError("You can keep up to 12 keywords. Remove a few and try again.");
      return;
    }

    setSavingEdit(true);
    try {
      const response = await fetch(`/api/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, keywords }),
      });
      const data = (await response.json().catch(() => ({}))) as { item?: Item; error?: string };
      if (!response.ok || !data.item) throw new Error(data.error || "We couldn't save your changes.");
      setItem(data.item);
      setTitleDraft(data.item.title);
      setKeywordsDraft(data.item.keywords.join(", "));
      setEditing(false);
      toast("Details updated.");
      router.refresh();
    } catch (error) {
      setEditError(error instanceof Error ? error.message : "We couldn't save your changes.");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleSaveNote() {
    if (savingNote || !noteDirty) return;
    setSavingNote(true);
    try {
      const response = await fetch(`/api/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: noteDraft.trim() || null }),
      });
      const data = (await response.json().catch(() => ({}))) as { item?: Item; error?: string };
      if (!response.ok || !data.item) throw new Error(data.error || "We couldn't save your note.");
      setItem(data.item);
      setNoteDraft(data.item.note ?? "");
      setNoteSaved(true);
      toast("Note saved.");
      window.setTimeout(() => setNoteSaved(false), 2500);
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "We couldn't save your note.", "error");
    } finally {
      setSavingNote(false);
    }
  }

  async function handleRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const response = await fetch(`/api/items/${item.id}/reprocess`, { method: "POST" });
      const data = (await response.json().catch(() => ({}))) as { item?: Item; error?: string };
      if (!response.ok || !data.item) throw new Error(data.error || "We couldn't refresh this link.");
      setItem(data.item);
      setRecap(null);
      setRecapError(null);
      setSummaryLang(data.item.summaryMy && !data.item.summaryEn ? "my" : "en");
      setRecapLang("en");
      setTranscriptLang(data.item.transcriptEn ? "en" : "original");
      if (!data.item.summary && data.item.status !== "partial") {
        setHelpOpen(true);
      }
      toast(
        data.item.status === "ready"
          ? "Analysis refreshed — your summary is up to date."
          : data.item.status === "partial"
            ? "Analysis refreshed with the limited text available."
            : "We still need a transcript to finish this summary.",
        data.item.status === "ready" ? "success" : "info",
      );
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "We couldn't refresh this link.", "error");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/items/${item.id}`, { method: "DELETE" });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(data.error || "We couldn't delete this link.");
      toast(item.groupId ? "Link deleted for everyone in this group." : "Link deleted.");
      setDeleteArmed(false);
      router.push("/app/library");
      router.refresh();
    } catch (error) {
      toast(error instanceof Error ? error.message : "We couldn't delete this link.", "error");
      setDeleting(false);
    }
  }

  async function handleTranscriptSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingTranscript) return;
    setTranscriptError(null);
    const text = transcriptText.trim();
    if (text.length < 20) {
      setTranscriptError("Paste at least a couple of sentences so there is enough to summarize.");
      return;
    }
    setSavingTranscript(true);
    try {
      const response = await fetch(`/api/items/${item.id}/transcript`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: text }),
      });
      const data = (await response.json().catch(() => ({}))) as { item?: Item; error?: string };
      if (!response.ok || !data.item) throw new Error(data.error || "We couldn't save that transcript.");
      setItem(data.item);
      setTranscriptText("");
      setHelpOpen(false);
      setRecap(null);
      setRecapError(null);
      setRecapLang("en");
      setSummaryLang(data.item.summaryMy && !data.item.summaryEn ? "my" : "en");
      setTranscriptLang(data.item.transcriptEn ? "en" : "original");
      toast(
        data.item.status === "ready"
          ? "Transcript added — your complete summary is ready."
          : "Transcript added — summary updated.",
      );
      router.refresh();
    } catch (error) {
      setTranscriptError(error instanceof Error ? error.message : "We couldn't save that transcript.");
    } finally {
      setSavingTranscript(false);
    }
  }

  async function handleTranscribe() {
    if (uploading || savingTranscript) return;
    setTranscriptError(null);
    if (!transcriptionEnabled) {
      setTranscriptError("Audio transcription needs an AI key on the server. Paste a transcript instead.");
      return;
    }
    if (!selectedFile) {
      setTranscriptError("Choose an audio or video file first.");
      return;
    }
    if (selectedFile.size > 25 * 1024 * 1024) {
      setTranscriptError("That file is larger than 25 MB. Choose a shorter clip or paste the transcript.");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", selectedFile);
      const response = await fetch(`/api/items/${item.id}/transcript`, {
        method: "POST",
        body: form,
      });
      const data = (await response.json().catch(() => ({}))) as { item?: Item; error?: string };
      if (!response.ok || !data.item) throw new Error(data.error || "We couldn't transcribe that file.");
      setItem(data.item);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setHelpOpen(false);
      setRecap(null);
      setRecapError(null);
      setRecapLang("en");
      setSummaryLang(data.item.summaryMy && !data.item.summaryEn ? "my" : "en");
      setTranscriptLang(data.item.transcriptEn ? "en" : "original");
      toast("Audio transcribed - your summary is ready.");
      router.refresh();
    } catch (error) {
      setTranscriptError(error instanceof Error ? error.message : "We couldn't transcribe that file.");
    } finally {
      setUploading(false);
    }
  }

  async function handleCopyTranscript(text: string) {
    if (!text) return;
    const copied = await copyText(text);
    toast(
      copied ? "Transcript copied." : "Couldn't copy automatically - select the text and copy it.",
      copied ? "success" : "error",
    );
  }

  async function handleRecap(length: RecapLength) {
    if (recapLoading) return;
    setRecapLoading(length);
    setRecapError(null);
    try {
      const response = await fetch(`/api/items/${item.id}/brief`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ length }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        recap?: RecapResult;
        error?: string;
      };
      if (!response.ok || !data.recap) {
        throw new Error(data.error || "We couldn't recap this video.");
      }
      setRecap(data.recap);
      setRecapLang("en");
    } catch (error) {
      setRecapError(error instanceof Error ? error.message : "We couldn't recap this video.");
    } finally {
      setRecapLoading(null);
    }
  }

  const addedByLabel = item.userId === currentUserId ? "you" : item.addedByName;
  const isOwnItem = item.userId === currentUserId;
  const libraryLabel = item.groupName
    ? `Group · ${item.groupName}`
    : isOwnItem
      ? "Just me"
      : "Shared by friend";
  const language = languageName(item.language);
  const summaryTabs: Array<{ id: "en" | "my"; label: string }> = [];
  if (item.summaryEn) summaryTabs.push({ id: "en", label: "English" });
  if (item.summaryMy) summaryTabs.push({ id: "my", label: "မြန်မာ" });
  const hasTranslatedSummary = summaryTabs.length > 0;
  const activeSummaryLang: "en" | "my" =
    summaryLang === "my" && item.summaryMy ? "my" : item.summaryEn ? "en" : item.summaryMy ? "my" : "en";
  const activeSummary = hasTranslatedSummary
    ? activeSummaryLang === "my"
      ? item.summaryMy ?? item.summaryEn ?? item.summary
      : item.summaryEn ?? item.summaryMy ?? item.summary
    : item.summary;
  const activeKeyPoints =
    hasTranslatedSummary && activeSummaryLang === "my" && (item.keyPointsMy?.length ?? 0) > 0
      ? item.keyPointsMy ?? []
      : item.keyPoints;
  const activeActionSteps =
    hasTranslatedSummary && activeSummaryLang === "my" && (item.actionStepsMy?.length ?? 0) > 0
      ? item.actionStepsMy ?? []
      : item.actionSteps;

  const transcriptTabs: Array<{ id: "original" | "en" | "my"; label: string; text: string }> = [];
  if (item.transcript) {
    transcriptTabs.push({ id: "original", label: language || "Original", text: item.transcript });
  }
  if (item.transcriptEn) transcriptTabs.push({ id: "en", label: "English", text: item.transcriptEn });
  if (item.transcriptMy) transcriptTabs.push({ id: "my", label: "မြန်မာ", text: item.transcriptMy });
  const activeTranscriptTab =
    transcriptTabs.find((tab) => tab.id === transcriptLang) ??
    transcriptTabs.find((tab) => tab.id === "en") ??
    transcriptTabs[0];
  const activeTranscript = activeTranscriptTab?.text ?? "";
  const recapHasMyanmar = Boolean(recap?.tldrMy);
  const activeRecapMy = recapHasMyanmar && recapLang === "my";
  const activeRecapTldr = activeRecapMy ? recap?.tldrMy ?? recap?.tldr ?? "" : recap?.tldr ?? "";
  const activeRecapPoints =
    activeRecapMy && (recap?.pointsMy?.length ?? 0) > 0 ? recap?.pointsMy ?? [] : recap?.points ?? [];

  return (
    <div className="page-stack detail-page">
      <div className="detail-topbar">
        <Link href={backHref} className="back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          {backLabel}
        </Link>
      </div>

      <section className="detail-top" aria-labelledby="item-title">
        <div className="detail-media">
          {embed ? (
            <>
              <div
                className={`video-frame${
                  embed.aspect === "portrait"
                    ? " is-portrait"
                    : embed.aspect === "post"
                      ? " is-post"
                      : ""
                }`}
                data-testid="inline-player"
                data-provider={embed.provider}
              >
                <iframe
                  src={embed.url}
                  title={`${item.title} — play inside SaveLink`}
                  loading="lazy"
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen
                />
              </div>
              <p className="media-fallback">
                Not playing here?{" "}
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  Open on {formatPlatform(item.platform)}
                </a>
              </p>
            </>
          ) : directVideo ? (
            <>
              <video
                controls
                preload="metadata"
                poster={item.thumbnailUrl ?? undefined}
                src={item.url}
                data-testid="inline-video"
              >
                Your browser cannot play this video.{" "}
                <a href={item.url}>Open the original video</a>.
              </video>
              <p className="media-fallback">
                Can&apos;t play it here?{" "}
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  Open original video
                </a>
              </p>
            </>
          ) : (
            <div className={`detail-cover${showCoverImage ? " has-image" : ""}`}>
              {showCoverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={item.thumbnailUrl ?? ""}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setImageFailed(true)}
                />
              ) : (
                <div className={`detail-cover-fallback ${platformTone(item.platform)}`}>
                  <PlatformGlyph platform={item.platform} size={64} />
                  <span>{formatPlatform(item.platform)}</span>
                </div>
              )}
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="cover-action"
                aria-label={`Open this link on ${formatPlatform(item.platform)}`}
              >
                <span className="cover-action-circle">
                  {item.kind === "video" ? (
                    <Play size={26} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <ExternalLink size={24} aria-hidden="true" />
                  )}
                </span>
                <span className="cover-action-label">
                  {item.kind === "video" ? "Open original video" : "Open original link"}
                </span>
              </a>
              <span className={`platform-pill detail-platform-pill ${platformTone(item.platform)}`}>
                <PlatformGlyph platform={item.platform} size={13} />
                {formatPlatform(item.platform)}
              </span>
            </div>
          )}
        </div>

        <div className="detail-info">
          <div className="detail-badges">
            <span className={`platform-pill platform-pill-static ${platformTone(item.platform)}`}>
              <PlatformGlyph platform={item.platform} size={13} />
              {formatPlatform(item.platform)}
            </span>
            <span className="meta-chip">{kindLabel(item.kind)}</span>
            <span className="meta-chip">{libraryLabel}</span>
            <span className={`status-pill status-pill-static ${statusTone(item.status)}`}>
              <StatusIcon status={item.status} size={13} />
              {statusLabel(item.status)}
            </span>
            <PermanentBadge testId="item-permanent" />
          </div>

          <h1 id="item-title" className="detail-title" data-testid="item-title">
            {item.title}
          </h1>

          <p className="detail-byline">
            {item.creator && (
              <>
                <span>by {item.creator}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span>Saved by {addedByLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDate(item.createdAt)}</span>
          </p>

          <div className="detail-actions">
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary"
              data-testid="open-original-link"
            >
              <ExternalLink size={17} aria-hidden="true" />
              Open original
            </a>
            {item.canEdit && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => (editing ? setEditing(false) : startEditing())}
                  aria-expanded={editing}
                  data-testid="edit-item-button"
                >
                  <Pencil size={16} aria-hidden="true" />
                  Edit details
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleRefresh}
                  disabled={refreshing}
                  data-testid="refresh-item-button"
                  title="Run extraction and summarization again"
                >
                  <RefreshCw size={16} className={refreshing ? "spin" : undefined} aria-hidden="true" />
                  {refreshing ? "Refreshing…" : "Refresh"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost-danger"
                  onClick={() => setDeleteArmed(true)}
                  disabled={deleting}
                  data-testid="delete-item-button"
                >
                  <Trash2 size={16} aria-hidden="true" />
                  Delete
                </button>
              </>
            )}
          </div>

          {editing && (
            <form className="edit-panel" onSubmit={handleSaveEdit}>
              <div className="field">
                <label htmlFor="edit-title">Title</label>
                <input
                  id="edit-title"
                  data-testid="edit-title-input"
                  type="text"
                  value={titleDraft}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  maxLength={200}
                  disabled={savingEdit}
                />
              </div>
              <div className="field">
                <label htmlFor="edit-keywords">Keywords</label>
                <input
                  id="edit-keywords"
                  data-testid="edit-keywords-input"
                  type="text"
                  value={keywordsDraft}
                  onChange={(event) => setKeywordsDraft(event.target.value)}
                  placeholder="focus, study habits, productivity"
                  disabled={savingEdit}
                />
                <small className="field-hint">Separate keywords with commas. Up to 12 keywords.</small>
              </div>
              {editError && (
                <p className="form-error" role="alert">
                  {editError}
                </p>
              )}
              <div className="edit-actions">
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingEdit} data-testid="save-edit-button">
                  {savingEdit ? <Loader2 size={15} className="spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                  {savingEdit ? "Saving…" : "Save changes"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditing(false)}
                  disabled={savingEdit}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {deleteArmed && (
            <div className="confirm-box detail-confirm" role="alertdialog" aria-label="Confirm deleting link">
              <p>
                <strong>Delete this link?</strong>{" "}
                {item.groupId
                  ? "It will be removed for everyone in this group. This can't be undone."
                  : "It will be removed from your library. This can't be undone."}
              </p>
              <div className="confirm-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-xs"
                  onClick={() => setDeleteArmed(false)}
                  disabled={deleting}
                >
                  Keep it
                </button>
                <button
                  type="button"
                  className="btn btn-danger btn-xs"
                  onClick={handleDelete}
                  disabled={deleting}
                  data-testid="confirm-delete-item"
                >
                  {deleting ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                  Delete link
                </button>
              </div>
            </div>
          )}

          {item.status === "ready" && item.statusMessage && (
            <p className="detail-status-note">
              <Info size={15} aria-hidden="true" />
              {item.statusMessage}
            </p>
          )}
        </div>
      </section>

      <div className="detail-body-grid">
        <div className="detail-main">
          {item.summary ? (
            <section className="panel summary-panel" aria-labelledby="summary-heading">
              <div className="summary-head">
                <div>
                  <p className="eyebrow">The short version</p>
                  <h2 id="summary-heading">
                    {item.kind === "video" ? "What this video is about" : "What this page is about"}
                  </h2>
                </div>
                <span className="summary-spark" aria-hidden="true">
                  <Sparkles size={20} />
                </span>
              </div>

              {hasTranslatedSummary && summaryTabs.length > 1 && (
                <div className="lang-tabs" role="tablist" aria-label="Summary language">
                  {summaryTabs.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={activeSummaryLang === tab.id}
                      className={`lang-tab${activeSummaryLang === tab.id ? " is-active" : ""}`}
                      onClick={() => setSummaryLang(tab.id)}
                      data-testid={`summary-tab-${tab.id}`}
                    >
                      <Languages size={13} aria-hidden="true" />
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}

              <p className="summary-text" data-testid="summary-text">
                {activeSummary}
              </p>

              {activeKeyPoints.length > 0 && (
                <div className="summary-block">
                  <h3>
                    <ListChecks size={18} aria-hidden="true" />
                    Key points
                  </h3>
                  <ol className="key-points" data-testid="key-points">
                    {activeKeyPoints.map((point, index) => (
                      <li key={`${index}-${point.slice(0, 20)}`}>
                        <span className="point-number">{String(index + 1).padStart(2, "0")}</span>
                        <p>{point}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {activeActionSteps.length > 0 && (
                <div className="summary-block">
                  <h3>
                    <Lightbulb size={18} aria-hidden="true" />
                    Try this
                  </h3>
                  <ul className="action-steps" data-testid="action-steps">
                    {activeActionSteps.map((step, index) => (
                      <li key={`${index}-${step.slice(0, 20)}`}>
                        <span className="step-check" aria-hidden="true">
                          <Check size={13} />
                        </span>
                        <p>{step}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ) : null}

          {item.kind === "video" && item.transcript && (
            <section
              className="panel recap-panel"
              aria-labelledby="recap-heading"
              aria-busy={recapLoading !== null}
              data-testid="recap-panel"
            >
              <div className="recap-head">
                <div className="recap-title">
                  <span className="recap-icon" aria-hidden="true">
                    <Clock size={19} />
                  </span>
                  <div>
                    <p className="eyebrow">Long video · quick recap</p>
                    <h2 id="recap-heading">Too long to watch right now?</h2>
                  </div>
                </div>
                <div className="recap-actions">
                  <button
                    type="button"
                    className={`btn btn-sm ${recap?.length === "short" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => handleRecap("short")}
                    disabled={recapLoading !== null}
                    aria-pressed={recap?.length === "short"}
                    data-testid="recap-short-button"
                  >
                    {recapLoading === "short" ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <Sparkles size={14} aria-hidden="true" />
                    )}
                    Short · 3 points
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${recap?.length === "detailed" ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => handleRecap("detailed")}
                    disabled={recapLoading !== null}
                    aria-pressed={recap?.length === "detailed"}
                    data-testid="recap-detailed-button"
                  >
                    {recapLoading === "detailed" ? (
                      <Loader2 size={14} className="spin" aria-hidden="true" />
                    ) : (
                      <FileText size={14} aria-hidden="true" />
                    )}
                    Detailed · 5 points
                  </button>
                </div>
              </div>

              {!recap && recapLoading === null && !recapError && (
                <p className="recap-hint">Built from this video&apos;s transcript. Pick a length.</p>
              )}
              {recapError && (
                <p className="form-error recap-error" role="alert" data-testid="recap-error">
                  <AlertCircle size={15} aria-hidden="true" />
                  {recapError}
                </p>
              )}
              {recapLoading !== null && (
                <p className="recap-loading" role="status" data-testid="recap-loading">
                  <Loader2 size={15} className="spin" aria-hidden="true" />
                  Reading the transcript…
                </p>
              )}
              {recap && (
                <div
                  className="recap-result"
                  data-testid="recap-result"
                  data-recap-length={recap.length}
                  data-recap-source={recap.source}
                >
                  {recapHasMyanmar && (
                    <div className="lang-tabs" role="tablist" aria-label="Recap language">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={!activeRecapMy}
                        className={`lang-tab${!activeRecapMy ? " is-active" : ""}`}
                        onClick={() => setRecapLang("en")}
                        data-testid="recap-tab-en"
                      >
                        English
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={activeRecapMy}
                        className={`lang-tab${activeRecapMy ? " is-active" : ""}`}
                        onClick={() => setRecapLang("my")}
                        data-testid="recap-tab-my"
                      >
                        မြန်မာ
                      </button>
                    </div>
                  )}
                  <p className="recap-tldr" data-testid="recap-tldr">
                    {activeRecapTldr}
                  </p>
                  {activeRecapPoints.length > 0 && (
                    <ol className="recap-points" data-testid="recap-points">
                      {activeRecapPoints.map((point, index) => (
                        <li key={`${index}-${point.slice(0, 24)}`}>
                          <span className="recap-point-number">
                            {String(index + 1).padStart(2, "0")}
                          </span>
                          <p>{point}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                  <p className="recap-meta">
                    {recap.words.toLocaleString("en-US")} words · about {recap.minutes} min read ·{" "}
                    {recap.source === "ai" ? "AI recap" : "Built-in recap"}
                  </p>
                </div>
              )}
            </section>
          )}

          {showHelpPanel && (
            <section
              className={`panel help-panel${isPartial ? " help-panel-partial" : ""}`}
              aria-labelledby="help-heading"
            >
              <div className="help-head">
                <span className={`help-icon ${statusTone(item.status)}`}>
                  <StatusIcon status={item.status} size={22} />
                </span>
                <div className="help-head-text">
                  <h2 id="help-heading">
                    {isPartial
                      ? item.summary
                        ? "Get a complete summary"
                        : "Add more detail"
                      : "Let's finish this summary"}
                  </h2>
                  <p>{item.statusMessage || "Add a transcript to unlock the full summary."}</p>
                </div>
                {isPartial && item.canEdit && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm help-toggle"
                    onClick={() => setHelpOpen((value) => !value)}
                    aria-expanded={helpOpen}
                    data-testid="toggle-transcript-form"
                  >
                    {helpOpen ? "Hide" : "Add transcript or audio"}
                  </button>
                )}
              </div>

              {!item.canEdit ? (
                <p className="help-readonly">
                  Only the person who added this link or the group owner can add a transcript to it.
                  You can still open the original link and read its summary.
                </p>
              ) : helpOpen ? (
                <div className="help-body">
                  <div className="help-grid">
                    <form className="help-column" onSubmit={handleTranscriptSubmit}>
                      <h3>Paste a transcript</h3>
                      <p className="help-hint">
                        Copy the captions or transcript from the video and paste them here.
                      </p>
                      <textarea
                        data-testid="transcript-input"
                        aria-label="Transcript text"
                        placeholder="Paste what was said in the video, or the missing text from the page…"
                        value={transcriptText}
                        onChange={(event) => setTranscriptText(event.target.value)}
                        rows={6}
                        maxLength={120000}
                        disabled={savingTranscript || uploading}
                      />
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        disabled={savingTranscript || uploading}
                        data-testid="summarize-transcript-button"
                      >
                        {savingTranscript ? (
                          <Loader2 size={15} className="spin" aria-hidden="true" />
                        ) : (
                          <Sparkles size={15} aria-hidden="true" />
                        )}
                        {savingTranscript ? "Summarizing…" : "Summarize transcript"}
                      </button>
                    </form>

                    <div className="help-divider" aria-hidden="true">
                      <span>or</span>
                    </div>

                    <div className="help-column">
                      <h3>Upload audio or video</h3>
                      <p className="help-hint">
                        MP3, M4A, WAV, WebM or MP4 · up to 25 MB. We&apos;ll transcribe the speech,
                        then write your summary.
                      </p>
                      <input
                        ref={fileInputRef}
                        id="audio-upload"
                        data-testid="audio-file-input"
                        className="sr-only"
                        type="file"
                        accept=".mp3,.mp4,.m4a,.wav,.webm,.mpeg,.mpga,.mov,audio/*,video/mp4,video/webm"
                        onChange={(event) => {
                          const file = event.target.files?.[0] ?? null;
                          setSelectedFile(file);
                          setTranscriptError(null);
                        }}
                        disabled={!transcriptionEnabled || uploading || savingTranscript}
                      />
                      <label
                        htmlFor="audio-upload"
                        className={`file-picker${!transcriptionEnabled ? " is-disabled" : ""}`}
                        aria-disabled={!transcriptionEnabled}
                      >
                        <Upload size={16} aria-hidden="true" />
                        <span>
                          {selectedFile
                            ? `${truncate(selectedFile.name, 34)} · ${fileSizeLabel(selectedFile.size)}`
                            : "Choose audio or video file"}
                        </span>
                      </label>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleTranscribe}
                        disabled={!transcriptionEnabled || !selectedFile || uploading || savingTranscript}
                        data-testid="transcribe-button"
                      >
                        {uploading ? (
                          <Loader2 size={15} className="spin" aria-hidden="true" />
                        ) : (
                          <Mic size={15} aria-hidden="true" />
                        )}
                        {uploading ? "Transcribing…" : "Transcribe & summarize"}
                      </button>
                      {!transcriptionEnabled && (
                        <p className="help-hint">
                          Audio transcription needs an AI key on the server. You can still paste a
                          transcript on the left.
                        </p>
                      )}
                      {uploading && (
                        <p className="help-hint" role="status">
                          Transcribing audio can take a little while for longer clips. Please keep
                          this page open.
                        </p>
                      )}
                    </div>
                  </div>

                  {transcriptError && (
                    <p className="form-error" role="alert">
                      <AlertCircle size={15} aria-hidden="true" />
                      {transcriptError}
                    </p>
                  )}
                </div>
              ) : null}
            </section>
          )}

          {item.transcript && (
            <details className="panel transcript-panel">
              <summary>
                <span className="transcript-summary-title">
                  <FileText size={18} aria-hidden="true" />
                  {transcriptTitle}
                  <small>
                    {transcriptSourceLabel(item.transcriptSource)} ·{" "}
                    {activeTranscript.length.toLocaleString("en-US")} characters
                  </small>
                </span>
                <ChevronDown size={18} className="transcript-chevron" aria-hidden="true" />
              </summary>
              <div className="transcript-body">
                <div className="transcript-toolbar">
                  {transcriptTabs.length > 1 && (
                    <div className="lang-tabs" role="tablist" aria-label="Transcript language">
                      {transcriptTabs.map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={activeTranscriptTab?.id === tab.id}
                          className={`lang-tab${activeTranscriptTab?.id === tab.id ? " is-active" : ""}`}
                          onClick={() => setTranscriptLang(tab.id)}
                          data-testid={`transcript-tab-${tab.id}`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => handleCopyTranscript(activeTranscript)}
                  >
                    <Copy size={14} aria-hidden="true" />
                    Copy text
                  </button>
                </div>
                <div className="transcript-text" data-testid="transcript-text" tabIndex={0}>
                  {activeTranscript}
                </div>
              </div>
            </details>
          )}
        </div>

        <aside className="detail-aside">
          <section className="panel note-panel">
            <div className="aside-head">
              <h2>
                <Pencil size={16} aria-hidden="true" />
                {isOwnItem ? "Your note" : "Shared note"}
              </h2>
              {item.groupName ? (
                <span className="aside-badge">Visible to group</span>
              ) : !isOwnItem && !item.canEdit ? (
                <span className="aside-badge">Visible to friends</span>
              ) : null}
            </div>
            {item.canEdit ? (
              <>
                <textarea
                  data-testid="note-input"
                  aria-label="Your note"
                  placeholder="Why did you save this? Add a reminder for future you…"
                  value={noteDraft}
                  onChange={(event) => {
                    setNoteDraft(event.target.value);
                    setNoteSaved(false);
                  }}
                  rows={4}
                  maxLength={2000}
                  disabled={savingNote}
                />
                <div className="note-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleSaveNote}
                    disabled={!noteDirty || savingNote}
                    data-testid="save-note-button"
                  >
                    {savingNote ? (
                      <Loader2 size={15} className="spin" aria-hidden="true" />
                    ) : noteSaved ? (
                      <Check size={15} aria-hidden="true" />
                    ) : (
                      <Pencil size={14} aria-hidden="true" />
                    )}
                    {savingNote ? "Saving…" : noteSaved ? "Saved" : "Save note"}
                  </button>
                  {noteDirty && <span className="note-unsaved">Unsaved changes</span>}
                </div>
              </>
            ) : (
              <p className="note-readonly">{item.note || "No note was added for this link."}</p>
            )}
          </section>

          <section className="panel keywords-panel">
            <div className="aside-head">
              <h2>
                <Tag size={16} aria-hidden="true" />
                Keywords
              </h2>
              {item.canEdit && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    startEditing();
                    if (typeof window !== "undefined") {
                      window.setTimeout(() => {
                        document.getElementById("edit-keywords")?.focus();
                      }, 50);
                    }
                  }}
                >
                  Edit
                </button>
              )}
            </div>
            {item.keywords.length > 0 ? (
              <div className="tag-cloud">
                {item.keywords.map((keyword) => (
                  <span key={keyword} className="tag-chip tag-chip-lg">
                    {keyword}
                  </span>
                ))}
              </div>
            ) : (
              <p className="aside-empty">No keywords yet. Edit details to add a few.</p>
            )}
            <p className="aside-hint">Click any keyword in your library to filter by it.</p>
          </section>

          <section className="panel details-panel">
            <div className="aside-head">
              <h2>
                <Info size={16} aria-hidden="true" />
                Link details
              </h2>
            </div>
            <dl className="details-list">
              <div>
                <dt>Platform</dt>
                <dd>{formatPlatform(item.platform)}</dd>
              </div>
              <div>
                <dt>Content type</dt>
                <dd>{kindLabel(item.kind)}</dd>
              </div>
              <div>
                <dt>Library</dt>
                <dd>{item.groupName ? item.groupName : isOwnItem ? "Just me" : "Friend's personal library"}</dd>
              </div>
              <div>
                <dt>Saved by</dt>
                <dd>{item.userId === currentUserId ? "You" : item.addedByName}</dd>
              </div>
              <div>
                <dt>Saved on</dt>
                <dd>{formatDate(item.createdAt)}</dd>
              </div>
              <div>
                <dt>Language</dt>
                <dd>{language || "Not detected"}</dd>
              </div>
              <div className="details-url-row">
                <dt>Original link</dt>
                <dd>
                  <a href={item.url} target="_blank" rel="noopener noreferrer" title={item.url}>
                    <span>{truncate(displayUrl(item.url), 42)}</span>
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                </dd>
              </div>
            </dl>
          </section>
        </aside>
      </div>
    </div>
  );
}
