import { describe, expect, it } from "vitest";
import { analyzeExtracted } from "@/lib/analysis";
import {
  cleanLinkedInDescription,
  cleanLinkedInTitle,
  collectJsonLdNodes,
  extractLinkedIn,
  extractReddit,
  extractSpotify,
  parseLinkedInHtml,
  parseRedditOEmbed,
  parseRedditPage,
  parseSpotifyOEmbed,
  spotifyContentKind,
} from "@/lib/extract/apps";
import {
  BROWSER_USER_AGENT,
  CRAWLER_USER_AGENT,
  type FetchTextOptions,
  type FetchTextResult,
} from "@/lib/extract/fetch";

type PageCall = { url: string; options?: FetchTextOptions };
type FetchPageMock = (url: string, options?: FetchTextOptions) => Promise<FetchTextResult>;
type FetchJsonMock = <T = unknown>(
  url: string,
  options?: FetchTextOptions,
) => Promise<{ data: T; finalUrl: string }>;

function pageMock(text: string, finalUrl: string, calls?: PageCall[]): FetchPageMock {
  return async (url, options) => {
    calls?.push({ url, options });
    return { text, finalUrl, contentType: "text/html", status: 200 };
  };
}

function jsonMock(payload: unknown, calls?: PageCall[]): FetchJsonMock {
  return async <T = unknown>(url: string, options?: FetchTextOptions) => {
    calls?.push({ url, options });
    return { data: payload as T, finalUrl: url };
  };
}

function failingJson(message: string): FetchJsonMock {
  return async () => {
    throw new Error(message);
  };
}

const LINKEDIN_POST_URL =
  "https://www.linkedin.com/posts/microsoft_december-2026-a-helping-hand-activity-7539373865462857728-mQ0N";
const LINKEDIN_ARTICLE_URL =
  "https://www.linkedin.com/pulse/december-2026-helping-hand-microsoft-sjdne";

const LINKEDIN_BODY =
  "This season at Microsoft, we're celebrating those who lend a helping hand. " +
  "We kick off this edition by honoring 25 nonprofits. " +
  "Recipients are using AI to expand food access, improve learning and support healthier communities across the country.";

const LINKEDIN_COVER =
  "https://media.licdn.com/dms/image/v2/D4E12AQFmDRx3OZYweA/article-cover_image-shrink.jpg";

const LINKEDIN_POST_HTML = `<!doctype html><html lang="en"><head>
<title>December 2026: A helping hand | Microsoft | 66 comments</title>
<meta property="og:title" content="December 2026: A helping hand | Microsoft | 66 comments">
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
  {"@type":"Organization","name":"LinkedIn"},
  {"@type":"SocialMediaPosting","headline":"December 2026: A helping hand","text":"${LINKEDIN_BODY}",
   "articleBody":"${LINKEDIN_BODY} To view or add a comment, sign in",
   "author":{"@type":"Organization","name":"Microsoft"},"image":"${LINKEDIN_COVER}"}
]}
</script></head><body><div class="feed">Microsoft's Post More from this author</div></body></html>`;

const LINKEDIN_LONG_BODY = [
  "Fire gave early humans a way to turn fuel into useful work, and the same idea now shapes how companies think about artificial intelligence.",
  "Modern models consume enormous amounts of electricity, so every useful answer has to be weighed against its real cost in data centers.",
  "The next wave of cyber defense will depend on models that can reason about unfamiliar code and explain their findings to a human reviewer.",
  "That shift changes the economics of security: spending on prevention and continuous verification may matter more than buying another dashboard.",
  "For builders, the practical lesson is to measure each workload carefully and keep a human in the loop before autonomous agents take action.",
  "The teams that win will treat model safety, energy use and clear accountability as product features rather than afterthoughts.",
].join(" ");

const LINKEDIN_ARTICLE_HTML = `<!doctype html><html lang="en"><head>
<title>Satya Nadella on LinkedIn</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"NewsArticle",
 "headline":"The asymmetry of fire and new physics of cyber",
 "articleBody":"${LINKEDIN_LONG_BODY} More articles by Satya Nadella",
 "author":[{"@type":"Person","name":"Satya Nadella"},{"@type":"Person","name":"Microsoft"}],
 "image":{"@type":"ImageObject","url":"https://media.licdn.com/dms/image/v2/cover.jpg"}}
</script></head><body></body></html>`;

