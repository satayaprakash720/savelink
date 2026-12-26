import type { ItemStatus, Platform } from "@/lib/types";

export const PLATFORM_LABELS: Record<Platform, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
  linkedin: "LinkedIn",
  reddit: "Reddit",
  spotify: "Spotify",
  website: "Web",
};

export function formatPlatform(platform: Platform): string {
  return PLATFORM_LABELS[platform] ?? "Web";
}

export function platformTone(platform: Platform): string {
  switch (platform) {
    case "youtube":
      return "tone-red";
    case "tiktok":
      return "tone-ink";
    case "instagram":
      return "tone-pink";
    case "facebook":
      return "tone-blue";
    case "x":
      return "tone-ink";
    case "linkedin":
      return "tone-blue";
    case "reddit":
      return "tone-red";
    case "spotify":
      return "tone-green";
    default:
      return "tone-green";
  }
}

export function kindLabel(kind: string): string {
  if (kind === "video") return "Video";
  if (kind === "article") return "Article";
  return "Web page";
}

export function statusLabel(status: ItemStatus): string {
  switch (status) {
    case "ready":
      return "Summary ready";
    case "partial":
      return "Basic summary";
    case "needs_transcript":
      return "Needs transcript";
    case "failed":
      return "Couldn't read page";
    default:
      return "Processing";
  }
}

export function statusTone(status: ItemStatus): string {
  switch (status) {
    case "ready":
      return "status-ready";
    case "partial":
      return "status-partial";
    case "needs_transcript":
      return "status-needs";
    case "failed":
      return "status-failed";
    default:
      return "status-partial";
  }
}

export function transcriptSourceLabel(source: string | null): string {
  switch (source) {
    case "captions":
      return "Video captions";
    case "subtitle":
      return "Video subtitles";
    case "page":
      return "Page text";
    case "manual":
      return "Pasted transcript";
    case "audio":
      return "Audio transcription";
    default:
      return "Source text";
  }
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatInviteCode(code: string): string {
  const clean = code.replace(/[^A-Z0-9]/gi, "").toUpperCase();
  if (clean.length !== 8) return clean;
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

const AVATAR_TONES = ["lime", "coral", "sky", "gold", "lavender", "mint"];

export function avatarTone(seed: string): string {
  let total = 0;
  for (let i = 0; i < seed.length; i += 1) total = (total + seed.charCodeAt(i) * (i + 1)) % 9973;
  return AVATAR_TONES[total % AVATAR_TONES.length];
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
