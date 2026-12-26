export function safeNextPath(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return null;
  }
  return trimmed.slice(0, 2000);
}

/**
 * Builds a draggable bookmarklet that opens SaveLink's quick-save page with
 * the current tab's URL and title, saving it in one click.
 */
export function buildBookmarklet(origin: string): string {
  const safeOrigin = origin.replace(/\/+$/, "").replace(/[^a-zA-Z0-9:./-]/g, "");
  return `javascript:(function(){window.open('${safeOrigin}/save?autosave=1&url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title),'_blank','noopener');})();`;
}

export function parseTagInput(value: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of value.split(/[,;\n]+/)) {
    const tag = raw
      .trim()
      .replace(/^#+/, "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 12) break;
  }
  return tags;
}

/**
 * Extracts the first URL from a PWA share-target payload. Shared text usually
 * looks like "Great video https://..." or the URL arrives in its own field.
 */
export function extractSharedUrl(params: {
  url?: string | null;
  text?: string | null;
  title?: string | null;
}): string {
  const values = [params.url, params.text, params.title];
  for (const raw of values) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/https?:\/\/[^\s<>"']+/i);
    if (match) {
      return match[0].replace(/[.,;:!?)]+$/g, "").slice(0, 2000);
    }
  }

  // Some apps share a bare domain/path without a scheme.
  for (const raw of values) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (/\s/.test(trimmed)) continue;
    if (/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/.*)?$/i.test(trimmed)) {
      return `https://${trimmed.replace(/^https?:\/\//i, "")}`.slice(0, 2000);
    }
  }
  return "";
}
