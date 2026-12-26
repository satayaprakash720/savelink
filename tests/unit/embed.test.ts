import { describe, expect, it } from "vitest";
import {
  getFacebookEmbedUrl,
  getInstagramEmbedUrl,
  getTikTokEmbedUrl,
  getVideoEmbed,
  getXEmbedUrl,
  getYouTubeEmbedUrl,
  getYouTubeVideoId,
  isDirectVideoUrl,
} from "@/lib/embed";

describe("video embed URL builders", () => {
  it("handles YouTube watch, share, shorts and live URLs", () => {
    expect(getYouTubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(getYouTubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=12")).toBe("dQw4w9WgXcQ");
    expect(getYouTubeVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(getYouTubeVideoId("https://www.youtube.com/live/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(getYouTubeVideoId("https://www.youtube.com/watch?v=short")).toBeNull();
    expect(getYouTubeEmbedUrl("https://example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(getYouTubeEmbedUrl("https://youtu.be/dQw4w9WgXcQ")).toContain(
      "youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
  });

  it("builds TikTok embeds from full video URLs only", () => {
    expect(getTikTokEmbedUrl("https://www.tiktok.com/@chef/video/7312345678901234567?is_from_webapp=1")).toBe(
      "https://www.tiktok.com/embed/v2/7312345678901234567",
    );
    expect(getTikTokEmbedUrl("https://www.tiktok.com/embed/v2/7312345678901234567")).toBe(
      "https://www.tiktok.com/embed/v2/7312345678901234567",
    );
    expect(getTikTokEmbedUrl("https://vm.tiktok.com/ZMabcdef/")).toBeNull();
    expect(getTikTokEmbedUrl("https://example.com/@chef/video/7312345678901234567")).toBeNull();
  });

  it("normalizes Instagram posts, reels and TV links", () => {
    expect(getInstagramEmbedUrl("https://www.instagram.com/p/CxYz12345/?igsh=abc")).toBe(
      "https://www.instagram.com/p/CxYz12345/embed/",
    );
    expect(getInstagramEmbedUrl("https://www.instagram.com/reel/CxYz12345/")).toBe(
      "https://www.instagram.com/reel/CxYz12345/embed/",
    );
    expect(getInstagramEmbedUrl("https://www.instagram.com/reels/CxYz12345/")).toBe(
      "https://www.instagram.com/reel/CxYz12345/embed/",
    );
    expect(getInstagramEmbedUrl("https://www.instagram.com/tv/CxYz12345/")).toBe(
      "https://www.instagram.com/tv/CxYz12345/embed/",
    );
    expect(getInstagramEmbedUrl("https://www.instagram.com/someprofile/")).toBeNull();
  });

  it("builds Facebook video embeds and ignores plain profile links", () => {
    expect(getFacebookEmbedUrl("https://www.facebook.com/watch/?v=1234567890", "video")).toBe(
      `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
        "https://www.facebook.com/watch/?v=1234567890",
      )}&show_text=false&autoplay=false`,
    );
    expect(getFacebookEmbedUrl("https://fb.watch/abcDEF123/")).toContain(
      "facebook.com/plugins/video.php?href=",
    );
    expect(getFacebookEmbedUrl("https://www.facebook.com/watch/?v=1234567890", "article")).toContain(
      "plugins/video.php",
    );
    expect(getFacebookEmbedUrl("https://www.facebook.com/some.profile", "article")).toBeNull();
  });

  it("embeds X status posts only for video items", () => {
    expect(getXEmbedUrl("https://x.com/creator/status/1234567890123456789", "video")).toBe(
      "https://platform.twitter.com/embed/Tweet.html?id=1234567890123456789&dnt=true",
    );
    expect(getXEmbedUrl("https://twitter.com/i/web/status/1234567890", "video")).toContain(
      "id=1234567890",
    );
    expect(getXEmbedUrl("https://x.com/creator/status/1234567890123456789", "article")).toBeNull();
  });

  it("selects the right in-page player and frame shape per platform", () => {
    expect(getVideoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube", "video")).toEqual({
      url: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&playsinline=1",
      provider: "youtube",
      aspect: "landscape",
    });
    expect(getVideoEmbed("https://www.youtube.com/shorts/dQw4w9WgXcQ", "youtube", "video")?.aspect).toBe(
      "portrait",
    );
    expect(
      getVideoEmbed("https://www.tiktok.com/@chef/video/7312345678901234567", "tiktok", "video"),
    ).toMatchObject({ provider: "tiktok", aspect: "portrait" });
    expect(
      getVideoEmbed("https://www.instagram.com/p/CxYz12345/", "instagram", "video"),
    ).toMatchObject({ provider: "instagram", aspect: "post" });
    expect(
      getVideoEmbed("https://www.instagram.com/reel/CxYz12345/", "instagram", "video"),
    ).toMatchObject({ provider: "instagram", aspect: "portrait" });
    expect(
      getVideoEmbed("https://www.facebook.com/watch/?v=1234567890", "facebook", "video"),
    ).toMatchObject({ provider: "facebook", aspect: "landscape" });
    expect(
      getVideoEmbed("https://x.com/creator/status/1234567890123456789", "x", "video"),
    ).toMatchObject({ provider: "x", aspect: "post" });

    // Unsupported or ambiguous links fall back to the cover instead of a broken iframe.
    expect(getVideoEmbed("https://example.com/video", "website", "video")).toBeNull();
    expect(getVideoEmbed("https://x.com/creator/status/1234567890123456789", "x", "article")).toBeNull();
    expect(getVideoEmbed("https://www.tiktok.com/@chef", "tiktok", "video")).toBeNull();
  });

  it("detects direct media files for the native video player", () => {
    expect(isDirectVideoUrl("https://cdn.example.com/clip.mp4?token=1")).toBe(true);
    expect(isDirectVideoUrl("https://cdn.example.com/clip.webm")).toBe(true);
    expect(isDirectVideoUrl("https://cdn.example.com/clip.mp3")).toBe(false);
    expect(isDirectVideoUrl("not a url")).toBe(false);
  });
});
