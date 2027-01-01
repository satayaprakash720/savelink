import { describe, expect, it } from "vitest";
import { parsePlayerResponseFromHtml } from "@/lib/extract/youtube";

describe("youtube player response parsing", () => {
  it("reads video details and caption tracks from a watch page", () => {
    const player = {
      videoDetails: {
        title: "Sample video",
        author: "Sample channel",
        shortDescription: "Line one {not json} line two",
      },
      captions: {
        playerCaptionsTracklistRenderer: {
          captionTracks: [
            {
              baseUrl: "https://www.youtube.com/api/timedtext?v=abc&lang=en",
              languageCode: "en",
            },
          ],
        },
      },
    };
    const html = `<html><script>var ytInitialPlayerResponse = ${JSON.stringify(player)};var meta = {};</script></html>`;
    const parsed = parsePlayerResponseFromHtml(html);
    expect(parsed?.videoDetails?.title).toBe("Sample video");
    expect(parsed?.videoDetails?.author).toBe("Sample channel");
    expect(parsed?.videoDetails?.shortDescription).toBe("Line one {not json} line two");
    expect(parsed?.captions?.playerCaptionsTracklistRenderer?.captionTracks).toHaveLength(1);
  });

  it("returns null when the page has no player response", () => {
    expect(parsePlayerResponseFromHtml("<html><body>No player here</body></html>")).toBeNull();
    expect(parsePlayerResponseFromHtml("var ytInitialPlayerResponse = {broken")).toBeNull();
  });
});
