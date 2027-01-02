# SaveLink

**Save the link. Keep the idea. Find it in seconds.**

**Live app:** <https://savelink-production.up.railway.app> (free Railway deployment; create your own account on the signup page).

SaveLink is a small, self-hosted "internet memory". Paste any link — a YouTube video, TikTok, Instagram reel, Facebook or LinkedIn post, Reddit thread, Spotify track, X post, or an ordinary article (English or Myanmar) — and SaveLink reads it, writes a short summary, pulls out key points and keywords, lets you add your own note, makes it all searchable, lets you share a library with friends through invite codes, and lets mutual friends browse each other's saved links, notes and transcripts read-only.

Supported videos play **inside SaveLink** instead of redirecting you away. When you want more, the **Nest** assistant answers questions about your saved library, finds extra picks, and can save a link for you from chat. **Ask Your Nest** goes further: ask one question across your saved links, summaries, notes and video transcripts and get an answer with clickable `[S1]` citations back to the source link. Long videos with a transcript also get an on-demand **Short or Detailed recap**.

> **Files feature removed:** SaveLink no longer uploads, stores, transfers or shares files. The Files page, upload/chunk APIs, public `/share/<token>` download links, friend file lists and uploaded-document indexing for Ask Your Nest are gone. Ask Your Nest now searches saved links only, and legacy file database tables are kept empty for compatibility. Audio/video transcription (uploading a recording of up to 25 MB on a saved item) and saving a link from a bookmarklet or PWA share target are unchanged.

It is a complete Next.js 15 app with a local SQLite database. It works **without any paid API key**: when AI is not configured it uses a built-in extractive summarizer, local assistant, keyword search, and quoted-passage answers for Ask Your Nest. Add an OpenAI (or OpenAI-compatible) key to turn on AI summaries, assistant replies, grounded AI answers, video recaps, semantic search, and audio transcription.

It also has a **SaveLink Saver** browser extension for Chrome, Edge and Firefox, a drag-and-drop **bookmarklet**, and a **PWA share target** that save the page you are viewing in one click.

---

## Quick start

Requirements: **Node.js 22.12 or newer** and npm. (Built and tested on Node 22.12.0 on Windows.)

```bash
cd savelink

# 1. Install dependencies
npm install

# 2. Optional: configure environment
copy .env.example .env.local        # Windows (use `cp` on macOS/Linux)

# 3. Create the demo database (safe to re-run)
npm run seed

# 4. Start the dev server
npm run dev
```

Open <http://localhost:3000>.

