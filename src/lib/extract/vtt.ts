/**
 * Converts WebVTT captions into clean plain text. Cue identifiers, timing
 * lines, tags and consecutive duplicate lines are removed.
 */
export function parseVtt(vtt: string): string {
  const cleaned = vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const blocks = cleaned.split(/\n{2,}/);
  const lines: string[] = [];

  for (const block of blocks) {
    const rawLines = block.split("\n").map((line) => line.trim());
    if (!rawLines.length) continue;
    if (/^WEBVTT/i.test(rawLines[0])) continue;
    if (/^(NOTE|STYLE|REGION)(\s|$)/i.test(rawLines[0])) continue;

    // Everything before and including the first timing line is the cue
    // identifier / settings; only the lines after it are spoken text.
    const timingIndex = rawLines.findIndex((line) => line.includes("-->"));
    if (timingIndex < 0) continue;

    for (const line of rawLines.slice(timingIndex + 1)) {
      if (!line) continue;
      const text = decodeEntities(
        line
          .replace(/<[^>]+>/g, "")
          .replace(/\{\\[^}]*\}/g, "")
          .trim(),
      );
      if (!text) continue;
      if (lines.length && lines[lines.length - 1].toLowerCase() === text.toLowerCase()) continue;
      lines.push(text);
    }
  }

  return lines.join(" ").replace(/\s+/g, " ").trim();
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const parsed = Number(code);
      return Number.isFinite(parsed) && parsed > 0 && parsed < 0x110000 ? String.fromCodePoint(parsed) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => {
      const parsed = parseInt(code, 16);
      return Number.isFinite(parsed) && parsed > 0 && parsed < 0x110000 ? String.fromCodePoint(parsed) : " ";
    });
}
