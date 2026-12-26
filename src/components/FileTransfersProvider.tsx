"use client";

import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Upload,
  X,
} from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useToast } from "@/components/Toast";
import {
  DEFAULT_UPLOAD_CONCURRENCY,
  formatBytes,
  formatEta,
  formatSpeed,
} from "@/lib/file-policy";
import type { StoredFile } from "@/lib/types";

type ResumeSeed = {
  meta: UploadMeta;
  uploadedChunks: number[];
  uploadedBytes: number;
};

type PendingUpload = {
  key: string;
  file: File;
  resume?: ResumeSeed;
};

type UploadStatus =
  | "initializing"
  | "uploading"
  | "reconnecting"
  | "paused"
  | "completing"
  | "error";

type UploadPhase = "initializing" | "uploading" | "completing";

type UploadMeta = {
  id: string;
  chunkSize: number;
  totalChunks: number;
  expiresAt: string | null;
};

// Transient failures (network drops, timeouts, 5xx/429) never stop an upload:
// each request retries forever with capped exponential backoff, and the
// browser's "online" event wakes waiting requests immediately.
const BASE_RETRY_DELAY_MS = 400;
const MAX_RETRY_DELAY_MS = 5000;
const REQUEST_TIMEOUT_MS = 60_000;
// If a chunk makes no upload progress for this long, the connection is stuck
// (for example a half-open socket after Wi-Fi drops) and the attempt is aborted
// and retried.
const CHUNK_STALL_TIMEOUT_MS = 30_000;
const STALL_CHECK_INTERVAL_MS = 5000;

class HttpStatusError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

class UploadStoppedError extends Error {
  constructor() {
    super("Upload stopped.");
    this.name = "UploadStoppedError";
  }
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function uploadKey(file: File): string {
  return `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 8)}`;
}

function createClientKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Uploads one chunk with XMLHttpRequest so upload progress events can detect
 * stalled connections. Resolves on 2xx; rejects with HttpStatusError for HTTP
 * errors (callers decide whether the status is retryable) or a plain Error for
 * network failures/timeouts/stalls.
 */
function sendChunkXhr(
  url: string,
  chunk: Blob,
  controller: AbortController,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let settled = false;
    let stalled = false;
    let lastActivity = performance.now();
    let stallTimer: number | null = null;

    const cleanup = () => {
      if (stallTimer !== null) {
        window.clearInterval(stallTimer);
        stallTimer = null;
      }
      controller.signal.removeEventListener("abort", handleAbort);
    };
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const touch = () => {
      lastActivity = performance.now();
    };
    const handleAbort = () => {
      xhr.abort();
    };

    if (controller.signal.aborted) {
      const abortError = new Error("Upload aborted.");
      abortError.name = "AbortError";
      reject(abortError);
      return;
    }

    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = touch;
    xhr.onprogress = touch;
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        settle(resolve);
        return;
      }
      if (xhr.status === 0) {
        settle(() => reject(new Error("Network connection lost.")));
        return;
      }
      let message = `Chunk upload failed (${xhr.status}).`;
      try {
        const data = JSON.parse(xhr.responseText) as { error?: string };
        if (data && typeof data.error === "string" && data.error) message = data.error;
      } catch {
        // Non-JSON error body; keep the generic status message.
      }
      settle(() => reject(new HttpStatusError(message, xhr.status)));
    };
    xhr.onerror = () => settle(() => reject(new Error("Network connection lost.")));
    xhr.ontimeout = () => settle(() => reject(new Error("Upload timed out.")));
    xhr.onabort = () =>
      settle(() => {
        if (stalled) {
          reject(new Error("Upload stalled."));
          return;
        }
        const abortError = new Error("Upload aborted.");
        abortError.name = "AbortError";
        reject(abortError);
      });

    stallTimer = window.setInterval(() => {
      if (performance.now() - lastActivity > CHUNK_STALL_TIMEOUT_MS) {
        stalled = true;
        xhr.abort();
      }
    }, STALL_CHECK_INTERVAL_MS);

    controller.signal.addEventListener("abort", handleAbort, { once: true });
    xhr.send(chunk);
  });
}

