"use client";

import { Bookmark, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/Toast";
import { buildBookmarklet } from "@/lib/share";

/**
 * Drag-and-drop bookmarklet for quickly saving the active webpage or video.
 * The href is built in the browser so it always targets the current origin.
 */
export function BookmarkletCard() {
  const { toast } = useToast();
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [code, setCode] = useState("");

  useEffect(() => {
    const bookmarklet = buildBookmarklet(window.location.origin);
    setCode(bookmarklet);
    linkRef.current?.setAttribute("href", bookmarklet);
  }, []);

  async function copyCode() {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast("Bookmarklet code copied.", "success");
    } catch {
      toast("Drag the button to your bookmarks bar instead.", "error");
    }
  }

  return (
    <section className="panel bookmarklet-panel" data-testid="bookmarklet-panel">
      <div className="bookmarklet-copy">
        <h2>Quick save</h2>
        <div className="bookmarklet-actions">
          <a
            ref={linkRef}
            href="#bookmarklet"
            className="bookmarklet-drag"
            draggable
            data-testid="bookmarklet-link"
            onClick={(event) => {
              event.preventDefault();
              toast("Drag this button to your bookmarks bar to install it.", "success");
            }}
          >
            <Bookmark size={16} aria-hidden="true" />
            Save to SaveLink
          </a>
          <button
            type="button"
            className="btn btn-secondary btn-xs"
            onClick={() => void copyCode()}
            data-testid="bookmarklet-copy"
          >
            <Copy size={13} aria-hidden="true" />
            Copy code
          </button>
        </div>
        <p className="bookmarklet-hint">Drag to bookmarks bar.</p>
      </div>
    </section>
  );
}