const LINKEDIN_PREVIEW_HTML = `<!doctype html><html><head>
<title>Why focus matters | Jane Doe posted on the topic | LinkedIn</title>
<meta property="og:description" content="A short public preview from a LinkedIn post.">
</head><body><main><p>Too short to read.</p></main></body></html>`;

const LINKEDIN_BLOCKED_HTML = `<!doctype html><html><head>
<title>LinkedIn</title><meta property="og:title" content="LinkedIn">
</head><body><main><p>Sign in to view this post and join the conversation.</p></main></body></html>`;

const LINKEDIN_COMPANY_URL = "https://www.linkedin.com/company/microsoft";
const LINKEDIN_COMPANY_HTML = `<!doctype html><html lang="en"><head>
<title>Microsoft | LinkedIn</title>
<meta property="og:title" content="Microsoft | LinkedIn">
<meta property="og:description" content="Microsoft | 29,793,202 followers on LinkedIn. Every company has a mission. What's ours? To empower every person and every organization to achieve more.">
<meta property="og:image" content="https://media.licdn.com/dms/image/v2/company-logo.jpg">
<script type="application/ld+json">
[
  {"@type":"SocialMediaPosting","headline":"December 2026: A helping hand","text":"A featured post that should not become the company page title.",
   "author":{"@type":"Organization","name":"Microsoft"},"articleBody":"${LINKEDIN_BODY}"},
  {"@type":"Organization","name":"Microsoft","url":"https://www.linkedin.com/company/microsoft",
   "description":"Every company has a mission. What's ours? To empower every person and every organization to achieve more. We believe technology can and should be a force for good."}
]
</script></head><body><main><p>Microsoft Software Development Redmond, Washington 29,793,207 followers</p></main></body></html>`;

const LINKEDIN_PROFILE_URL = "https://www.linkedin.com/in/williamhgates";
const LINKEDIN_PROFILE_HTML = `<!doctype html><html lang="en"><head>
<title>Bill Gates - Chair, Gates Foundation and Founder, Breakthrough Energy | LinkedIn</title>
<meta property="og:title" content="Bill Gates - Chair, Gates Foundation and Founder, Breakthrough Energy | LinkedIn">
<meta property="og:description" content="Chair, Gates Foundation and Founder, Breakthrough Energy · Chair of the Gates Foundation. Founder of Breakthrough Energy. Co-founder of Microsoft. Voracious reader.">
<meta property="og:image" content="https://media.licdn.com/dms/image/v2/profile-photo.jpg">
<script type="application/ld+json">
[
  {"@type":"Article","headline":"My end-of-year book list","author":{"@type":"Person","name":"Bill Gates"}},
  {"@type":"DiscussionForumPosting","text":"This year, I've been thinking a lot about what makes us human and the books that shaped my thinking over the last twelve months.",
   "author":{"@type":"Person","name":"Bill Gates"}},
  {"@type":"Person","name":"Bill Gates","url":"https://www.linkedin.com/in/williamhgates",
   "description":"Chair of the Gates Foundation. Founder of Breakthrough Energy. Co-founder of Microsoft."}
]
</script></head><body><main><p>Chair, Gates Foundation and Founder, Breakthrough Energy Seattle, Washington</p></main></body></html>`;

const SPOTIFY_TRACK_URL = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT";
const REDDIT_URL =
  "https://www.reddit.com/r/programming/comments/1ysxb95/osssecurity_backdoor_in_upstream_anacron_debian/";
const REDDIT_CHALLENGE_HTML =
  "<!doctype html><html><head><title>Reddit</title></head><body><p>Please verify you are a human.</p></body></html>";
const REDDIT_PAGE_HTML = `<!doctype html><html lang="en"><head>
<meta property="og:title" content="How do I stay focused while studying?">
<meta name="author" content="u/Carol">
<meta name="description" content="Students share a simple study routine.">
</head><body><article>
<p>I usually put my phone in another room and write down the one task I want to finish before I open my laptop for a study session.</p>
<p>Then I set a timer for forty five minutes and take a short walk during the break so I do not lose momentum in the afternoon.</p>
</article></body></html>`;
const REDDIT_CRAWLER_HTML = `<!doctype html><html lang="en"><head>
<meta property="og:title" content="From the programming community on Reddit: [oss-security] backdoor in upstream anacron [Debian] since Dec 2025">
<meta property="og:description" content="Posted by Mrucux7 - 176 votes and 20 comments">
</head><body><article>
<p>Your user agent facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php) has been identified as a social crawler. If this is not the case, please submit a bug report so the team can look into what happened when your client requested this page.</p>
</article></body></html>`;