function UploadTaskCard({
  file,
  resume,
  onComplete,
  onDismiss,
}: {
  file: File;
  resume?: ResumeSeed;
  onComplete: (uploaded: StoredFile) => void;
  onDismiss: () => void;
}) {
  const [status, setStatus] = useState<UploadStatus>(resume ? "uploading" : "initializing");
  const [meta, setMeta] = useState<UploadMeta | null>(resume?.meta ?? null);
  const [uploadedBytes, setUploadedBytes] = useState(resume?.uploadedBytes ?? 0);
  const [chunksDone, setChunksDone] = useState(resume?.uploadedChunks.length ?? 0);
  const [speed, setSpeed] = useState(0);
  const [eta, setEta] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const statusRef = useRef<UploadStatus>(resume ? "uploading" : "initializing");
  const phaseRef = useRef<UploadPhase>(resume ? "uploading" : "initializing");
  const metaRef = useRef<UploadMeta | null>(resume?.meta ?? null);
  const uploadedRef = useRef<Set<number>>(new Set(resume?.uploadedChunks ?? []));
  const bytesRef = useRef(resume?.uploadedBytes ?? 0);
  const controllersRef = useRef<Set<AbortController>>(new Set());
  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);
  const completedRef = useRef(false);
  const runIdRef = useRef(0);
  const startedAtRef = useRef(0);
  const startBytesRef = useRef(0);
  const startRef = useRef<() => Promise<void>>(async () => {});
  const startedRef = useRef(false);
  const disposeTimerRef = useRef<number | null>(null);
  const disposeUploadRef = useRef<() => void>(() => {});
  const retryingCountRef = useRef(0);
  const retryWaitersRef = useRef<Set<() => void>>(new Set());
  const clientKeyRef = useRef<string>("");
  if (!clientKeyRef.current) clientKeyRef.current = createClientKey();

  function changeStatus(next: UploadStatus) {
    statusRef.current = next;
    setStatus(next);
  }

  function wakeRetryWaiters() {
    for (const wake of Array.from(retryWaitersRef.current)) wake();
  }

  /** Waits before retrying a failed request; the online event wakes it early. */
  function waitForRetry(attempt: number): Promise<void> {
    const exponential = Math.min(
      MAX_RETRY_DELAY_MS,
      BASE_RETRY_DELAY_MS * 2 ** Math.min(attempt - 1, 5),
    );
    const delay = exponential + Math.floor(Math.random() * 150);
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        retryWaitersRef.current.delete(finish);
        resolve();
      };
      const timer = window.setTimeout(finish, delay);
      retryWaitersRef.current.add(finish);
    });
  }

  function enterReconnecting(runId: number) {
    if (cancelledRef.current || pausedRef.current || runId !== runIdRef.current) return;
    retryingCountRef.current += 1;
    if (statusRef.current !== "reconnecting") {
      setError(null);
      changeStatus("reconnecting");
      setSpeed(0);
      setEta(null);
    }
  }

  function leaveReconnecting(runId: number) {
    if (runId !== runIdRef.current) return;
    retryingCountRef.current = Math.max(0, retryingCountRef.current - 1);
    if (retryingCountRef.current > 0) return;
    if (cancelledRef.current || pausedRef.current || completedRef.current) return;
    if (statusRef.current === "reconnecting") {
      changeStatus(phaseRef.current);
      // Restart the speed/ETA window so it reflects the resumed connection.
      startedAtRef.current = performance.now();
      startBytesRef.current = bytesRef.current;
    }
  }

  function syncProgress() {
    const activeMeta = metaRef.current;
    if (!activeMeta) return;
    const bytes = Math.min(file.size, bytesRef.current);
    setUploadedBytes(bytes);
    setChunksDone(uploadedRef.current.size);
    if (statusRef.current === "reconnecting" || pausedRef.current) return;
    const elapsed = (performance.now() - startedAtRef.current) / 1000;
    const delta = Math.max(0, bytes - startBytesRef.current);
    const bps = elapsed > 0 ? delta / elapsed : 0;
    setSpeed(bps);
    setEta(bps > 0 ? Math.max(0, (file.size - bytes) / bps) : null);
  }

  async function requestInit(runId: number): Promise<StoredFile> {
    let attempt = 0;
    let reconnectCounted = false;
    const releaseReconnect = () => {
      if (!reconnectCounted) return;
      reconnectCounted = false;
      leaveReconnecting(runId);
    };

    while (true) {
      if (pausedRef.current || cancelledRef.current || runId !== runIdRef.current) {
        releaseReconnect();
        throw new UploadStoppedError();
      }
      attempt += 1;
      const controller = new AbortController();
      controllersRef.current.add(controller);
      const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch("/api/files/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: file.name,
            sizeBytes: file.size,
            mimeType: file.type || "application/octet-stream",
            clientKey: clientKeyRef.current,
          }),
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => ({}))) as {
          file?: StoredFile;
          error?: string;
        };
        if (response.ok && data.file) {
          if (cancelledRef.current) {
            // The upload was abandoned while we were creating it; remove the
            // freshly reserved file so it does not become an orphan.
            releaseReconnect();
            void fetch(`/api/files/${data.file.id}`, {
              method: "DELETE",
              keepalive: true,
            }).catch(() => {});
            throw new UploadStoppedError();
          }
          if (runId !== runIdRef.current) {
            releaseReconnect();
            throw new UploadStoppedError();
          }
          releaseReconnect();
          return data.file;
        }
        const message = data.error || "Couldn't start the upload.";
        if (!isRetryableStatus(response.status)) {
          releaseReconnect();
          throw new HttpStatusError(message, response.status);
        }
        // Retryable server status: fall through to the backoff wait below.
      } catch (initError) {
        if (pausedRef.current || cancelledRef.current || runId !== runIdRef.current) {
          releaseReconnect();
          throw new UploadStoppedError();
        }
        if (initError instanceof UploadStoppedError || initError instanceof HttpStatusError) {
          releaseReconnect();
          throw initError;
        }
        // Network errors and timeouts are transient; keep retrying.
      } finally {
        window.clearTimeout(timer);
        controllersRef.current.delete(controller);
      }
      if (!reconnectCounted) {
        reconnectCounted = true;
        enterReconnecting(runId);
      }
      await waitForRetry(attempt);
    }
  }

  async function requestComplete(runId: number, fileId: string): Promise<StoredFile> {
    let attempt = 0;
    let reconnectCounted = false;
    const releaseReconnect = () => {
      if (!reconnectCounted) return;
      reconnectCounted = false;
      leaveReconnecting(runId);
    };

    while (true) {
      if (pausedRef.current || cancelledRef.current || runId !== runIdRef.current) {
        releaseReconnect();
        throw new UploadStoppedError();
      }
      attempt += 1;
      const controller = new AbortController();
      controllersRef.current.add(controller);
      const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/files/${fileId}/complete`, {
          method: "POST",
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => ({}))) as {
          file?: StoredFile;
          error?: string;
        };
        if (response.ok && data.file) {
          if (runId !== runIdRef.current) {
            releaseReconnect();
            throw new UploadStoppedError();
          }
          releaseReconnect();
          return data.file;
        }
        const message = data.error || "Couldn't finish the upload.";
        if (!isRetryableStatus(response.status)) {
          releaseReconnect();
          throw new HttpStatusError(message, response.status);
        }
      } catch (completeError) {
        if (pausedRef.current || cancelledRef.current || runId !== runIdRef.current) {
          releaseReconnect();
          throw new UploadStoppedError();
        }
        if (
          completeError instanceof UploadStoppedError ||
          completeError instanceof HttpStatusError
        ) {
          releaseReconnect();
          throw completeError;
        }
        // Network errors and timeouts are transient; keep retrying.
      } finally {
        window.clearTimeout(timer);
        controllersRef.current.delete(controller);
      }
      if (!reconnectCounted) {
        reconnectCounted = true;
        enterReconnecting(runId);
      }
      await waitForRetry(attempt);
    }
  }

  async function start() {
    const runId = ++runIdRef.current;
    pausedRef.current = false;
    retryingCountRef.current = 0;
    wakeRetryWaiters();
    setError(null);

    try {
      let activeMeta = metaRef.current;
      phaseRef.current = activeMeta ? "uploading" : "initializing";
      changeStatus(activeMeta ? "uploading" : "initializing");

      if (!activeMeta) {
        const created = await requestInit(runId);
        activeMeta = {
          id: created.id,
          chunkSize: created.chunkSize,
          totalChunks: created.totalChunks,
          expiresAt: created.expiresAt,
        };
        metaRef.current = activeMeta;
        setMeta(activeMeta);
      }

      if (cancelledRef.current || runId !== runIdRef.current) return;
      if (pausedRef.current) {
        changeStatus("paused");
        return;
      }

      startedAtRef.current = performance.now();
      startBytesRef.current = bytesRef.current;
      phaseRef.current = "uploading";
      changeStatus("uploading");

      const queue: number[] = [];
      for (let index = 0; index < activeMeta.totalChunks; index += 1) {
        if (!uploadedRef.current.has(index)) queue.push(index);
      }

      let failed: Error | null = null;
      const currentMeta = activeMeta;
      const workerCount = Math.min(
        DEFAULT_UPLOAD_CONCURRENCY,
        Math.max(1, queue.length),
      );

      async function worker() {
        while (true) {
          if (
            pausedRef.current ||
            cancelledRef.current ||
            failed ||
            runId !== runIdRef.current
          ) {
            return;
          }
          const index = queue.shift();
          if (index === undefined) return;

          const startByte = index * currentMeta.chunkSize;
          const endByte = Math.min(file.size, startByte + currentMeta.chunkSize);
          const chunk = file.slice(startByte, endByte);
          let attempt = 0;
          let reconnectCounted = false;
          const releaseReconnect = () => {
            if (!reconnectCounted) return;
            reconnectCounted = false;
            leaveReconnecting(runId);
          };

          while (true) {
            if (
              pausedRef.current ||
              cancelledRef.current ||
              failed ||
              runId !== runIdRef.current
            ) {
              releaseReconnect();
              return;
            }
            attempt += 1;
            const controller = new AbortController();
            controllersRef.current.add(controller);
            try {
              await sendChunkXhr(
                `/api/files/${currentMeta.id}/chunk?index=${index}`,
                chunk,
                controller,
              );
            } catch (chunkError) {
              if (
                pausedRef.current ||
                cancelledRef.current ||
                failed ||
                runId !== runIdRef.current
              ) {
                releaseReconnect();
                return;
              }
              if (
                chunkError instanceof HttpStatusError &&
                !isRetryableStatus(chunkError.status)
              ) {
                releaseReconnect();
                failed = chunkError;
                // Let workers waiting to retry exit immediately.
                wakeRetryWaiters();
                return;
              }
              // Transient failure: switch the card to "reconnecting" once and
              // retry this chunk automatically for as long as it takes.
              if (!reconnectCounted) {
                reconnectCounted = true;
                enterReconnecting(runId);
              }
              await waitForRetry(attempt);
              continue;
            } finally {
              controllersRef.current.delete(controller);
            }

            if (pausedRef.current || cancelledRef.current || runId !== runIdRef.current) {
              releaseReconnect();
              return;
            }
            releaseReconnect();
            if (!uploadedRef.current.has(index)) {
              uploadedRef.current.add(index);
              bytesRef.current = Math.min(
                file.size,
                bytesRef.current + (endByte - startByte),
              );
            }
            syncProgress();
            break;
          }
        }
      }

      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      if (cancelledRef.current || runId !== runIdRef.current) return;
      if (pausedRef.current) {
        changeStatus("paused");
        return;
      }
      if (failed) throw failed;
      if (uploadedRef.current.size !== currentMeta.totalChunks) {
        throw new Error("Some chunks are still missing. Press Resume to continue.");
      }

      phaseRef.current = "completing";
      changeStatus("completing");
      const completed = await requestComplete(runId, currentMeta.id);
      if (cancelledRef.current || runId !== runIdRef.current) return;
      completedRef.current = true;
      bytesRef.current = file.size;
      setUploadedBytes(file.size);
      setChunksDone(currentMeta.totalChunks);
      setSpeed(0);
      setEta(0);
      onComplete(completed);
    } catch (uploadError) {
      if (cancelledRef.current || runId !== runIdRef.current) return;
      if (uploadError instanceof UploadStoppedError) {
        // Paused or superseded; pause() already updated the visible state.
        return;
      }
      setError(errorMessage(uploadError, "Upload failed. Press Retry to continue."));
      changeStatus("error");
    }
  }

  // Keep the latest closures available to the mount-only effects below.
  useEffect(() => {
    startRef.current = start;
    disposeUploadRef.current = () => {
      cancelledRef.current = true;
      pausedRef.current = true;
      wakeRetryWaiters();
      controllersRef.current.forEach((controller) => controller.abort());
      controllersRef.current.clear();
      const activeMeta = metaRef.current;
      if (activeMeta && !completedRef.current) {
        // Discard an abandoned partial upload so it does not linger in storage.
        // The server ignores this for uploads that already completed, so a
        // lost completion response can never delete a finished file.
        void fetch(`/api/files/${activeMeta.id}?incompleteOnly=1`, {
          method: "DELETE",
          keepalive: true,
        }).catch(() => {});
      }
    };
  });

  useEffect(() => {
    function handleOnline() {
      wakeRetryWaiters();
    }
    function handleOffline() {
      // Abort in-flight requests right away so the card switches to the
      // retrying state instead of waiting for a socket timeout. The workers
      // treat these aborts as transient and keep retrying.
      controllersRef.current.forEach((controller) => controller.abort());
    }
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    // StrictMode mounts effects twice in development: defer disposal to a
    // macrotask so a quick remount cancels it instead of aborting the upload.
    if (disposeTimerRef.current !== null) {
      window.clearTimeout(disposeTimerRef.current);
      disposeTimerRef.current = null;
    }
    if (!startedRef.current) {
      startedRef.current = true;
      void startRef.current();
    }
    return () => {
      disposeTimerRef.current = window.setTimeout(() => {
        disposeTimerRef.current = null;
        disposeUploadRef.current();
      }, 0);
    };
  }, []);

  function pause() {
    if (statusRef.current !== "uploading" && statusRef.current !== "reconnecting") return;
    pausedRef.current = true;
    wakeRetryWaiters();
    controllersRef.current.forEach((controller) => controller.abort());
    changeStatus("paused");
    setSpeed(0);
    setEta(null);
  }

  function retire() {
    cancelledRef.current = true;
    pausedRef.current = true;
    wakeRetryWaiters();
    controllersRef.current.forEach((controller) => controller.abort());
    onDismiss();
  }

  const percent =
    file.size > 0 ? Math.min(100, Math.max(0, (uploadedBytes / file.size) * 100)) : 0;
  const statusText =
    status === "initializing"
      ? "Starting upload..."
      : status === "uploading"
        ? `Uploading ${Math.round(percent)}%`
        : status === "reconnecting"
          ? "Connection lost - retrying automatically..."
          : status === "paused"
            ? "Paused - resume any time"
            : status === "completing"
              ? "Finishing upload..."
              : "Upload stopped";

  return (
    <article className="upload-task" data-testid="upload-task" data-file-name={file.name}>
      <div className="upload-task-head">
        <span className="file-icon" aria-hidden="true">
          {status === "completing" || status === "initializing" ? (
            <Loader2 size={19} className="spin" />
          ) : status === "reconnecting" ? (
            <RefreshCw size={19} className="spin" />
          ) : (
            <Upload size={19} />
          )}
        </span>
        <div className="upload-task-text">
          <strong>{file.name}</strong>
          <small>
            {formatBytes(file.size)} · {statusText}
          </small>
        </div>
        <span className="upload-percent" data-testid="upload-percent">
          {Math.round(percent)}%
        </span>
      </div>

      <div
        className="upload-progress"
        role="progressbar"
        aria-label={`Uploading ${file.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
        data-testid="upload-progress"
        data-status={status}
      >
        <span style={{ width: `${percent}%` }} />
      </div>

      <div className="upload-stats">
        <span data-testid="upload-bytes">
          {formatBytes(uploadedBytes)} / {formatBytes(file.size)}
        </span>
        <span data-testid="upload-speed">
          {status === "uploading"
            ? formatSpeed(speed)
            : status === "reconnecting"
              ? "Reconnecting..."
              : status === "paused"
                ? "Paused"
                : status === "error"
                  ? "Stopped"
                  : status === "completing"
                    ? "Finishing..."
                    : "Starting..."}
        </span>
        <span data-testid="upload-eta">
          ETA{" "}
          {status === "uploading"
            ? formatEta(eta)
            : status === "reconnecting"
              ? "retrying"
              : status === "paused"
                ? "paused"
                : status === "error"
                  ? "-"
                  : status === "completing"
                    ? "..."
                    : "calculating"}
        </span>
        {meta && (
          <span data-testid="upload-chunks">
            {chunksDone}/{meta.totalChunks} chunks
          </span>
        )}
      </div>

      {meta && (
        <p
          className={`upload-expiry${meta.expiresAt ? "" : " upload-expiry-permanent"}`}
          data-testid="upload-expiry"
        >
          {meta.expiresAt ? (
            <>
              <Clock size={13} aria-hidden="true" />
              Large file · expires 3 days after upload
            </>
          ) : (
            <>
              <Check size={13} aria-hidden="true" />
              Permanent · 2GB or smaller
            </>
          )}
        </p>
      )}

      {status === "reconnecting" && (
        <p className="upload-reconnect" role="status" data-testid="upload-reconnecting">
          <RefreshCw size={14} className="spin" aria-hidden="true" />
          Network interrupted. Your upload will continue automatically when the
          connection returns.
        </p>
      )}

      {error && status === "error" && (
        <p className="form-error upload-error" role="alert" data-testid="upload-error">
          <AlertCircle size={15} aria-hidden="true" />
          {error}
        </p>
      )}

      <div className="upload-actions">
        {(status === "uploading" || status === "reconnecting") && (
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={pause}
            data-testid="upload-pause"
          >
            <Pause size={14} aria-hidden="true" />
            Pause
          </button>
        )}
        {status === "paused" && (
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() => void start()}
            data-testid="upload-resume"
          >
            <Play size={14} aria-hidden="true" />
            Resume
          </button>
        )}
        {status === "error" && (
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() => void start()}
            data-testid="upload-retry"
          >
            <Play size={14} aria-hidden="true" />
            Retry
          </button>
        )}
        {(status === "uploading" || status === "reconnecting" || status === "paused" || status === "error") && (
          <button
            type="button"
            className="btn btn-ghost btn-xs"
            onClick={retire}
            data-testid="upload-remove"
          >
            <X size={14} aria-hidden="true" />
            {status === "uploading" || status === "reconnecting" ? "Cancel" : "Remove"}
          </button>
        )}
      </div>
    </article>
  );
}

