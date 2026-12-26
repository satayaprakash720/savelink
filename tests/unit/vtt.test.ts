import { describe, expect, it } from "vitest";
import { parseVtt } from "@/lib/extract/vtt";

describe("parseVtt", () => {
  it("converts captions into clean plain text", () => {
    const vtt = `WEBVTT

NOTE this is a comment

1
00:00:00.000 --> 00:00:02.000
Hello <b>everyone</b> &amp; welcome

2
00:00:02.000 --> 00:00:04.500
Hello everyone &amp; welcome

3
00:00:04.500 --> 00:00:07.000
Today we learn about <c.color>focus</c> &lt;habits&gt;.

4
00:00:07.000 --> 00:00:09.000
It&#39;s simpler than you think.`;
    expect(parseVtt(vtt)).toBe(
      "Hello everyone & welcome Today we learn about focus <habits>. It's simpler than you think.",
    );
  });

  it("removes timing lines, cue ids, styling blocks and voice tags", () => {
    const vtt = `\uFEFFWEBVTT - Lesson

STYLE
::cue { color: yellow }

cue-one
00:00:01.000 --> 00:00:03.500 align:start position:0%
<v Instructor>First line with <00:00:02.000>timing tags</v>

00:00:03.500 --> 00:00:05.000
Second line`;
    expect(parseVtt(vtt)).toBe("First line with timing tags Second line");
  });

  it("returns an empty string for blank input", () => {
    expect(parseVtt("")).toBe("");
  });
});