describe("LinkedIn parsing", () => {
  it("cleans noisy LinkedIn titles and pulls the author from posted-on-topic titles", () => {
    expect(cleanLinkedInTitle("Why focus matters | Jane Doe posted on the topic | LinkedIn")).toEqual({
      title: "Why focus matters",
      creator: "Jane Doe",
    });
    expect(cleanLinkedInTitle("Deep Work Tips | 66 comments")).toEqual({
      title: "Deep Work Tips",
      creator: null,
    });
    expect(cleanLinkedInTitle("A newsletter · LinkedIn")).toEqual({
      title: "A newsletter",
      creator: null,
    });
  });

  it("flattens JSON-LD graphs, arrays and skips malformed blocks", () => {
    const nodes = collectJsonLdNodes(`
      <script type="application/ld+json">{"@graph":[{"@type":"Organization","name":"A"},{"@type":"Article"}]}</script>
      <script type="application/ld+json">{broken json</script>
      <script type="application/ld+json">[{"@type":"Person"},{"@type":"Thing"}]</script>
    `);
    expect(
      nodes.filter((node) => typeof node["@type"] === "string").map((node) => node["@type"]),
    ).toEqual(["Organization", "Article", "Person", "Thing"]);
  });

  it("reads a LinkedIn post from JSON-LD with clean title, author, cover and trimmed body", () => {
    const parsed = parseLinkedInHtml(LINKEDIN_POST_HTML, LINKEDIN_POST_URL);
    expect(parsed.title).toBe("December 2026: A helping hand");
    expect(parsed.creator).toBe("Microsoft");
    expect(parsed.description).toBe(LINKEDIN_BODY.slice(0, 400));
    expect(parsed.thumbnailUrl).toBe(LINKEDIN_COVER);
    expect(parsed.contentText).toBe(LINKEDIN_BODY);
    expect(parsed.kind).toBe("page");
    expect(parsed.postType).toBe("post");
    expect(parsed.metadataFound).toBe(true);
  });

  it("classifies long LinkedIn Pulse articles as articles and strips trailing page chatter", () => {
    const parsed = parseLinkedInHtml(LINKEDIN_ARTICLE_HTML, LINKEDIN_ARTICLE_URL);
    expect(parsed.title).toBe("The asymmetry of fire and new physics of cyber");
    expect(parsed.creator).toBe("Satya Nadella");
    expect(parsed.contentText).toBe(LINKEDIN_LONG_BODY);
    expect(parsed.description).toBe(LINKEDIN_LONG_BODY.slice(0, 400));
    expect(parsed.thumbnailUrl).toBe("https://media.licdn.com/dms/image/v2/cover.jpg");
    expect(parsed.kind).toBe("article");
    expect(parsed.postType).toBe("article");
    expect(parsed.metadataFound).toBe(true);
  });

  it("drops LinkedIn's placeholder thumbnail so the card falls back to the logo", () => {
    const html = LINKEDIN_POST_HTML.replace(
      LINKEDIN_COVER,
      "https://static.licdn.com/aero-v1/sc/h/placeholder-asset",
    );
    expect(parseLinkedInHtml(html, LINKEDIN_POST_URL).thumbnailUrl).toBeNull();
  });

  it("falls back to meta titles and descriptions when JSON-LD is missing", () => {
    const parsed = parseLinkedInHtml(LINKEDIN_PREVIEW_HTML, LINKEDIN_POST_URL);
    expect(parsed.title).toBe("Why focus matters");
    expect(parsed.creator).toBe("Jane Doe");
    expect(parsed.description).toBe("A short public preview from a LinkedIn post.");
    expect(parsed.contentText).toBeNull();
    expect(parsed.metadataFound).toBe(true);
  });

  it("does not trust login walls or generic LinkedIn titles", () => {
    const parsed = parseLinkedInHtml(LINKEDIN_BLOCKED_HTML, LINKEDIN_POST_URL);
    expect(parsed.title).toBe("LinkedIn post");
    expect(parsed.creator).toBeNull();
    expect(parsed.description).toBeNull();
    expect(parsed.thumbnailUrl).toBeNull();
    expect(parsed.contentText).toBeNull();
    expect(parsed.metadataFound).toBe(false);
  });

  it("never keeps long login-wall text as readable content", () => {
    const longWallText =
      "This post is only available to signed-in members of the LinkedIn community. Join LinkedIn to see what your colleagues and friends are talking about today. ".repeat(
        3,
      );
    const html = `<!doctype html><html><head>
<title>LinkedIn Login, Sign in | LinkedIn</title>
<meta property="og:title" content="LinkedIn Login, Sign in | LinkedIn">
</head><body><main><p>${longWallText}</p></main></body></html>`;
    const parsed = parseLinkedInHtml(html, LINKEDIN_POST_URL);
    expect(parsed.title).toBe("LinkedIn post");
    expect(parsed.description).toBeNull();
    expect(parsed.contentText).toBeNull();
    expect(parsed.metadataFound).toBe(false);
  });

  it("does not build a company page from a login wall with feed JSON-LD", () => {
    const html = `<!doctype html><html><head>
<title>LinkedIn</title>
<meta property="og:description" content="Sign in to view this company's profile on LinkedIn.">
<script type="application/ld+json">
{"@type":"SocialMediaPosting","headline":"A feed post","author":{"@type":"Organization","name":"Microsoft"}}
</script></head><body><main><p>Join LinkedIn to see this page and more.</p></main></body></html>`;
    const parsed = parseLinkedInHtml(html, LINKEDIN_COMPANY_URL);
    expect(parsed.title).toBe("LinkedIn");
    expect(parsed.description).toBeNull();
    expect(parsed.contentText).toBeNull();
    expect(parsed.thumbnailUrl).toBeNull();
    expect(parsed.metadataFound).toBe(false);
  });

  it("uses a company page's own metadata instead of feed-post JSON-LD", () => {
    const parsed = parseLinkedInHtml(LINKEDIN_COMPANY_HTML, LINKEDIN_COMPANY_URL);
    expect(parsed.title).toBe("Microsoft");
    expect(parsed.creator).toBeNull();
    expect(parsed.description).toBe(
      "Every company has a mission. What's ours? To empower every person and every organization to achieve more. We believe technology can and should be a force for good.",
    );
    expect(parsed.contentText).toBe(parsed.description);
    expect(parsed.thumbnailUrl).toBe("https://media.licdn.com/dms/image/v2/company-logo.jpg");
    expect(parsed.kind).toBe("page");
    expect(parsed.postType).toBe("other");
    expect(parsed.metadataFound).toBe(true);
  });

  it("uses a profile's own title and bio instead of feed-post JSON-LD", () => {
    const parsed = parseLinkedInHtml(LINKEDIN_PROFILE_HTML, LINKEDIN_PROFILE_URL);
    expect(parsed.title).toBe(
      "Bill Gates - Chair, Gates Foundation and Founder, Breakthrough Energy",
    );
    expect(parsed.creator).toBeNull();
    expect(parsed.description).toBe(
      "Chair of the Gates Foundation. Founder of Breakthrough Energy. Co-founder of Microsoft.",
    );
    expect(parsed.contentText).toBe(parsed.description);
    expect(parsed.thumbnailUrl).toBe("https://media.licdn.com/dms/image/v2/profile-photo.jpg");
    expect(parsed.kind).toBe("page");
    expect(parsed.postType).toBe("other");
    expect(parsed.metadataFound).toBe(true);
  });

  it("cleans company and profile descriptions", () => {
    expect(
      cleanLinkedInDescription(
        "Microsoft | 29,793,202 followers on LinkedIn. Every company has a mission.",
        "Microsoft",
      ),
    ).toBe("Every company has a mission.");
    expect(
      cleanLinkedInDescription(
        "Chair, Gates Foundation and Founder, Breakthrough Energy · Chair of the Gates Foundation. Founder of Breakthrough Energy.",
        "Bill Gates - Chair, Gates Foundation and Founder, Breakthrough Energy",
      ),
    ).toBe("Chair of the Gates Foundation. Founder of Breakthrough Energy.");
    expect(cleanLinkedInDescription("   ", "Microsoft")).toBeNull();
  });
});