type FileTransfersValue = {
  files: StoredFile[];
  pending: PendingUpload[];
  addFiles: (incoming: File[]) => void;
  resumeFile: (target: StoredFile, picked: File) => Promise<void>;
  shareFile: (file: StoredFile) => Promise<void>;
  copyShareLink: (file: StoredFile) => Promise<void>;
  deleteFile: (file: StoredFile) => Promise<void>;
};

const FileTransfersContext = createContext<FileTransfersValue | null>(null);

export function useFileTransfers(): FileTransfersValue {
  const value = useContext(FileTransfersContext);
  if (!value) {
    throw new Error("useFileTransfers must be used inside FileTransfersProvider.");
  }
  return value;
}

export function FileTransfersProvider({
  initialFiles,
  children,
}: {
  initialFiles: StoredFile[];
  children: ReactNode;
}) {
  const { toast } = useToast();
  const [files, setFiles] = useState<StoredFile[]>(initialFiles);
  const [pending, setPending] = useState<PendingUpload[]>([]);

  const addFiles = useCallback(
    (incoming: File[]) => {
      const uploadable = incoming.filter((file) => file.size > 0);
      const skipped = incoming.length - uploadable.length;
      if (skipped > 0) {
        toast("Empty files can't be uploaded.", "error");
      }
      if (uploadable.length === 0) return;
      setPending((current) => [
        ...current,
        ...uploadable.map((file) => ({ key: uploadKey(file), file })),
      ]);
    },
    [toast],
  );

  const handleComplete = useCallback(
    (taskKey: string, uploaded: StoredFile) => {
      setFiles((current) => [uploaded, ...current.filter((file) => file.id !== uploaded.id)]);
      setPending((current) => current.filter((task) => task.key !== taskKey));
      toast(`Upload complete - ${uploaded.name}`, "success");
    },
    [toast],
  );

  const resumeFile = useCallback(
    async (target: StoredFile, picked: File) => {
      if (picked.name !== target.name || picked.size !== target.sizeBytes) {
        toast(
          `Choose the same file again to resume "${target.name}" (same name and size).`,
          "error",
        );
        return;
      }
      try {
        const response = await fetch(`/api/files/${target.id}`);
        const data = (await response.json().catch(() => ({}))) as {
          file?: StoredFile;
          uploadedChunks?: number[];
          error?: string;
        };
        if (!response.ok || !data.file) {
          throw new Error(data.error || "Couldn't resume that upload. Start it again.");
        }
        const activeFile = data.file;
        if (activeFile.status === "complete") {
          setFiles((current) =>
            current.map((entry) => (entry.id === activeFile.id ? activeFile : entry)),
          );
          toast("That upload is already complete.", "success");
          return;
        }
        const resume: ResumeSeed = {
          meta: {
            id: activeFile.id,
            chunkSize: activeFile.chunkSize,
            totalChunks: activeFile.totalChunks,
            expiresAt: activeFile.expiresAt,
          },
          uploadedChunks: data.uploadedChunks ?? [],
          uploadedBytes: activeFile.uploadedBytes,
        };
        // The task card now represents this server-side upload, so hide the
        // stale incomplete card while chunks are being sent.
        setFiles((current) => current.filter((entry) => entry.id !== activeFile.id));
        setPending((current) => [
          { key: uploadKey(picked), file: picked, resume },
          ...current,
        ]);
      } catch (error) {
        toast(errorMessage(error, "Couldn't resume that upload."), "error");
      }
    },
    [toast],
  );

  const shareFile = useCallback(
    async (file: StoredFile) => {
      try {
        const response = await fetch(`/api/files/${file.id}/share`, { method: "POST" });
        const data = (await response.json().catch(() => ({}))) as {
          shareToken?: string;
          sharePath?: string;
          error?: string;
        };
        if (!response.ok || !data.shareToken || !data.sharePath) {
          throw new Error(data.error || "Couldn't create a share link.");
        }
        const token = data.shareToken;
        setFiles((current) =>
          current.map((entry) =>
            entry.id === file.id ? { ...entry, shareToken: token } : entry,
          ),
        );
        try {
          await navigator.clipboard.writeText(`${window.location.origin}${data.sharePath}`);
          toast("Share link copied - anyone with it can download.", "success");
        } catch {
          toast("Share link ready - copy it from the file card.", "success");
        }
      } catch (error) {
        toast(errorMessage(error, "Couldn't create a share link."), "error");
      }
    },
    [toast],
  );

  const copyShareLink = useCallback(
    async (file: StoredFile) => {
      if (!file.shareToken) return;
      const url = `${window.location.origin}/share/${file.shareToken}`;
      try {
        await navigator.clipboard.writeText(url);
        toast("Share link copied.", "success");
      } catch {
        toast("Select and copy the link from the file card.", "success");
      }
    },
    [toast],
  );

  const deleteFile = useCallback(
    async (file: StoredFile) => {
      if (!window.confirm(`Delete "${file.name}"? This cannot be undone.`)) return;
      try {
        const response = await fetch(`/api/files/${file.id}`, { method: "DELETE" });
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        if (!response.ok) throw new Error(data.error || "Couldn't delete that file.");
        setFiles((current) => current.filter((entry) => entry.id !== file.id));
        toast("File deleted.", "success");
      } catch (error) {
        toast(errorMessage(error, "Couldn't delete that file."), "error");
      }
    },
    [toast],
  );

  // Contract: full page navigation can't keep browser memory alive, so ask
  // before leaving while an upload is still running. In-app navigation never
  // unmounts this provider, so uploads continue in the background dock.
  const hasActiveUploads = pending.length > 0;
  useEffect(() => {
    if (!hasActiveUploads) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [hasActiveUploads]);

  const value = useMemo(
    () => ({
      files,
      pending,
      addFiles,
      resumeFile,
      shareFile,
      copyShareLink,
      deleteFile,
    }),
    [files, pending, addFiles, resumeFile, shareFile, copyShareLink, deleteFile],
  );

  return (
    <FileTransfersContext.Provider value={value}>
      {children}
      {pending.length > 0 && (
        <aside className="upload-dock" data-testid="upload-dock" aria-label="Active uploads">
          <div className="upload-dock-head">
            <strong>Uploads</strong>
            <span>{pending.length} active</span>
          </div>
          <div className="upload-queue" aria-live="polite">
            {pending.map((task) => (
              <UploadTaskCard
                key={task.key}
                file={task.file}
                resume={task.resume}
                onComplete={(uploaded) => handleComplete(task.key, uploaded)}
                onDismiss={() =>
                  setPending((current) =>
                    current.filter((entry) => entry.key !== task.key),
                  )
                }
              />
            ))}
          </div>
        </aside>
      )}
    </FileTransfersContext.Provider>
  );
}
