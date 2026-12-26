"use client";

import Link from "next/link";
import {
  AtSign,
  Briefcase,
  Camera,
  Globe,
  Headphones,
  MessageCircle,
  Music2,
  Play,
  SquarePlay,
  ThumbsUp,
} from "lucide-react";
import { useState } from "react";
import {
  formatDate,
  formatPlatform,
  kindLabel,
  platformTone,
  statusLabel,
  statusTone,
} from "@/lib/format";
import type { Item, Platform } from "@/lib/types";

export function PlatformGlyph({ platform, size = 18 }: { platform: Platform; size?: number }) {
  const props = { size, "aria-hidden": true as const };
  switch (platform) {
    case "youtube":
      return <SquarePlay {...props} />;
    case "tiktok":
      return <Music2 {...props} />;
    case "instagram":
      return <Camera {...props} />;
    case "facebook":
      return <ThumbsUp {...props} />;
    case "x":
      return <AtSign {...props} />;
    case "linkedin":
      return <Briefcase {...props} />;
    case "reddit":
      return <MessageCircle {...props} />;
    case "spotify":
      return <Headphones {...props} />;
    default:
      return <Globe {...props} />;
  }
}

export function ItemCard({
  item,
  onTagClick,
}: {
  item: Item;
  onTagClick?: (tag: string) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const showImage = Boolean(item.thumbnailUrl) && !imageFailed;
  const tags = item.keywords.slice(0, 4);
  const extraTags = Math.max(0, item.keywords.length - tags.length);
  const snippet =
    item.summary ||
    item.summaryEn ||
    (item.status === "needs_transcript"
      ? "No captions found yet. Open this link to paste a transcript or upload audio."
      : item.status === "failed"
        ? "We couldn't read this link automatically. Open it to retry or add a note."
        : item.status === "partial" && item.statusMessage
          ? item.statusMessage
          : "No summary yet.");

  return (
    <article className="item-card" data-testid="item-card">
      <Link href={`/app/item/${item.id}`} className="item-card-main">
        <div className={`item-thumb${showImage ? " has-image" : ""}`}>
          {showImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.thumbnailUrl ?? ""}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
            />
          )}
          {!showImage && (
            <div className={`thumb-fallback ${platformTone(item.platform)}`}>
              <PlatformGlyph platform={item.platform} size={38} />
            </div>
          )}
          <span className={`platform-pill ${platformTone(item.platform)}`}>
            <PlatformGlyph platform={item.platform} size={13} />
            {formatPlatform(item.platform)}
          </span>
          {item.kind === "video" && (
            <span className="play-badge" aria-hidden="true">
              <Play size={18} fill="currentColor" />
            </span>
          )}
          {item.status !== "ready" && (
            <span className={`status-pill ${statusTone(item.status)}`}>
              {statusLabel(item.status)}
            </span>
          )}
        </div>

        <div className="item-card-body">
          <p className="item-overline">
            <span className="item-overline-text">
              {kindLabel(item.kind)} ·{" "}
              {item.groupName
                ? `in ${item.groupName}`
                : item.canEdit
                  ? "Just me"
                  : `by ${item.addedByName}`}
            </span>
            <span
              className="item-permanent-pill"
              data-testid="item-permanent"
              title="Saved links and videos are kept permanently"
            >
              Permanent
            </span>
          </p>
          <h3 className="item-title">{item.title}</h3>
          <p className="item-snippet">{snippet}</p>
        </div>
      </Link>

      <div className="item-card-foot">
        {tags.length > 0 && (
          <div className="tag-row">
            {tags.map((tag) =>
              onTagClick ? (
                <button
                  key={tag}
                  type="button"
                  className="tag-chip tag-chip-button"
                  onClick={() => onTagClick(tag)}
                >
                  {tag}
                </button>
              ) : (
                <span key={tag} className="tag-chip">
                  {tag}
                </span>
              ),
            )}
            {extraTags > 0 && <span className="tag-more">+{extraTags}</span>}
          </div>
        )}
        <div className="item-meta">
          <span>{item.creator || item.addedByName}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time>
        </div>
      </div>
    </article>
  );
}