describe("LinkedIn extraction", () => {
  it("allows LinkedIn's larger page variant and returns a ready-to-summarize post", async () => {
    const calls: PageCall[] = [];
    const result = await extractLinkedIn(
      LINKEDIN_POST_URL,
      LINKEDIN_POST_URL,
      pageMock(LINKEDIN_POST_HTML, LINKEDIN_POST_URL, calls),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0].options?.maxBytes).toBeGreaterThanOrEqual(6_000_000);
    expect(calls[0].options?.headers?.["Accept-Language"]).toMatch(/en-US/);
    expect(result.platform).toBe("linkedin");
    expect(result.kind).toBe("page");
    expect(result.title).toBe("December 2026: A helping hand");
    expect(result.creator).toBe("Microsoft");
    expect(result.transcript).toBe(LINKEDIN_BODY);
    expect(result.transcriptSource).toBe("page");
    expect(result.thumbnailUrl).toBe(LINKEDIN_COVER);
    expect(result.metadataOnly).toBe(false);
    expect(result.warnings).toEqual([]);
  });

  it("marks a metadata-only LinkedIn preview as partial instead of failed", async () => {
    const result = await extractLinkedIn(
      LINKEDIN_POST_URL,
      LINKEDIN_POST_URL,
      pageMock(LINKEDIN_PREVIEW_HTML, LINKEDIN_POST_URL),
    );
    expect(result.title).toBe("Why focus matters");
    expect(result.creator).toBe("Jane Doe");
    expect(result.transcript).toBeNull();
    expect(result.metadataOnly).toBe(true);
    expect(result.warnings[0]).toMatch(/short preview/i);

    // The preview description is long enough for a short local summary, so
    // the item is partial (not failed) and explains it used the short preview.
    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("partial");
    expect(analysis.summary).toContain("short public preview");
    expect(analysis.statusMessage).toMatch(/short description/i);
  });

  it("keeps a title-only LinkedIn preview as partial without inventing a summary", async () => {
    const html = `<!doctype html><html><head>
<title>Focus rituals | Jane Doe posted on the topic | LinkedIn</title>
</head><body></body></html>`;
    const result = await extractLinkedIn(
      LINKEDIN_POST_URL,
      LINKEDIN_POST_URL,
      pageMock(html, LINKEDIN_POST_URL),
    );
    expect(result.title).toBe("Focus rituals");
    expect(result.transcript).toBeNull();
    expect(result.description).toBeNull();
    expect(result.metadataOnly).toBe(true);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("partial");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toMatch(/only shared the title/i);
  });

  it("keeps blocked LinkedIn pages as failed with a clear message", async () => {
    const result = await extractLinkedIn(
      LINKEDIN_POST_URL,
      LINKEDIN_POST_URL,
      pageMock(LINKEDIN_BLOCKED_HTML, LINKEDIN_POST_URL),
    );
    expect(result.title).toBe("LinkedIn post");
    expect(result.metadataOnly).toBe(false);
    expect(result.warnings[0]).toMatch(/didn't share a readable preview/i);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("failed");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toMatch(/didn't share a readable preview/i);
  });

  it("falls back to a labeled article or post when fetching LinkedIn fails", async () => {
    const failingPage: FetchPageMock = async () => {
      throw new Error("The website responded with status 429.");
    };
    const articleResult = await extractLinkedIn(LINKEDIN_ARTICLE_URL, LINKEDIN_ARTICLE_URL, failingPage);
    expect(articleResult.kind).toBe("article");
    expect(articleResult.title).toBe("LinkedIn article");
    expect(articleResult.metadataOnly).toBe(false);
    expect(articleResult.warnings).toEqual(["The website responded with status 429."]);

    const postResult = await extractLinkedIn(LINKEDIN_POST_URL, LINKEDIN_POST_URL, failingPage);
    expect(postResult.kind).toBe("page");
    expect(postResult.title).toBe("LinkedIn post");
    expect(postResult.metadataOnly).toBe(false);
  });

  it("extracts a company page as a ready page, not the latest feed post", async () => {
    const result = await extractLinkedIn(
      LINKEDIN_COMPANY_URL,
      LINKEDIN_COMPANY_URL,
      pageMock(LINKEDIN_COMPANY_HTML, LINKEDIN_COMPANY_URL),
    );
    expect(result.platform).toBe("linkedin");
    expect(result.kind).toBe("page");
    expect(result.title).toBe("Microsoft");
    expect(result.creator).toBeNull();
    expect(result.description).toContain("Every company has a mission");
    expect(result.transcript).toContain("Every company has a mission");
    expect(result.transcriptSource).toBe("page");
    expect(result.thumbnailUrl).toBe("https://media.licdn.com/dms/image/v2/company-logo.jpg");
    expect(result.metadataOnly).toBe(false);
    expect(result.warnings).toEqual([]);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("ready");
    expect(analysis.summary).toContain("Every company has a mission");
  });
});

