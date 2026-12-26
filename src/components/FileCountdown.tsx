"use client";

import { Check, Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/file-policy";

/**
 * Live countdown for large files. Ticks every second after hydration; the
 * first render stays deterministic relative to the expiry timestamp.
 */
export function FileCountdown({ expiresAt }: { expiresAt: string }) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  // Before hydration, show a neutral placeholder instead of guessing the
  // remaining time (which would flash "Expired" on every server render).
  const label = now === null ? null : formatCountdown(expiresAt, now);
  const expired = label === "Expired";
  return (
    <span
      className={`file-expiry${
        label === null ? " expiry-large" : expired ? " is-expired" : " expiry-large"
      }`}
      data-testid="file-countdown"
      data-expires-at={expiresAt}
    >
      <Clock size={13} aria-hidden="true" />
      {label === null
        ? "Auto-deletes 3 days after upload"
        : expired
          ? "Expired · removing soon"
          : `Auto-deletes in ${label}`}
    </span>
  );
}

/** Permanent badge for files <= 2GB and saved links/videos. */
export function PermanentBadge({
  testId = "file-permanent",
  label = "Permanent",
}: {
  testId?: string;
  label?: string;
}) {
  return (
    <span className="file-expiry expiry-permanent" data-testid={testId}>
      <Check size={13} aria-hidden="true" />
      {label}
    </span>
  );
}