> If `npm install` fails while installing `better-sqlite3` (its native prebuild download can time out on some networks), see [Troubleshooting better-sqlite3](#troubleshooting-better-sqlite3).

### Demo account

`npm run seed` creates two accounts and one shared group, and is idempotent (it will not duplicate items):

| Account | Email | Username | Password |
| --- | --- | --- | --- |
| Demo user | `demo@linknest.app` | `demo` | `demo1234` |
| Friend (already in the demo group) | `friend@linknest.app` | `friend` | `friend1234` |

On the dev server, the login page shows **Try the demo account**. In a production build that button is hidden unless you build with `NEXT_PUBLIC_DEMO_ENABLED=true`. You can always log in manually with either the email address or the username above.

At signup people can pick their own optional username, typed with or without `@` (`@harry` and `Harry` both become `harry`; 3–30 letters, numbers, dots, dashes or underscores). If the field is left blank, a username is created from the person's name: `Aung Myat` becomes `aungmyat`, accents are stripped (`José` → `jose`), and if that username is already taken a number is appended (`harry`, `harry-2`, `harry-3`, …). Names with no usable Latin characters fall back to `user` plus a number when needed. A chosen username that is already taken shows a clear error instead of being changed silently. On the Friends page each person sees their own `@username` and can change it at any time. The login field accepts **either the email or the username** (with or without `@`), so the same account works from any device. Existing databases are migrated automatically: a `username` column is added and unique usernames are backfilled. Demo addresses keep the original `@linknest.app` domain so older databases and saved credentials keep working.

The seeded demo includes a Deep Work article, a study-habits video, a Myanmar reading article, and a group link about validating a business idea.

---

## Environment variables

All are optional for local use. Copy `.env.example` to `.env.local` and edit. On Railway Free (no card, no PC needed), set them in the service's **Variables** panel (see [DEPLOY.md](DEPLOY.md) section 0). AlwaysData Free is documented in section 0A, but its signup requires credit/debit card validation — skip it if you have no card.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | empty | Enables AI summaries, Nest assistant replies, grounded Ask Your Nest answers, AI video recaps, embeddings for semantic search, and audio transcription. Leave empty to stay fully local/free. |
| `OPENAI_MODEL` | `gpt-4o-mini` | Chat model used for summaries, recaps, the assistant, and grounded Ask Your Nest answers. |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` | Embedding model used for semantic search over saved links. |
| `OPENAI_TRANSCRIBE_MODEL` | `whisper-1` | Speech-to-text model for uploaded audio/video (≤25 MB) on an item page. |
| `OPENAI_BASE_URL` | OpenAI default | Point at an OpenAI-compatible endpoint if you use one. |
| `ASSISTANT_WEB_SEARCH` | `true` | When `true`, Nest can add public web picks for discovery requests and optional extra reading for learning check-ins. Set `false` to keep it library-only. |
| `TRANSLATION_ENABLED` | `true` | Automatically translates non-English saved content (Hindi, Burmese, Japanese and more) into English and Burmese using the free public Google Translate endpoint, with or without an AI key. Set `false` to keep only the original language (translation is also off during tests). |
| `GOOGLE_SEARCH_API_KEY` | empty | Optional Google Programmable Search (Custom Search JSON API) key. Needs `GOOGLE_SEARCH_CX` too. |
| `GOOGLE_SEARCH_CX` | empty | Optional Programmable Search Engine ID (`GOOGLE_CSE_ID` is accepted as an alias). When both Google values are set, Nest asks Google first ("Google picks") and falls back to public DuckDuckGo if Google fails or returns nothing. |
| `COOKIE_SECURE` | auto (from request HTTPS/`x-forwarded-proto`) | Session cookies are marked `Secure` only when the request itself is HTTPS, so production builds work over plain LAN HTTP (`http://192.168.x.x`) on phones. Set `true` to force Secure cookies (recommended on Railway, AlwaysData and Oracle, all HTTPS) or `false` to force them off. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | empty | Optional Google OAuth Web client. Both must be set for **Continue with Google** to appear on login/signup. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | empty | Optional GitHub OAuth App. Both must be set for **Continue with GitHub** to appear on login/signup. |
| `OAUTH_BASE_URL` | derived from request | Public HTTPS origin used to build OAuth callback URLs (e.g. `https://<service>.up.railway.app`, `https://<account>.alwaysdata.net` or `https://<vm>.<tailnet>.ts.net`). Required in production behind a proxy; on Railway Free set it to the generated domain after **Generate Domain**. Without it, only localhost/127.0.0.1 HTTP or the request's own HTTPS origin is accepted for OAuth. |
| `DATABASE_PATH` | `./data/linknest.db` | SQLite database file, relative to the project root or absolute. On Railway Free set `/data/linknest.db` on the volume mounted at `/data`. The AlwaysData wrapper defaults it to `/home/<account>/savelink-data/linknest.db`. |
| `NEXT_TELEMETRY_DISABLED` | unset | Set `1` on Railway Free to stop Next.js telemetry from sending outbound traffic that can keep the sleeping service awake and spending credit. |
| `ALLOW_PRIVATE_URLS` | `false` | **Testing only.** Allows SaveLink to fetch localhost/private IPs (needed by the E2E fixture pages). Never enable in production. |
| `NEXT_PUBLIC_DEMO_ENABLED` | unset | Shows the demo-account button in production builds. Read at build time; do not set it on public deployments. |

---

## What you can do

- **Save any link** from the home page, a group page, or in one click from the active tab:
  - **Dashboard / group form**: pick "Just me" or one of your groups, optionally expand **Add title & tags** to set your own title and up to 12 tags, and add a note before saving.
  - **Quick-save page (`/save`)**: paste a video or website URL, add an optional title, tags and note, and keep it permanently in your account. This page also works as the **PWA share target** (Android Chrome share menu opens `/save?...` and saves immediately) and as the **bookmarklet** landing page.
  - **Bookmarklet**: on the home page, drag **Save to SaveLink** to your bookmarks bar. Clicking it on any page or video opens `/save` with the URL and page title filled in and saves the link in one click. If you are logged out, you are sent through login and returned to the same one-click save.
- **Saved links & videos are permanent**: every saved link/video card shows a **Permanent** badge, including on its detail page and in quick-save results. Nothing expires saved links or videos.
- **Pick your own @username**: signup accepts an optional handle like `@harry` (or auto-creates one from your name with a number if taken), and Friends lets you change it later. Login accepts either your email or that username, with or without `@`. See [Demo account](#demo-account).
- **Watch videos inside SaveLink**: supported links open in an in-page player instead of redirecting — YouTube (including Shorts), TikTok, Instagram posts/reels/TV, Facebook videos, and X video posts. Direct `.mp4`, `.webm`, `.mov`, `.m4v`, and `.ogv` links use the browser's native `<video>` player. Vertical videos get a tall frame and social posts a balanced frame. A fallback link sits below the player, and the **Open original** button always remains. Unsupported pages keep the cover with an explicit "Open original" action.
- **Long-video recap**: once a video has a transcript, a **Too long to watch right now?** panel appears above the transcript. Choose **Short · 3 points** for a TL;DR plus three takeaways, or **Detailed · 5 points** for up to five. The recap is generated on demand from the transcript (AI when configured, built-in extractive fallback otherwise), is not written into the saved summary, and is not kept between page loads.
- **Nest assistant**: the **Ask Nest** button opens a small chat panel on every app page. It can answer questions from your accessible saved library, recommend library items (try "Premium picks for focus" or "What should I watch next?"), summarize a saved link, explain how SaveLink works, and save a URL you paste with `save https://…`. For discovery requests it can also show **Extra web picks** from a public DuckDuckGo search (on by default; set `ASSISTANT_WEB_SEARCH=false` to turn off). It never sees private notes or links outside your accessible library and never bypasses paywalls. Without an AI key it falls back to local intent matching and retrieval.
- **Nest learning coach**: ask something like "I want to improve my knowledge in UI design" (or use the learning-coach card on Home). Nest reads your matching saved links, personal notes and summaries, then shows a structured check-in card: your level, saved items/notes/areas-covered stats, quotes from your own notes, what you already cover, the clearest gaps and concrete next steps. It works locally with a deterministic topic framework for UI/UX, web development, programming, data & AI, languages, business, productivity and general topics; with `OPENAI_API_KEY` the coaching prose is refined from those grounded materials. Optional extra reading appears as web picks: Google Programmable Search ("Google picks") when `GOOGLE_SEARCH_API_KEY` and `GOOGLE_SEARCH_CX` are set, otherwise public DuckDuckGo results, or nothing when `ASSISTANT_WEB_SEARCH=false`. The generic assistant catalog never includes private notes or URLs; only the learning check-in reads notes for the signed-in user's own accessible items.
- **Ask Your Nest (questions across your saved links)**: ask a natural question such as "What does the launch checklist say about beta invites?", "When is the orchid watering schedule?", or "What did I save about deep work?". Nest searches your accessible saved links — summaries, English translations, key points, descriptions, notes and transcript windows — and replies with inline `[S1]` citations. Every reply shows **Sources** cards under the answer that open the saved link. With `OPENAI_API_KEY` the answer is synthesized from the retrieved passages and citations are validated server-side; with no key Nest quotes the closest matching passages instead. Your personal notes and links in groups you belong to follow the existing access rules, and other users' personal links never appear. See [How Ask Your Nest works](#how-ask-your-nest-works).
- **Get the idea without watching**: SaveLink extracts the page's readable text, metadata, captions, or transcript and writes a summary, key points, and action steps, with a list of searchable keywords.
- **Videos without captions**: if a video only has a title/description, SaveLink shows a **Basic summary** with a clear note and lets you paste a transcript (free) or upload audio/video for transcription (needs an AI key, ≤25 MB).
- **Links shared from other apps**: **LinkedIn** posts and Pulse/newsletter articles are read from the page's structured data (clean title, author, cover, full body text). **Reddit** uses oEmbed first, then the public post page. **Spotify** (including `spotify.link` short links) uses oEmbed for the title and cover. When a platform only shares preview info — a Spotify track, a title-only Reddit post, or a LinkedIn preview with no body — the link is saved as a **Basic summary** with a short note instead of "Couldn't read page".
- **Your note**: keep a private reminder of why you saved the link. Notes are never put into the shared extraction cache.
- **Edit and refresh**: rename a link, change its keywords, or press **Refresh** to run extraction and summarization again. Your custom title, note, and keyword edits survive a refresh.
- **Search**: instant keyword search across titles, summaries, key points, transcripts, keywords, creators, group names, and your notes — in English and Myanmar script. With AI embeddings available, search also matches by meaning.
- **Recall mode**: turns saved links into flash cards. Reveal the answer, rate yourself **Again** or **Got it**, and work through the deck (keyboard: `Space` reveal, `A` again, `G` got it). Completion gets a wrap-up screen and a small confetti burst.
- **Top-right notifications**: confirmations and errors pop in at the top-right corner on desktop, tablet, and phone, with a timer bar and dismiss button. Works on notched screens via safe-area insets.
- **Shared group libraries**:
  - Create a group and get an 8-character invite code (shown as `ABCD-EFGH`). Share the code; friends join from **Groups → Join with an invite code**.
  - Group links are visible to current members only. Personal ("Just me") links stay private.
  - The person who added a link and the group owner can edit, refresh, or delete it. Other members can read it.
  - The owner can rename the group, create a new invite code (old code stops working), remove members, or delete the group (deleting a group also deletes its links).
  - Members can leave a group themselves. Removed members and leavers immediately lose access to the group and its links.
  - A link cannot be saved twice in the same place (personal library or a given group). Tracking parameters like `utm_*`, `fbclid`, etc. are ignored when checking duplicates; YouTube URL variants are normalized to one watch URL.
- **Friends (read-only mutual libraries)**:
  - Open **Friends** in the sidebar or mobile bottom nav and send a request using a person's `@username`. When they accept, you become mutual friends.
  - Accepted friends can browse each other's **personal** saved links and videos and read notes and transcripts — all **read-only**. Only the owner can edit, refresh, or delete their items.
  - Friends never see each other's group-only links (group libraries stay private to their own members), and Ask Your Nest still searches only your own accessible library.
  - Remove a friend at any time from **Friends**; access to both libraries is revoked immediately. Pending, declined, and cancelled requests share nothing.
- **Installable PWA**: install from the browser, with an offline fallback page. Caching is limited to static assets and public pages; authenticated HTML and API responses are never cached.
- **Languages**: interface, summaries and search work with Myanmar Unicode text; the local summarizer also keeps Myanmar sentences intact. Any non-English saved video or page (for example Hindi) is automatically translated into **English** and **Burmese**: summary, key points, action steps, recap, and transcript each get language tabs, while the original transcript stays available. Keywords and search become English-friendly instead of showing untranslated filler words. If translation is unavailable, SaveLink keeps the original text and says so honestly.

---

## AI on vs. off

**No key (default): free and local**

- Summaries, key points, and action steps come from a deterministic extractive summarizer over the available page text, description, or captions/transcript. Spoken transcripts (captions, pasted or uploaded audio) are summarized around their most frequent and title-matching keywords rather than the opening greeting.
- Long-video recaps use a local extractive recap (lead sentences as a TL;DR plus spread key sentences).
- Nest answers with local intent detection and retrieval over accessible saved items: library search, picks, saved-link summaries, feature help, and URL saving still work. It does not make open-ended AI conversation without a key.
- The **Nest learning coach** still builds the full local check-in card (topics, matching items/notes, coverage, strengths, gaps and next steps) with no key and no network; web picks are simply skipped when web search is off.
- **Ask Your Nest still works without a key.** Questions use keyword retrieval across your accessible saved links (summaries, key points, notes, descriptions and transcript windows), and Nest replies with up to three quoted snippets and their `[S1]`… sources. It does not synthesize prose or match by meaning without a key, and embeddings are not generated.
- Keywords come from local term frequency with hashtag support (stop words removed, including common Hindi function words).
- Non-English content (Hindi, Burmese, Japanese, Korean, Chinese, Thai, Arabic, and other detected languages) is translated automatically to English and Burmese for the summary, key points, action steps, recap, and transcript. English keywords are extracted from the English version. Press **Refresh** on an older saved item to add translations to it without re-reading the page when captions are unavailable.
- Search is keyword-based (`Keyword search` shown in the library).
- Audio/video upload transcription is disabled; pasting a transcript still works.
- Discovery requests and learning check-ins can still show web picks from public DuckDuckGo results (or Google when configured) while `ASSISTANT_WEB_SEARCH` is on; this needs outbound internet and is skipped in E2E.
- Saving a link still fetches the remote page over the network from your machine.

**With `OPENAI_API_KEY`**

- `gpt-4o-mini` (configurable) writes a short summary, key points, action steps, keywords, detects the language, and adds an English translation for non-English content. If the AI call fails, SaveLink falls back to the local summary and tells you so on the item.
- Nest assistant replies use recent chat history, your message, a catalog of up to 60 accessible saved items (title, type, platform, summary, keywords — never notes or URLs), and any public web picks. Returned item IDs are checked against your accessible library before being shown. If the AI call fails, the local assistant answers instead.
- **Nest learning coach with a key** sends the user's message, up to 10 topic-matched accessible items (including their personal notes and key points), public web picks, and the deterministic baseline plan to `OPENAI_MODEL`. The model may refine the snapshot, strengths, gaps, next steps and reply, but item IDs are validated against the user's accessible items and the local plan is kept as the fallback if the call fails. Only the learning check-in path includes notes; discovery, search, summaries and the generic assistant catalog still exclude them.
- **Ask Your Nest with a key** sends the user's question plus up to 8 retrieved passages (snippets from the user's accessible saved links: summary, key points, note, description, or transcript window, with title) to `OPENAI_MODEL` with a grounded system prompt: answer only from the supplied passages, cite them inline with `[S1]`-style refs, say when the passages don't cover the question, treat passage text as untrusted data, and reply in the user's language. The server validates every citation, strips refs that were not retrieved, keeps only cited Sources, and falls back to the local quoted answer if the AI call fails or returns nothing. **Privacy:** when `OPENAI_API_KEY` is set, the text of retrieved passages (including saved-link summaries, notes and transcripts) is sent to the configured AI provider to answer the question; with no key, nothing leaves your machine for answering. Embeddings for semantic search are only generated for saved links.
- AI long-video recaps read a sampled portion of the transcript (up to 18,000 characters from the start, middle, and end) and return a TL;DR plus the requested number of points. If the AI call fails, the local recap is shown instead.
- Embeddings (`text-embedding-3-small` by default) are stored per item and power semantic search, blended with keyword results. If an embedding call fails or items don't have embeddings, keyword search still works.
- Audio/video files up to 25 MB can be uploaded on an item page; they are sent to the transcription model, and the resulting transcript is summarized.
- AI usage is billed by your chosen provider. The app never sends your notes to the summary model, the generic assistant catalog, or the shared cache. Personal notes are sent to the AI provider only for the signed-in user's own **learning-coach** check-in and **Ask Your Nest** questions, where you explicitly ask Nest to use them. Public web pick titles/snippets from DuckDuckGo (or Google when configured) are sent to the assistant/coach model only so it can describe them; choose `ASSISTANT_WEB_SEARCH=false` to avoid web lookups entirely.

---

## How saving a link works

1. `POST /api/items` validates the URL (only `http`/`https`; credentials in URLs are rejected) and blocks localhost/private IPs unless `ALLOW_PRIVATE_URLS=true` (includes DNS lookup checks and redirect handling).
2. The URL is canonicalized and checked for duplicates in the target library. A reusable public analysis cache (`link_cache`, keyed by canonical URL) is checked first.
3. Otherwise the page is fetched and parsed:
   - **Websites/articles**: Open Graph/Twitter/meta tags, JSON-LD, readable article text extraction with clutter removal.
   - **YouTube**: oEmbed metadata plus a multi-client InnerTube player request (iOS, Android, Web, mobile web, TV/embedded fallbacks) with EU consent cookies, and watch-page `ytInitialPlayerResponse` fallback; caption tracks are fetched as JSON3 with XML fallback, and the full video description is read from `shortDescription`.
   - **TikTok**: page metadata/caption extraction and caption track (VTT) parsing when available.
   - **Instagram / Facebook**: oEmbed/metadata attempts with retries.
   - **X/Twitter**: oEmbed + page metadata.
   - **LinkedIn**: JSON-LD (`SocialMediaPosting` / `Article`) first, with meta/readable-text fallback; cleans noisy LinkedIn titles, strips "view/join" boilerplate, and accepts larger page variants (up to ~6 MB). Short `lnkd.in` links resolve through redirects.
   - **Reddit**: oEmbed (title, author, thumbnail) with the public post page as fallback, tried with crawler then browser user agents.
   - **Spotify** (tracks, albums, playlists, artists, podcasts and `spotify.link` short links): public oEmbed for title and cover; no page scraping and no audio/lyrics extraction.
   - **Direct media URLs**: kept as links for manual transcript/audio help (no media downloading).
4. Analysis produces the item fields. Links that return only preview metadata (Spotify title/cover, a Reddit title/author, a LinkedIn title/description) are saved with a **Basic summary** status and a short note, without inventing a summary when there is no readable text. If the site cannot be read at all, the item is still saved with a **Couldn't read page** status so you can add a note or retry rather than losing the link.
5. If extraction later succeeds after a failure (or via Refresh), the cached analysis is updated. HTML pages that need JavaScript to render, login walls, and bot checks (e.g. "Just a moment…", captcha pages) are detected as unreadable rather than summarized as garbage.

### Item statuses

| Status | Meaning |
| --- | --- |
| **Summary ready** | A full summary was built from enough transcript/page text. |
| **Basic summary** | Only a short description/title was available, or the platform shared preview metadata only (Spotify title/cover, Reddit title/author, LinkedIn title/description). The item is saved as partial; a short description may produce a limited summary, otherwise the status note explains what was saved. |
| **Needs transcript** | A video with no captions and too little text to summarize. Paste a transcript or upload audio. |
| **Couldn't read page** | Fetching/extracting the page failed (blocked, offline, bot check, etc.). |

---

## How Ask Your Nest works

Ask Your Nest answers questions from **saved links only** — there are no uploaded documents to index.

- **What is searched:** summaries, English translations, key points, descriptions, notes, and overlapping transcript windows (about 1,000 characters with 150-character overlap) from your accessible saved links.
- **Whose links are searched:** your own saved links plus links in groups you belong to, using the same accessibility rules as Library search. Other users' personal links, friends' libraries, and group-only links from groups you are not in are never searched. Removed group members lose access immediately.
- **Retrieval:** a question pulls up to 12 relevant saved links, at most 2 passages per link and 8 passages total, ranked by term overlap with the question (with title matches weighted higher). Transcript passages are only included when a window contains a question term.
- **Without `OPENAI_API_KEY`:** Nest replies with up to three quoted snippets from the top passages, each marked `[S1]`…; it never adds claims of its own. If nothing matches, it replies "I couldn't find anything about that in your saved links yet."
- **With `OPENAI_API_KEY`:** the question and up to 8 retrieved passages are sent to `OPENAI_MODEL` with a grounded prompt. The server strips citation refs that do not match a retrieved passage, keeps only the cited Sources, and falls back to the local quoted answer if the AI call fails or returns nothing.
- **Sources:** every reply lists clickable source cards that open `/app/item/<id>` for the saved link.
- **No indexing worker:** retrieval is computed per question from the saved links already in SQLite, so a freshly saved or refreshed link is searchable immediately.

---

## Testing

```bash
npm run typecheck   # TypeScript, no emit
npm run lint        # ESLint
npm run test        # Vitest unit + integration tests (188 tests, isolated temp SQLite DBs, no real network)
npm run test:e2e    # Production build + Playwright end-to-end tests (16 tests)
npm run test:extension  # Build the Chrome/Firefox extension targets + run extension unit tests (27 tests)
npm run test:all    # Unit/integration then E2E
```

- **Unit tests** (`tests/unit/`): URL normalization, platform detection (including LinkedIn/Reddit/Spotify hosts and short links), private-IP protection, VTT caption parsing, HTML extraction, **LinkedIn/Reddit/Spotify extractors** (JSON-LD and meta parsing, title cleanup, oEmbed, page fallback, metadata-only status and warnings), local summarizer/AI fallback, Myanmar language handling, keyword extraction, search tokenization/scoring, share payload parsing, embed URL building for YouTube/TikTok/Instagram/Facebook/X and direct media detection, Recall card building and shuffling, long-video recap extraction/AI fallback/sampling, Nest intent/topic parsing (including Ask Your Nest question routing), library ranking, URL-from-chat extraction, DuckDuckGo result parsing, bookmarklet building and tag parsing (`tests/unit/share.test.ts`), and **Ask Your Nest** pieces: `questionTokens`, local quoted answers over saved-link passages, and server-side citation validation (unknown/lowercase/duplicate `[S#]` refs) in `tests/unit/knowledge.test.ts`.
- **OAuth, extension and deployment tests**: OAuth unit + integration tests cover Google/GitHub authorize URLs, PKCE, state validation, provider profile parsing, verified-email rules, account creation/linking, cancellation errors and password-login behavior for OAuth-only accounts; `tests/unit/extension.test.ts` covers the SaveLink Saver manifest/build outputs, background save/badge/notification/context-menu flows, popup destination and prefill behavior, options page site/permission handling and privacy constraints; `tests/unit/deploy.test.ts` checks deployment/systemd/Litestream/README invariants (including the legacy backup policy), the `/api/health` route, exercises `savelink-db-tool.cjs` stage/verify/sample picking against a real temporary SQLite database (including tamper detection), and runs `bash -n` plus end-to-end backup, restore-drill and restore script tests with fake `restic`/`curl` binaries.
- **Integration tests** (`tests/integration/`): real domain code against a temporary SQLite database and a local fixture HTTP server. Covers signup/login/sessions (including username and `@username` login, auto-derived usernames, and legacy database migration) and OAuth callback/account-linking flows; group creation, invite codes, code rotation, removing members, leaving, deleting groups; **friendships** (username validation, request/accept/decline/cancel/remove lifecycle, read-only mutual access to personal links, notes and transcripts, no file-sharing fields, group-only and non-friend isolation, and immediate revocation on removal); saving articles/videos/Myanmar content and custom-title/tag quick saves; duplicate detection; cache reuse without leaking notes; partial video → transcript → complete; edit/refresh preservation; group visibility and permissions; semantic search with a stub embedder and graceful keyword fallback; **Ask Your Nest retrieval** over saved links (group-link access rules, owner isolation across users, lexical/local quoted answers with an empty API key, semantic/keyword ranking, two-passages-per-source cap, and honest no-source results).
- **End-to-end tests** (`tests/e2e/linknest.spec.ts`): drive a production build in the installed Chrome via Playwright. Flows: landing/auth guards; sign up, pick/change a username; save an article, edit title/keywords, save a note, refresh, reload, search, delete; partial video completed with a pasted transcript, searched by transcript text, and recapped on demand in Detailed (5 points) and Short (3 points) modes; direct video file playing inline with fallback links; Nest assistant greeting, library picks, suggestion-chip recap, saving a URL from chat, and mobile panel positioning above the bottom nav; **Ask Your Nest** (ask over saved links, receive a `[S1]` quoted answer with a clickable saved-link source card and the links-only wording, and an honest no-source reply for an unanswerable question); Myanmar article with Myanmar search and share-target prefill; two users in a shared group (create/rename group, invite code join, read-only permissions for someone else's link, private link isolation, member adds/edits a link, owner edits member's link, owner removes member, removed member loses access, owner deletes group, private link survives); **friends** (two accounts send, accept, cancel and decline requests by username; pending requests reveal nothing; accepted friends browse each other's read-only library, search a friend's private note, open a friend's link with a read-only note and no edit/delete/refresh controls, and lose access immediately when unfriended; no Files navigation or upload UI); top-right toast positioning on desktop (1280px) and mobile (390px); full Recall session; logout and login errors; **quick save / bookmarklet / PWA share target** (manifest `share_target` and shortcuts without a My Files shortcut, custom title & tags, permanent badges in library and detail, autosave from `/save?autosave=1&url=...`, logged-out login return with autosave, optional title/tags in the dashboard QuickAdd form).

Notes for E2E:

- `npm run test:e2e` runs `next build` first, then starts `scripts/e2e-server.mjs`. The server recreates `data/e2e.db` on every run with `OPENAI_API_KEY` forced empty, `ALLOW_PRIVATE_URLS=true`, `ASSISTANT_WEB_SEARCH=false`, and `COOKIE_SECURE=false`, and listens on `127.0.0.1:3100`.
- Playwright is configured to use the system-installed **Chrome** (`channel: "chrome"`). On a machine without Chrome, either remove `channel` and run `npx playwright install chromium`, or change it to `"msedge"`. To run the E2E server on a different port set `E2E_PORT`.
- Test fixture pages exist at `/api/test-fixtures/article`, `/api/test-fixtures/video`, and `/api/test-fixtures/burmese` and only respond when `ALLOW_PRIVATE_URLS=true`.
- The Ask Your Nest E2E flow runs with an empty `OPENAI_API_KEY`, so it exercises the local extractive path (quoted passages, `[S1]` citations, clickable source cards, and the honest no-match reply).

---

## Troubleshooting better-sqlite3

This project pins `better-sqlite3@12.11.1`. On some networks its install script (`prebuild-install`) cannot download the prebuilt binary through Node's HTTPS client, and npm then tries to compile it from source (which needs Visual Studio C++ build tools). If `npm install` fails for `better-sqlite3` or you see a native crash when opening the database:

```bash
# Skip install scripts, then download the matching prebuilt binary with curl
npm install --ignore-scripts
npm run sqlite:prebuild
```

`npm run sqlite:prebuild` checks whether `better-sqlite3` loads, and if not downloads `better-sqlite3-v<version>-node-v<ABI>-<platform>-<arch>.tar.gz` from the official GitHub release using `curl` and extracts `build/Release/better_sqlite3.node`. It needs `curl` and `tar` on your PATH (both ship with Windows 10+). `better-sqlite3@13.x` was avoided because its prebuilt binary crashed on the tested Node 22.12.0 environment.

Other quick checks:

- Use Node 22.12+ (`node -v`). Node 20 and older are not supported by the chosen `better-sqlite3` version.
- If the database seems stale, stop the server and run `npm run seed` again; delete `data/linknest.db*` to start completely fresh.

---

## Production notes

```bash
npm run build
npm run start
# Phone testing on your local network (binds all interfaces on port 8000):
npx next start -H 0.0.0.0 -p 8000
```

To deploy to **Railway Free** so it runs without keeping your PC on — **$0/month, no credit card, no PC** — push this repo to GitHub and follow **[DEPLOY.md](DEPLOY.md) section 0**: connect `satayaprakash720/savelink` on Railway, deploy with the built-in Railpack defaults, add a volume mounted at `/data`, set `DATABASE_PATH=/data/linknest.db`, `COOKIE_SECURE=true` and `NEXT_TELEMETRY_DISABLED=1`, generate a domain, and set `OAUTH_BASE_URL` to that domain if you use OAuth. No `railway.toml` is needed (Railway deprecated Config as Code for new services); `.nvmrc` pins Node 22.12.0 for Railpack.

To keep it on your own PC while exposing it through Tailscale Funnel (no hosting signup, but the PC must stay on), use the same build/start commands and see [DEPLOY.md](DEPLOY.md) section 0B. AlwaysData Free is documented in section 0A, but its signup requires credit/debit card validation — skip it if you have no card.

- **HTTPS & cookies**: sessions use an `httpOnly`, `SameSite=Lax` cookie. By default the `Secure` flag follows the request protocol (including `X-Forwarded-Proto` behind a proxy), so a production build served over plain LAN HTTP still signs phones in. Set `COOKIE_SECURE=true` to force Secure cookies behind HTTPS or `COOKIE_SECURE=false` to force them off.
- **Storage**: all app data lives in one SQLite database (`data/linknest.db` by default, WAL mode). Back up the database file (and its `-wal`/`-shm` companions, or use the SQLite backup/VACUUM INTO helper) — there are no uploaded files to back up. The app is designed for a single Node process; SQLite WAL handles concurrent reads/writes within that process.
- **Data model**: users (with unique chosen or auto-generated usernames), sessions, groups, group members, items, `link_cache`, and the legacy `shared_files`, `file_chunks`, `file_index_status`, `file_passages` tables (kept for schema and backup-tool compatibility; they stay empty). Passwords are hashed with bcrypt. Session tokens are stored hashed with a 30-day expiry.
- **No background workers**: the large-file cleanup and document-index workers were removed with the Files feature. Ask Your Nest retrieves saved-link passages on demand. On Railway Free, the service sleeps after 5–10 minutes without outbound traffic and wakes on the next request; on AlwaysData the site process stops after 30 idle minutes by default and restarts on the next request. Nothing depends on a timer staying alive; set `NEXT_TELEMETRY_DISABLED=1` on Railway so telemetry does not keep the service awake.
- **Railway Free (no card, no PC needed)**: `.nvmrc` pins Node 22.12.0. Railpack runs `npm ci`, `npm run build` and `npm run start`; the app stores its database at `/data/linknest.db` on the mounted 0.5 GB volume. Free-plan details (checked December 26, 2026): $0/month, no credit card, monthly usage credit (official docs say $5/month; some staff replies say $1/month — check the dashboard's Usage/Billing), 1 vCPU / 0.5 GB RAM per service, HTTPS on `*.up.railway.app`, and sleep after 5–10 minutes without outbound traffic. New accounts start on a 30-day Trial (one-time $5 credit, no sleeping) and must switch to Free on the Plans page before or after day 30. Built-in volume backups are unverified/unavailable on Free; use `deploy/alwaysdata/backup.cjs` over `railway ssh` (DEPLOY.md section 0.5). Live deployment of this repo on Railway is not yet verified (section 0.6).
- **AlwaysData Free (requires card validation at signup)**: the bundle built by `npm run deploy:alwaysdata:bundle` includes Linux x64 `better-sqlite3` binaries for Node.js 22, 24 and 26, maps AlwaysData's `IP`/`PORT` to Next.js, and defaults the database to `/home/<account>/savelink-data/linknest.db`. Free-plan limits (1 GB disk, 256 MB RAM, ¼ CPU, 30-minute idle sleep by default, 3-day provider backups, personal use) and the full runbook are in DEPLOY.md section 0A. AlwaysData's signup form requires validating a credit or debit card (no charge) even though its pricing page says "no credit card" — do not choose it if you have no card.
- **Legacy backup scripts**: the `deploy/` Oracle/Tailscale/Litestream/restic scripts still recognize `shared_files` and `FILE_STORAGE_DIR`; with Files removed those tables are empty and the file lists are empty, so the scripts keep working. `deploy/alwaysdata/backup.cjs` is the simple SQLite backup helper used on Railway (section 0.5) and AlwaysData (section 0A.7).
- **Secrets**: keep `.env.local` out of version control (already in `.gitignore`). The API key never reaches the browser.
- **No built-in rate limiting, email verification for password signups, or password reset.** OAuth sign-in accepts only emails the provider reports as verified, but password signups are not email-verified. Add rate limiting before exposing the app to a wide public audience, and never set `ALLOW_PRIVATE_URLS=true` on a public server.
- **Serverless hosting caveat**: a local SQLite file needs a persistent filesystem. Use a container with a mounted volume (Railway Free, mount `/data`) or a VM (Oracle), not an ephemeral serverless function without a disk, unless you swap the storage layer. On Railway Free, attach the volume before saving data.
- **Cache**: `link_cache` holds only public extracted/analyzed information keyed by canonical URL. Notes and per-user edits live only in `items`.

---

## Sign in with Google or GitHub

SaveLink supports optional OAuth sign-in alongside the existing email/username + password login. Buttons are **only rendered when both the client ID and client secret for that provider are configured**; with the env vars blank, login and signup look and work exactly as before (no OAuth buttons).

```ini
# .env.local (development) or site environment (production)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
# Public HTTPS origin used for OAuth callbacks, e.g. https://<service>.up.railway.app
OAUTH_BASE_URL=
```

### Google

1. In Google Cloud Console configure an **OAuth consent screen** (External; scopes `openid`, `email`, `profile`) and create an **OAuth client ID → Web application**.
2. Add the authorized redirect URI `https://<your-host>/api/auth/oauth/google/callback` (and `http://localhost:3000/api/auth/oauth/google/callback` for local development).
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` and restart the server. The login and signup pages now show **Continue with Google**.
4. While the consent screen is in **Testing** mode, only accounts listed as test users can sign in (Google caps this at 100 test users), which is the simplest setup for a private deployment without a custom domain.

### GitHub

1. In GitHub **Settings → Developer settings → OAuth Apps → New OAuth App**, set Homepage URL to your site and **Authorization callback URL** to `https://<your-host>/api/auth/oauth/github/callback` (create a separate app with `http://localhost:3000/api/auth/oauth/github/callback` for local development).
2. Put the client ID and generated client secret in `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` and restart the server. The login and signup pages now show **Continue with GitHub**.

### Account rules

- Only a **verified** email from the provider is accepted (GitHub checks the user's verified email addresses; Google checks `email_verified`). Unverified provider emails are rejected.
- The first OAuth sign-in creates an account with that verified email, the provider display name, and a generated unique `@username`.
- If an existing email/password account uses the same verified email, the OAuth identity is linked to that account automatically. Previously created password accounts keep working with password login.
- OAuth-only accounts have no password, so they cannot sign in through the password form.
- If the user cancels the provider consent screen, they return to the login page with a clean error message (no stack trace). `OAUTH_BASE_URL` should be set to the public HTTPS origin when running behind a proxy such as Tailscale Funnel, Railway's generated domain or AlwaysData.

---

## SaveLink Saver browser extension

**SaveLink Saver** is a Manifest V3 browser extension for **Chrome, Edge and Firefox** (desktop only) built from one codebase in `extension/`. It saves the page you are viewing to your SaveLink library without leaving the page.

### What it does

- **Keyboard shortcut:** press `Ctrl+Shift+S` (`Cmd+Shift+S` on Mac) to save the current tab instantly to **Just me** in the background — no tab is opened and the page is not reloaded. The toolbar badge flashes ✓ and a notification says **Saved to SaveLink** (or **Already saved** if the link is already in your library). If you are not signed in, the badge shows ! and the notification says **Sign in to SaveLink**; clicking it opens the SaveLink login page. To change the shortcut, use `chrome://extensions/shortcuts`, `edge://extensions/shortcuts`, or Firefox's **Manage Extension Shortcuts** (Add-ons → gear icon).
- **Toolbar popup:** click the SaveLink icon to edit the prefilled title and URL, add tags and a note, choose **Just me** or one of your groups, and click **Save to SaveLink**. The popup shows **Connected as <name>** when signed in, or a **Sign in to SaveLink** button when not. "I've signed in - check again" refreshes the connection after signing in through a new tab.
- **Right-click context menus:** **Save page to SaveLink** on a page, or **Save link to SaveLink** on a hyperlink, both save to **Just me** in the background.
- **Options page:** enter your SaveLink address (for example `https://<service>.up.railway.app` or `http://localhost:8000`) and click **Connect**. The browser asks for permission to access **only that site** (the extension requests an optional host permission for that single origin; `https://` is required for remote sites, plain `http://` only works for `localhost`/`127.0.0.1`). **Disconnect** revokes the permission and forgets the address.
- **Privacy:** the extension stores only the SaveLink site address in extension storage and talks only to that origin. It uses your existing browser session cookie (`fetch` with `credentials: "include"`) to call `GET /api/me`, `GET /api/groups` and `POST /api/items` - it never asks for or stores your SaveLink password or session token. Sign-in happens on the SaveLink site itself; OAuth sign-in works in the normal browser session too. The full policy for the site and extension is at `/privacy` (for example `https://<service>.up.railway.app/privacy`).
- **What can't be saved:** browser-internal pages (`chrome://`, `edge://`, `about:`, `moz-extension://`, view-source and similar), local `file://` URLs, and browser store pages (Chrome Web Store, Microsoft Edge Add-ons, Firefox Add-ons) are rejected with a clear message. Only `http://` and `https://` pages can be saved. The extension is desktop-only.

### Build and install

```bash
npm run extension:build     # builds both browser targets and store-ready zips
npm run test:extension      # build + extension unit tests (Vitest)
```

`npm run extension:build` writes:

- `extension/dist/chrome/` — load unpacked in **Chrome** or **Edge** (Manifest V3 service worker),
- `extension/dist/firefox/` - load in **Firefox 140+ desktop** (Manifest V3 event page, `menus` permission, `browser_specific_settings.gecko`),
- `extension/dist/savelink-saver-chrome-1.0.0.zip` and `extension/dist/savelink-saver-firefox-1.0.0.zip` — packaged archives for store submission/distribution,
- `public/extension/savelink-saver-chrome-1.0.0.zip` and `public/extension/savelink-saver-firefox-1.0.0.zip` — the same archives served by the live `/install` page.

### Free install page

`/install` (for example `https://savelink-production.up.railway.app/install`) is the public, no-payment install page for **SaveLink Saver**. It detects the visitor's browser and shows simple steps, a copy button for the SaveLink address, and direct download buttons:

- **Chrome / Edge:** free ZIP download, unzip, `chrome://extensions` or `edge://extensions`, Developer mode, **Load unpacked**.
- **Firefox 140+ desktop:** free temporary install from the ZIP through `about:debugging`.

No one is charged to install or use the extension. Microsoft Edge Add-ons and Firefox Add-ons are free to publish (the owner signs in with a free account; review time varies). The official Chrome Web Store charges a one-time developer registration fee, so Chrome users are offered the same extension as a free direct download instead. The page also points to the free bookmarklet and mobile Quick save for anyone who cannot or does not want to install an extension.

Install for testing:

- **Chrome:** open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `extension/dist/chrome`.
- **Edge:** open `edge://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `extension/dist/chrome`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and choose `extension/dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox restarts. For a persistent install use Firefox Developer Edition/Nightly with `xpinstall.signatures.required` set to `false` in `about:config` (load `extension/dist/firefox`), or sign the zip through addons.mozilla.org; release Firefox requires signed add-ons.

After installing or rebuilding the extension, open its **Settings/Options** page, enter your SaveLink address (e.g. `https://<service>.up.railway.app`, `https://<vm>.<tailnet>.ts.net`, or `http://localhost:8000`), click **Connect**, and allow access to that site only. Sign in to SaveLink in the same browser, then test with the shortcut, popup, and right-click menus. Extension files are shared between browsers in `extension/`; only the generated `extension/dist/` manifests differ.

**Browser test status:** the packaged extension logic was run in real browsers against a local SaveLink test server — Chromium 161 (29/29 checks), Microsoft Edge 159 (29/29 checks) and Firefox 162 desktop (19/19 checks). Checks covered options Connect, toolbar popup prefill and save, background shortcut save, context menus, badges, and signed-out handling. Firefox uses its `menus` namespace and port-free host permission patterns; Chrome/Edge keep port numbers. Those test runs used test-only manifests pre-granting the test site's host permission (native permission prompts and toolbar clicks cannot be automated), while the shipped zips keep the single optional site permission. Store submission (Chrome Web Store, Edge Add-ons, Firefox Add-ons) still needs the owner's store accounts; the privacy policy is live at `/privacy`, and the free `/install` page hosts direct downloads and setup steps for all three browsers.

---

## Production deployment, backups and disaster recovery

For complete step-by-step runbooks, see **[DEPLOY.md](DEPLOY.md)**. It covers:

- **Option A — Railway Free (`$0`, no card, no PC needed):** connect `satayaprakash720/savelink` on Railway, let Railpack run `npm ci` / `npm run build` / `npm run start` (Node 22.12.0 from `.nvmrc`), mount a volume at `/data`, set the database, cookie and telemetry variables, and generate a `*.up.railway.app` HTTPS domain. Free includes 1 vCPU / 0.5 GB RAM per service, a 0.5 GB volume, a monthly usage credit (dashboard is authoritative: official docs say $5/month, some staff replies say $1/month), sleep after 5–10 minutes without outbound traffic, no credit card and no overage charges. New accounts start on a 30-day Trial and must switch to Free; outbound access on unverified/Limited Trial accounts is restricted, and built-in volume backups are unverified/unavailable on Free (use `deploy/alwaysdata/backup.cjs` over `railway ssh`). Live deployment on Railway is verified (reference app: <https://savelink-production.up.railway.app>) — see DEPLOY.md sections 0.1–0.6.
- **Option B — AlwaysData Free (`$0`, requires credit/debit card validation at signup):** build the Linux bundle with `npm run deploy:alwaysdata:bundle`, upload it over SSH, create a Node.js site, and run the database backup helper on a scheduled task. Skip this if you have no card (card warning checked December 26, 2026); limits and the unverified-on-AlwaysData caveat are in DEPLOY.md section 0A.
- **Option C — Oracle Cloud Always Free:** provisioning an **Oracle Cloud Always Free Ampere A1** VM (2 OCPU / 12 GB RAM / 200 GB Boot Volume, Ubuntu 24.04), exposing the app through **Tailscale Funnel** with HTTPS while Next.js listens only on `127.0.0.1:3000`, one-command installation (`deploy/scripts/install.sh`), systemd services and timers, **Litestream** continuous SQLite replication to **Backblaze B2**, encrypted **restic** backups to **Backblaze B2 + Cloudflare R2** every 5 minutes (7 daily / 4 weekly / 6 monthly), a **weekly automated restore drill** verifying `PRAGMA integrity_check`, DB SHA-256, row counts and sample files, **Healthchecks.io** dead-man's-switch pings, **UptimeRobot** monitoring of `/api/health`, Oracle volume backups, the recovery kit, point-in-time DB recovery, and the full restore/DR procedures. Oracle signup also asks for a payment card for identity verification.
- **Option D — Your PC + Tailscale Funnel:** free and simple, no hosting signup or card, but only online while your PC is on (DEPLOY.md section 0B).

A fresh production install starts with an **empty database** (zero users, items and groups). Do not run `npm run seed` on the server.

---

## Limitations (honest list)

- **No file uploads or file sharing**: the Files page, chunked transfer, public `/share/<token>` download links, friend file lists and uploaded-document indexing have been removed. The only file picker left is the ≤25 MB audio/video transcription upload on a saved item's detail page (requires `OPENAI_API_KEY`). Saving and sharing happen through saved links, notes, groups and friends instead.
- **Platform blocking**: YouTube/TikTok/Instagram/Facebook/X frequently block automated requests or hide captions behind login or region checks. TikTok/Instagram/Facebook extraction is best-effort and may fall back to metadata only or "Couldn't read page"; YouTube transcripts depend on captions being available. LinkedIn may show an auth wall or only a title/description preview, Reddit may rate-limit or challenge automated requests, and Spotify's oEmbed exposes only the title and cover (no audio, lyrics or transcript). Metadata-only results from LinkedIn/Reddit/Spotify are saved as **Basic summary**, not failed. Nothing bypasses logins or bot protection.
- **In-page players depend on platform embed policies**: the YouTube/TikTok/Instagram/Facebook/X frames are best-effort and only work for public posts that allow embedding. A platform may show a login prompt, region warning, or blank frame when it blocks embeds; the "Not playing here?" link and **Open original** button are the fallback. SaveLink does not proxy, download, or re-host those videos, and pages that are not recognized as embeddable keep the cover linking to the original.
- **No video/audio downloading**: SaveLink does not download media from YouTube/TikTok/etc. Audio transcription needs you to upload a file (≤25 MB) on an item page and an AI key. Direct media links play in the browser from their original URL; if that URL expires or blocks hotlinking, the player may not load.
- **Long-video recaps need a transcript**: the recap panel only appears for a video whose transcript has been extracted or pasted. Without AI it is extractive (sentences picked from the transcript), so it is a gist rather than a true abstract. Recaps are generated on demand and not saved; reloading clears them.
- **Nest assistant limits**: without an AI key it is a local intent/retrieval helper, not an open-ended chatbot. With a key, AI replies can still make mistakes; they are grounded in a catalog of accessible saved items (no notes/URLs) and public web picks, but should be checked. **Ask Your Nest** answers are grounded in retrieved passages and their `[S#]` refs are validated server-side, but with a key the prose is still AI-generated and should be checked; without a key it only quotes up to three matching passages and cannot paraphrase or answer from general knowledge. Chat history is kept only in the browser tab and clears on a full reload. **Extra web picks** come from public DuckDuckGo HTML results, may be unavailable if DuckDuckGo rate-limits or the machine is offline, and can include low-quality or paywalled pages — SaveLink labels them as public results, does not guarantee "premium" access, and never bypasses paywalls or logins. Web search only runs for discovery-style requests with a topic (or the latest saved item's first keyword) and can be disabled with `ASSISTANT_WEB_SEARCH=false`.
- **Ask Your Nest limits**: retrieval covers saved-link summaries, translations, key points, descriptions, notes and transcript windows only — no uploaded documents, no OCR, no scanned PDFs, no DOCX/office files. Without `OPENAI_API_KEY` answers are extractive quotes from the top matching passages (no synthesis, no semantic matching). With a key, retrieved passage text is sent to the configured AI provider; generated answers can still be wrong, so use the `[S1]` source cards to verify. Retrieval considers up to 12 links, 2 passages per link and 8 passages per question, so very broad or long-tail questions may not find a passage that exists deep in a huge library. Group links follow group membership; other users' personal links never appear.
- **JavaScript-heavy pages**: extraction reads server HTML; pages rendered entirely in the browser may yield little text.
- **Cross-language semantic search** requires an AI key and embeddings. Without it, an English query will not match Myanmar-only text unless the words overlap or AI-generated English translation was stored. Myanmar tokenization is whitespace/chunk based (no full word segmenter).
- **Local summary quality** is intentionally simple: extractive (first sentences + heuristic action cues), not a true abstract. AI summaries are much better.
- **PWA sharing** works where the platform supports the Web Share Target API (notably installed Android Chrome); iOS Safari support is limited. The manifest share target posts to `/save`, which auto-saves shared links after login; browser support and how each app fills `url`/`text`/`title` vary. Offline mode is only a fallback page, not a full offline library, and pages are not cached for offline reading. The bookmarklet is a normal `javascript:` bookmark; some browsers or strict extension setups may block it.
- **First-run install quirks**: see the `better-sqlite3` section above.
- **Tests use local fixture pages**, not live YouTube/TikTok/Instagram/Facebook/LinkedIn/Reddit/Spotify. Embed URL building is unit-tested for every provider and direct-file playback is covered end to end, but live social frames depend on third-party sites that change and block; live behavior can vary. LinkedIn/Reddit/Spotify parsers and extractors are unit-tested with stubbed fetch responses; live sites can change their markup or rate-limit. Nest's DuckDuckGo web search is also disabled in E2E (`ASSISTANT_WEB_SEARCH=false`); its parser is unit-tested, not live search.
- **No general job queue**: link analysis happens while the save request is in flight (route max duration is 60 seconds); very slow sites may time out and be saved as "Couldn't read page". There are no background workers any more.
- **Railway Free is live-verified for the core flow**: the reference deployment at <https://savelink-production.up.railway.app> built on Railway with Railpack (Node 22.12.0), served `/api/health`, signup and login, saved a real Wikipedia article over outbound HTTPS with the built-in local summarizer, and answered Ask Your Nest with `[S1]` citations. Plan limits still come from Railway's docs and staff replies checked December 26, 2026 — $0/month, no credit card, 1 vCPU / 0.5 GB RAM per service, 0.5 GB volume, monthly usage credit (official docs say $5/month; several staff replies say $1/month), sleep after 5–10 minutes without outbound traffic, and a 30-day Trial first. Real memory use under the Free 0.5 GB cap, cold-start latency after idle sleep, the `railway ssh` backup path (port 22 was unreachable from the test network) and the Trial → Free switch have not been exercised live. See DEPLOY.md section 0.6.
- **AlwaysData Free requires a card at signup**: its registration form requires validating a credit or debit card (no charge) even though its pricing page advertises "no credit card" — checked December 26, 2026. Its documented 1 GB disk, 256 MB RAM, ¼ CPU, 30-minute idle stop and 3-day provider backups (DEPLOY.md section 0A) also have not been exercised against a live AlwaysData account. If you have no card, skip it and use Railway Free or the PC fallback.
- **Recall is self-graded and session-only**: progress is not saved between visits or synced across devices, and there is no spaced-repetition schedule. Only links that already have a summary appear as cards.
- **Notifications are transient**: pop-ups auto-dismiss after 4.5 seconds and the last three are kept; they are in-app only (no push or email notifications).
- **Security scanning**: `npm audit` reported advisories in transitive packages at install time (e.g. HTML parser and Next's bundled PostCSS); review and update dependencies as fixes become available.

---

## Project structure

```
linknest/
├─ src/
│  ├─ app/
│  │  ├─ page.tsx                     # Landing page
│  │  ├─ login/, signup/              # Auth pages (email or username login, safe ?next= return)
│  │  ├─ app/                         # Authenticated app shell
│  │  │  ├─ page.tsx                  # Home: greeting, QuickAdd, bookmarklet, stats, recents
│  │  │  ├─ library/page.tsx          # Search + filters
│  │  │  ├─ recall/page.tsx           # Recall mode (flash cards)
│  │  │  ├─ groups/page.tsx           # Create/join groups
│  │  │  ├─ groups/[id]/page.tsx      # Group hero, shared add/library, members
│  │  │  ├─ friends/page.tsx, friends/[id]/page.tsx  # Friend requests, read-only mutual library
│  │  │  └─ item/[id]/page.tsx        # Item detail (summary, transcript, audio upload, recap)
│  │  ├─ save/page.tsx                # Quick-save / bookmarklet / PWA share_target landing
│  │  ├─ api/
│  │  │  ├─ auth/{signup,login,logout}/route.ts, account/username/route.ts
│  │  │  ├─ auth/oauth/[provider]/{start,callback}/route.ts  # Google/GitHub OAuth flow
│  │  │  ├─ me/route.ts, health/route.ts  # Extension identity + uptime probe
│  │  │  ├─ chat/route.ts              # Nest assistant, learning coach, Ask Your Nest (saved links)
│  │  │  ├─ items/route.ts, items/[id]/route.ts
│  │  │  ├─ items/[id]/reprocess/route.ts, items/[id]/transcript/route.ts, items/[id]/brief/route.ts
│  │  │  ├─ groups/route.ts, groups/join/route.ts, groups/[id]/route.ts
│  │  │  ├─ groups/[id]/invite/route.ts, groups/[id]/members/[userId]/route.ts
│  │  │  ├─ friends/route.ts, friends/[id]/route.ts, friends/[id]/items/route.ts
│  │  │  └─ test-fixtures/[kind]/route.ts
│  │  ├─ globals.css, app.css, detail.css, recall.css, quick-save.css
│  │  └─ layout.tsx
│  ├─ components/                     # AppShell, AssistantDock, QuickAdd, QuickSave, BookmarkletCard,
│  │                                  # PermanentBadge, LibraryView, ItemDetail, GroupDetail, GroupsManager,
│  │                                  # FriendsManager, AuthForm, ItemCard, RecallStudio, Toast, etc.
│  ├─ lib/
│  │  ├─ db.ts, auth.ts, auth-server.ts, username.ts, groups.ts, friends.ts, items.ts, recall.ts
│  │  ├─ extract/                     # fetch, html, youtube, social, vtt, audio index helpers
│  │  ├─ analysis.ts, ai.ts, processor.ts, search.ts, url.ts
│  │  ├─ knowledge.ts                 # Ask Your Nest saved-link retrieval, local quoted answers, citation validation
│  │  ├─ assistant.ts, coach.ts, recap.ts, embed.ts, oauth.ts, oauth-shared.ts
│  │  └─ api.ts, errors.ts, format.ts, share.ts, clipboard.ts, types.ts
├─ extension/                         # SaveLink Saver source (manifest, background, popup, options, icons) + generated dist/
├─ deploy/                            # Oracle/Tailscale systemd units, env templates, backup/restore scripts, litestream.yml
│  └─ alwaysdata/                     # AlwaysData bundle builder/launcher (card at signup) + shared DB backup helper
├─ public/                            # Manifest (share_target /save, shortcuts), service worker, offline page, icons
├─ scripts/                           # seed, e2e-server.mjs, extension build + icons, sqlite prebuild
├─ tests/unit, tests/integration, tests/e2e
├─ data/                              # Local SQLite databases and logs (git-ignored)
├─ DEPLOY.md                          # $0 runbooks: Railway Free, AlwaysData (card required), Oracle Always Free, PC fallback
├─ .nvmrc                             # Node 22.12.0 pin for Railway Railpack
├─ playwright.config.ts, vitest.config.mts, next.config.ts
└─ .env.example
```

### npm scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3000. |
| `npm run build` | Production build. |
| `npm run start` | Start the production server (default port 3000). |
| `npm run seed` | Idempotently create demo users, group, and sample links (local development only). |
| `npm run deploy:alwaysdata:bundle` | Build the standalone Linux bundle for AlwaysData into `deploy/alwaysdata/dist/` (about 22 MB). AlwaysData signup requires credit/debit card validation; not needed for Railway. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint. |
| `npm run test` / `npm run test:watch` | Vitest unit + integration tests. |
| `npm run test:e2e` | Build, then Playwright E2E using the E2E server on port 3100. |
| `npm run test:all` | Unit/integration then E2E. |
| `npm run extension:build` | Build `extension/dist/chrome`, `extension/dist/firefox`, the store-ready zips and the `/install` downloads in `public/extension/`. |
| `npm run extension:icons` | Regenerate the extension PNG icons from `public/icon.svg` (needs `sharp`). |
| `npm run test:extension` | Build the extension, then run `tests/unit/extension.test.ts` with Vitest. |
| `npm run sqlite:prebuild` | Repair a missing `better-sqlite3` prebuilt binary via curl + tar. |
| `npm run icons` | Regenerate PWA PNG icons from `public/icon.svg` (needs `sharp`). |

---

## Author

**Satya Prakash**

- GitHub: [@satayaprakash720](https://github.com/satayaprakash720)
- Telegram: [@Harry_6600](https://t.me/Harry_6600)
