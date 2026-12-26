"use client";

import {
  AlertCircle,
  Copy,
  Download,
  FileText,
  Play,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { FileCountdown, PermanentBadge } from "@/components/FileCountdown";
import { useFileTransfers } from "@/components/FileTransfersProvider";
import { FILE_POLICY_NOTICE, formatBytes } from "@/lib/file-policy";
import type { StoredFile } from "@/lib/types";

function FileCard({
  file,
  origin,
  onShare,
  onCopy,
  onDelete,
  onResume,
  busy,
}: {
  file: StoredFile;
  origin: string;
  onShare: (file: StoredFile) => void;
  onCopy: (file: StoredFile) => void;
  onDelete: (file: StoredFile) => void;
  onResume: (file: StoredFile) => void;
  busy: boolean;
}) {
  const shareUrl = file.shareToken ? `${origin}/share/${file.shareToken}` : "";
  const uploadPercent =
    file.sizeBytes > 0 ? Math.min(100, Math.round((file.uploadedBytes / file.sizeBytes) * 100)) : 0;

  return (
    <article
      className="file-card"
      data-testid="file-card"
      data-file-id={file.id}
      data-file-status={file.status}
    >
      <span className="file-icon file-icon-large" aria-hidden="true">
        <FileText size={22} />
      </span>

      <div className="file-card-main">
        <div className="file-card-heading">
          <strong data-testid="file-name">{file.name}</strong>
          {file.status === "complete" ? (
            file.expiresAt ? (
              <FileCountdown expiresAt={file.expiresAt} />
            ) : (
              <PermanentBadge />
            )
          ) : (
            <span className="file-expiry expiry-incomplete">
              Incomplete · {uploadPercent}%
            </span>
          )}
        </div>

        <p className="file-meta">
          {formatBytes(file.sizeBytes)}
          <span aria-hidden="true">·</span>
          <span>{file.status === "complete" ? "Ready to download" : "Upload not finished"}</span>
        </p>

        {file.status === "complete" && file.shareToken && (
          <div className="file-share-row">
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label={`Share link for ${file.name}`}
              data-testid="share-link-input"
              onFocus={(event) => event.currentTarget.select()}
            />
            <button
              type="button"
              className="btn btn-primary btn-xs"
              onClick={() => onCopy(file)}
              data-testid="file-copy-share"
            >
              <Copy size={13} aria-hidden="true" />
              Copy
            </button>
            <a
              className="btn btn-secondary btn-xs"
              href={`/share/${file.shareToken}`}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="file-open-share"
            >
              Open
            </a>
          </div>
        )}
      </div>

      <div className="file-actions">
        {file.status === "complete" && (
          <>
            <a
              className="btn btn-secondary btn-xs"
              href={`/api/files/${file.id}/download`}
              data-testid="file-download-link"
            >
              <Download size={14} aria-hidden="true" />
              Download
            </a>
            {!file.shareToken && (
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={() => onShare(file)}
                disabled={busy}
                data-testid="file-share-button"
              >
                <Share2 size={14} aria-hidden="true" />
                Share link
              </button>
            )}
          </>
        )}
        {file.status === "uploading" && (
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={() => onResume(file)}
            disabled={busy}
            data-testid="file-resume-button"
          >
            <Play size={14} aria-hidden="true" />
            Resume
          </button>
        )}
        <button
          type="button"
          className="icon-button file-delete"
          onClick={() => onDelete(file)}
          disabled={busy}
          aria-label={`Delete ${file.name}`}
          title="Delete file"
          data-testid="file-delete-button"
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

export function FilesManager() {
  const {
    files,
    addFiles,
    resumeFile,
    shareFile,
    copyShareLink,
    deleteFile,
  } = useFileTransfers();
  const [dragActive, setDragActive] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const resumeInputRef = useRef<HTMLInputElement>(null);
  const pendingResumeRef = useRef<StoredFile | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  function handleInputChange(event: React.ChangeEvent<HTMLInputElement>) {
    if (event.target.files) addFiles(Array.from(event.target.files));
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (event.dataTransfer.files) addFiles(Array.from(event.dataTransfer.files));
  }

  function handleResumeClick(file: StoredFile) {
    pendingResumeRef.current = file;
    if (resumeInputRef.current) {
      resumeInputRef.current.value = "";
      resumeInputRef.current.click();
    }
  }

  async function handleResumeFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const target = pendingResumeRef.current;
    const picked = event.target.files?.[0];
    event.target.value = "";
    pendingResumeRef.current = null;
    if (!target || !picked) return;
    await resumeFile(target, picked);
  }

  async function runAction(file: StoredFile, action: (entry: StoredFile) => Promise<void>) {
    setBusyId(file.id);
    try {
      await action(file);
    } finally {
      setBusyId(null);
    }
  }

  const totalBytes = files.reduce((sum, file) => sum + file.sizeBytes, 0);

  return (
    <div className="files-stack">
      <section className="panel files-upload-panel" aria-labelledby="upload-heading">
        <div className="files-panel-head">
          <h2 id="upload-heading">Upload</h2>
        </div>

        <div className="file-policy" data-testid="file-policy-notice">
          <AlertCircle size={17} aria-hidden="true" />
          <p>{FILE_POLICY_NOTICE}</p>
        </div>

        <div
          className={`upload-dropzone${dragActive ? " is-dragging" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={(event) => {
            if (event.currentTarget === event.target) setDragActive(false);
          }}
          onDrop={handleDrop}
        >
          <input
            ref={resumeInputRef}
            className="sr-only"
            type="file"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => void handleResumeFileChange(event)}
            data-testid="file-resume-input"
          />
          <input
            ref={inputRef}
            id="file-upload-input"
            className="sr-only"
            type="file"
            multiple
            onChange={handleInputChange}
            data-testid="file-upload-input"
            tabIndex={-1}
          />
          <span className="upload-drop-icon" aria-hidden="true">
            <Upload size={26} />
          </span>
          <div className="upload-drop-copy">
            <strong>Drop files here</strong>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => inputRef.current?.click()}
            data-testid="choose-files-button"
          >
            <Upload size={16} aria-hidden="true" />
            Choose files
          </button>
        </div>
      </section>

      <section className="panel files-list-panel" aria-labelledby="files-list-heading">
        <div className="files-panel-head">
          <h2 id="files-list-heading">Your files</h2>
          {files.length > 0 && (
            <span className="files-count" data-testid="files-count">
              {files.length} file{files.length === 1 ? "" : "s"} · {formatBytes(totalBytes)}
            </span>
          )}
        </div>

        {files.length === 0 ? (
          <div className="files-empty" data-testid="files-empty">
            <span className="file-icon file-icon-large" aria-hidden="true">
              <FileText size={24} />
            </span>
            <div>
              <strong>No files yet</strong>
            </div>
          </div>
        ) : (
          <div className="files-list">
            {files.map((file) => (
              <FileCard
                key={file.id}
                file={file}
                origin={origin}
                onShare={(entry) => void runAction(entry, shareFile)}
                onCopy={(entry) => void runAction(entry, copyShareLink)}
                onDelete={(entry) => void runAction(entry, deleteFile)}
                onResume={handleResumeClick}
                busy={busyId === file.id}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