describe("Spotify extraction", () => {
  it("detects Spotify content types from paths including localized URLs", () => {
    expect(spotifyContentKind("https://open.spotify.com/intl-de/track/abc?si=1")).toBe("track");
    expect(spotifyContentKind("https://open.spotify.com/show/abc")).toBe("show");
    expect(spotifyContentKind("https://open.spotify.com/episode/abc")).toBe("episode");
    expect(spotifyContentKind("https://open.spotify.com/user/someone")).toBe("unknown");
    expect(spotifyContentKind("not a url")).toBe("unknown");
  });

  it("parses oEmbed metadata with sensible fallbacks", () => {
    expect(
      parseSpotifyOEmbed(
        { title: "  Never Gonna Give You Up  ", thumbnail_url: "https://i.scdn.co/image/abc" },
        SPOTIFY_TRACK_URL,
      ),
    ).toEqual({
      title: "Never Gonna Give You Up",
      thumbnailUrl: "https://i.scdn.co/image/abc",
    });
    expect(parseSpotifyOEmbed({}, "https://open.spotify.com/show/abc")).toEqual({
      title: "Spotify podcast",
      thumbnailUrl: null,
    });
    expect(parseSpotifyOEmbed({ title: "x", thumbnail_url: "javascript:alert(1)" }, SPOTIFY_TRACK_URL)).toEqual({
      title: "x",
      thumbnailUrl: null,
    });
  });

  it("saves a Spotify link as a metadata-only partial item with title and cover", async () => {
    const calls: PageCall[] = [];
    const result = await extractSpotify(
      SPOTIFY_TRACK_URL,
      SPOTIFY_TRACK_URL,
      jsonMock(
        {
          title: "Never Gonna Give You Up",
          thumbnail_url: "https://i.scdn.co/image/abc",
          provider_name: "Spotify",
        },
        calls,
      ),
    );
    expect(calls[0].url).toBe(
      `https://open.spotify.com/oembed?url=${encodeURIComponent(SPOTIFY_TRACK_URL)}`,
    );
    expect(result.platform).toBe("spotify");
    expect(result.kind).toBe("page");
    expect(result.title).toBe("Never Gonna Give You Up");
    expect(result.creator).toBeNull();
    expect(result.description).toBeNull();
    expect(result.transcript).toBeNull();
    expect(result.thumbnailUrl).toBe("https://i.scdn.co/image/abc");
    expect(result.metadataOnly).toBe(true);
    expect(result.warnings[0]).toMatch(/title and cover/i);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("partial");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toMatch(/title and cover/i);
  });

  it("falls back to a labeled Spotify item when oEmbed fails", async () => {
    const result = await extractSpotify(
      SPOTIFY_TRACK_URL,
      SPOTIFY_TRACK_URL,
      failingJson("We couldn't reach that website."),
      async () => {
        throw new Error("Regular Spotify URLs must not trigger short-link resolution.");
      },
    );
    expect(result.title).toBe("Spotify track");
    expect(result.thumbnailUrl).toBeNull();
    expect(result.metadataOnly).toBe(false);
    expect(result.warnings).toEqual(["We couldn't reach that website."]);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("failed");
    expect(analysis.summary).toBeNull();
  });

  it("resolves Spotify short links before retrying oEmbed", async () => {
    const shortUrl = "https://spoti.fi/3abc";
    const resolvedUrl = "https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT";
    const calls: PageCall[] = [];
    const fetchOEmbed: FetchJsonMock = async <T = unknown>(
      url: string,
      options?: FetchTextOptions,
    ) => {
      calls.push({ url, options });
      if (url.includes(encodeURIComponent(shortUrl))) {
        throw new Error("The website responded with status 400.");
      }
      return {
        data: {
          title: "Short link track",
          thumbnail_url: "https://i.scdn.co/image/abc",
        } as T,
        finalUrl: url,
      };
    };
    const resolveCalls: string[] = [];
    const result = await extractSpotify(shortUrl, shortUrl, fetchOEmbed, async (value) => {
      resolveCalls.push(value);
      return resolvedUrl;
    });
    expect(resolveCalls).toEqual([shortUrl]);
    expect(calls.map((call) => call.url)).toEqual([
      `https://open.spotify.com/oembed?url=${encodeURIComponent(shortUrl)}`,
      `https://open.spotify.com/oembed?url=${encodeURIComponent(resolvedUrl)}`,
    ]);
    expect(result.title).toBe("Short link track");
    expect(result.thumbnailUrl).toBe("https://i.scdn.co/image/abc");
    expect(result.metadataOnly).toBe(true);
    expect(result.warnings[0]).toMatch(/title and cover/i);
  });
});

describe("Reddit extraction", () => {
  it("normalizes Reddit oEmbed title, author and thumbnails", () => {
    expect(
      parseRedditOEmbed({
        title: "  Backdoor in upstream anacron  ",
        author_name: "Mrucux7",
        thumbnail_url: "self",
      }),
    ).toEqual({ title: "Backdoor in upstream anacron", creator: "u/Mrucux7", thumbnailUrl: null });
    expect(
      parseRedditOEmbed({
        author_name: "u/AlreadyPrefixed",
        thumbnail_url: "https://preview.redd.it/thumb.jpg",
      }),
    ).toEqual({ title: "", creator: "u/AlreadyPrefixed", thumbnailUrl: "https://preview.redd.it/thumb.jpg" });
    expect(
      parseRedditOEmbed({
        html: '<blockquote><a href="https://www.reddit.com/r/test/comments/abc/">Title from HTML</a></blockquote>',
      }),
    ).toEqual({ title: "Title from HTML", creator: null, thumbnailUrl: null });
  });

  it("uses Reddit oEmbed for title, author and cover and marks metadata-only posts partial", async () => {
    const jsonCalls: PageCall[] = [];
    const pageCalls: PageCall[] = [];
    const result = await extractReddit(
      REDDIT_URL,
      REDDIT_URL,
      jsonMock(
        { title: "  Backdoor in upstream anacron  ", author_name: "Mrucux7", thumbnail_url: "self" },
        jsonCalls,
      ),
      pageMock(REDDIT_CHALLENGE_HTML, REDDIT_URL, pageCalls),
    );
    expect(jsonCalls[0].url).toBe(
      `https://www.reddit.com/oembed?url=${encodeURIComponent(REDDIT_URL)}`,
    );
    expect(pageCalls).toHaveLength(0);
    expect(result.platform).toBe("reddit");
    expect(result.kind).toBe("page");
    expect(result.title).toBe("Backdoor in upstream anacron");
    expect(result.creator).toBe("u/Mrucux7");
    expect(result.description).toBeNull();
    expect(result.thumbnailUrl).toBeNull();
    expect(result.transcript).toBeNull();
    expect(result.transcriptSource).toBeNull();
    expect(result.metadataOnly).toBe(true);
    expect(result.warnings[0]).toMatch(/title and author/i);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("partial");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toMatch(/title and author/i);
  });

  it("retries the Reddit page with crawler and browser agents when oEmbed fails", async () => {
    const pageCalls: PageCall[] = [];
    let attempt = 0;
    const fetchPage: FetchPageMock = async (url, options) => {
      pageCalls.push({ url, options });
      attempt += 1;
      return {
        text: attempt === 1 ? REDDIT_CHALLENGE_HTML : REDDIT_PAGE_HTML,
        finalUrl: REDDIT_URL,
        contentType: "text/html",
        status: 200,
      };
    };
    const result = await extractReddit(
      REDDIT_URL,
      REDDIT_URL,
      failingJson("Reddit oEmbed is blocked."),
      fetchPage,
    );
    expect(pageCalls.map((call) => call.options?.headers?.["User-Agent"])).toEqual([
      CRAWLER_USER_AGENT,
      BROWSER_USER_AGENT,
    ]);
    expect(result.title).toBe("How do I stay focused while studying?");
    expect(result.creator).toBe("u/Carol");
    expect(result.description).toBe("Students share a simple study routine.");
    expect(result.transcript).toContain("phone in another room");
    expect(result.transcriptSource).toBe("page");
    expect(result.kind).toBe("article");
    expect(result.metadataOnly).toBe(false);
    expect(result.warnings).toEqual([]);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("ready");
    expect(analysis.summary).toContain("phone in another room");
  });

  it("keeps unreadable Reddit pages as failed with the oEmbed error message", async () => {
    const result = await extractReddit(
      REDDIT_URL,
      REDDIT_URL,
      failingJson("Reddit oEmbed is blocked."),
      pageMock(REDDIT_CHALLENGE_HTML, REDDIT_URL),
    );
    expect(result.title).toBe("Reddit post");
    expect(result.metadataOnly).toBe(false);
    expect(result.warnings).toEqual(["Reddit oEmbed is blocked."]);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("failed");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toBe("Reddit oEmbed is blocked.");
  });

  it("cleans Reddit's compact crawler page and ignores bot notices", () => {
    const parsed = parseRedditPage(REDDIT_CRAWLER_HTML, REDDIT_URL);
    expect(parsed).not.toBeNull();
    expect(parsed?.title).toBe(
      "[oss-security] backdoor in upstream anacron [Debian] since Dec 2025",
    );
    expect(parsed?.creator).toBe("u/Mrucux7");
    expect(parsed?.description).toBeNull();
    expect(parsed?.contentText).toBeNull();
    expect(parseRedditPage(REDDIT_CHALLENGE_HTML, REDDIT_URL)).toBeNull();
  });

  it("keeps a Reddit crawler page as metadata-only without storing the bot notice", async () => {
    const result = await extractReddit(
      REDDIT_URL,
      REDDIT_URL,
      failingJson("Reddit oEmbed is unavailable."),
      pageMock(REDDIT_CRAWLER_HTML, REDDIT_URL),
    );
    expect(result.title).toBe(
      "[oss-security] backdoor in upstream anacron [Debian] since Dec 2025",
    );
    expect(result.creator).toBe("u/Mrucux7");
    expect(result.description).toBeNull();
    expect(result.transcript).toBeNull();
    expect(result.metadataOnly).toBe(true);
    expect(result.warnings[0]).toMatch(/title and author/i);
    expect(result.warnings.join(" ")).not.toMatch(/social crawler/i);

    const analysis = await analyzeExtracted(result, { useAi: false });
    expect(analysis.status).toBe("partial");
    expect(analysis.summary).toBeNull();
    expect(analysis.statusMessage).toMatch(/title and author/i);
  });

  it("resolves Reddit short share links before retrying oEmbed", async () => {
    const shortUrl = "https://redd.it/1ysxb95";
    const resolvedUrl =
      "https://www.reddit.com/r/programming/comments/1ysxb95/osssecurity_backdoor_in_upstream_anacron_debian/";
    const calls: PageCall[] = [];
    const fetchOEmbed: FetchJsonMock = async <T = unknown>(
      url: string,
      options?: FetchTextOptions,
    ) => {
      calls.push({ url, options });
      if (url.includes(encodeURIComponent(shortUrl))) {
        throw new Error("The website responded with status 400.");
      }
      return {
        data: { title: "Resolved Reddit post", author_name: "Mrucux7" } as T,
        finalUrl: url,
      };
    };
    const fetchPage: FetchPageMock = async () => {
      throw new Error("The page should not be fetched when resolved oEmbed succeeds.");
    };
    const resolveCalls: string[] = [];
    const result = await extractReddit(shortUrl, shortUrl, fetchOEmbed, fetchPage, async (value) => {
      resolveCalls.push(value);
      return resolvedUrl;
    });
    expect(resolveCalls).toEqual([shortUrl]);
    expect(calls.map((call) => call.url)).toEqual([
      `https://www.reddit.com/oembed?url=${encodeURIComponent(shortUrl)}`,
      `https://www.reddit.com/oembed?url=${encodeURIComponent(resolvedUrl)}`,
    ]);
    expect(result.title).toBe("Resolved Reddit post");
    expect(result.creator).toBe("u/Mrucux7");
    expect(result.metadataOnly).toBe(true);
  });
});
