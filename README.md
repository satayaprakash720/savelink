# SaveLink

**Save the link. Keep the idea. Find it in seconds.**

SaveLink is a small, self-hosted "internet memory". Paste any link — a YouTube video, TikTok, Instagram reel, Facebook or LinkedIn post, Reddit thread, Spotify track, X post, or an ordinary article (English or Myanmar) — and SaveLink reads it, writes a short summary, pulls out key points and keywords, lets you add your own note, makes it all searchable, lets you share a library with friends through invite codes, and lets mutual friends browse each other's saved links, notes and files read-only.

Supported videos play **inside SaveLink** instead of redirecting you away. When you want more, the **Nest** assistant answers questions about your saved library, finds extra picks, and can save a link for you from chat. **Ask Your Nest** goes further: ask one question across your saved links, video transcripts, and uploaded documents (PDF and text-like files) and get an answer with clickable `[S1]` citations back to the source passage. Long videos with a transcript also get an on-demand **Short or Detailed recap**.

It is a complete Next.js 15 app with a local SQLite database. It works **without any paid API key**: when AI is not configured it uses a built-in extractive summarizer, local assistant, keyword search, and quoted-passage answers for Ask Your Nest. Add an OpenAI (or OpenAI-compatible) key to turn on AI summaries, assistant replies, grounded AI answers, video recaps, semantic search, and audio transcription.

It also sends **large files (3 GB, 10 GB and beyond)** from any device in parallel chunks with pause/resume, live speed and ETA. Uploads survive network drops: when the connection breaks or stalls, the task shows **Reconnecting…** and retries automatically (for as long as it takes) until the network returns, with no manual Retry needed. Files larger than 2 GB expire and are deleted 3 days after upload; files 2 GB or smaller and every saved link/video are kept permanently. Friends can download shared files without an account, and a drag-and-drop bookmarklet plus PWA share target save the video or article you are viewing in one click.

---

## Quick start

Requirements: **Node.js 22.12 or newer** and npm. (Built and tested on Node 22.12.0 on Windows.)

```bash
cd C:\Users\USER\linknest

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

All are optional for local use. Copy `.env.example` to `.env.local` and edit.

| Variable | Default | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | empty | Enables AI summaries, Nest assistant replies, grounded Ask Your Nest answers, AI video recaps, embeddings for semantic search (including uploaded-file passages), and audio transcription. Leave empty to stay fully local/free. |
| `OPENAI_MODEL` | `gpt-4o-mini` | Chat model used for summaries, recaps, the assistant, and grounded Ask Your Nest answers. |
| `OPENAI_EMBEDDING_MODEL` | `text-embedding-3-small` | Embedding model used for semantic search, including uploaded-file passage embeddings. |
| `OPENAI_TRANSCRIBE_MODEL` | `whisper-1` | Speech-to-text model for uploaded audio/video. |
| `OPENAI_BASE_URL` | OpenAI default | Point at an OpenAI-compatible endpoint if you use one. |
| `ASSISTANT_WEB_SEARCH` | `true` | When `true`, Nest can add public web picks for discovery requests and optional extra reading for learning check-ins. Set `false` to keep it library-only. |
| `GOOGLE_SEARCH_API_KEY` | empty | Optional Google Programmable Search (Custom Search JSON API) key. Needs `GOOGLE_SEARCH_CX` too. |
| `GOOGLE_SEARCH_CX` | empty | Optional Programmable Search Engine ID (`GOOGLE_CSE_ID` is accepted as an alias). When both Google values are set, Nest asks Google first ("Google picks") and falls back to public DuckDuckGo if Google fails or returns nothing. |
| `COOKIE_SECURE` | auto (from request HTTPS/`x-forwarded-proto`) | Session cookies are marked `Secure` only when the request itself is HTTPS, so production builds work over plain LAN HTTP (`http://192.168.x.x`) on phones. Set `true` to force Secure cookies or `false` to force them off. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | empty | Optional Google OAuth Web client. Both must be set for **Continue with Google** to appear on login/signup. |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | empty | Optional GitHub OAuth App. Both must be set for **Continue with GitHub** to appear on login/signup. |
| `OAUTH_BASE_URL` | derived from request | Public HTTPS origin used to build OAuth callback URLs (e.g. `https://<vm>.<tailnet>.ts.net`). Required in production behind Tailscale Funnel; without it, only localhost/127.0.0.1 HTTP or the request's own HTTPS origin is accepted for OAuth. |
| `DATABASE_PATH` | `./data/linknest.db` | SQLite database file, relative to the project root or absolute. |
| `FILE_STORAGE_DIR` | `./data/files` | Directory where uploaded file bytes are stored. Back it up together with the database. |
| `MAX_FILE_SIZE_GB` | `25` | Largest upload accepted, in GB (25 GB default). `MAX_FILE_SIZE_BYTES` takes precedence if both are set. |
| `UPLOAD_CHUNK_SIZE_BYTES` | `33554432` (32 MB) | Chunk size for multi-part uploads, from `65536` (64 KB) to `52428800` (50 MB). The default sits in the requested 10–50 MB range. |
| `LARGE_FILE_THRESHOLD_BYTES` | `2147483648` (2 GB) | Files strictly larger than this expire; files at or below it stay permanently. The UI notice always describes the 2 GB rule. |
| `LARGE_FILE_TTL_MS` | `259200000` (3 days) | Lifetime for files above the threshold, in milliseconds. |
| `FILE_CLEANUP_INTERVAL_MS` | `300000` (5 min) | How often the built-in cleanup worker runs (minimum `1000`). |
| `FILE_INDEX_INTERVAL_MS` | `15000` (15 s) | How often the built-in background document indexing worker checks for newly completed uploads (minimum `1000`). `npm run index:files` runs the same queue manually. |
| `ALLOW_PRIVATE_URLS` | `false` | **Testing only.** Allows SaveLink to fetch localhost/private IPs (needed by the E2E fixture pages). Never enable in production. |
| `NEXT_PUBLIC_DEMO_ENABLED` | unset | Shows the demo-account button in production builds. Read at build time. |

---

## What you can do

- **Save any link** from the home page, a group page, or in one click from the active tab:
  - **Dashboard / group form**: pick "Just me" or one of your groups, optionally expand **Add title & tags** to set your own title and up to 12 tags, and add a note before saving.
  - **Quick-save page (`/save`)**: paste a video or website URL, add an optional title, tags and note, and keep it permanently in your account. This page also works as the **PWA share target** (Android Chrome share menu opens `/save?...` and saves immediately) and as the **bookmarklet** landing page.
  - **Bookmarklet**: on the home page or Files page, drag **Save to SaveLink** to your bookmarks bar. Clicking it on any page or video opens `/save` with the URL and page title filled in and saves the link in one click. If you are logged out, you are sent through login and returned to the same one-click save.
- **Saved links & videos are permanent**: every saved link/video card shows a **Permanent** badge, including on its detail page and in quick-save results. Nothing expires saved links or videos.
- **Send large files at full speed**: open **Files** from the sidebar or mobile bottom nav. Drop files on the upload area or choose them from your device. Uploads are split into concurrent chunks (32 MB each by default, 8 in parallel) and the server streams every chunk request body directly to its byte offset on disk without buffering the chunk or the whole file in memory. The progress dock shows progress, uploaded bytes, shared speed in MB/s, ETA and completed chunks, and lets you pause or resume at any time. Network drops, timeouts, stalled connections and temporary server errors never stop an upload: the card switches to **Reconnecting…** and the pending start, chunk or finish request is retried automatically with exponential backoff (capped at 5 seconds), waking immediately when the browser comes back online. Stalled chunk connections are detected after 30 seconds without upload progress and retried. Only permanent problems (expired upload, missing file, session signed out, invalid request) move a task to the stopped state with Retry. Retried start requests carry a stable client key, so they reuse the same reserved upload instead of creating duplicates. Switch to Home, Library, Groups or Recall while uploading and the dock keeps the transfer running in the background; returning to Files shows the same live task. Leaving the site or closing the tab mid-upload asks for confirmation first. Downloads stream directly from storage and support standard HTTP Range requests, so download managers and browsers can resume them with no app-level throttling.
- **Your files follow your account**: files are tied to the logged-in user and appear when you log in from another device or browser. You can delete your own files at any time, and other accounts cannot list, download, share or delete them.
- **Public share links**: click **Share link** on a completed file to get a `/share/<token>` page. Anyone with the link can open that page and download the file without an account, until you delete the file or a large file expires. Each share link is unguessable and read-only.
- **Large-file expiry and cleanup**:
  - **Files larger than 2 GB** automatically expire and are deleted **3 days after upload** (`expiresAt` is stored when the upload starts). Their file cards and the public share page show a live countdown such as `Auto-deletes in 2d 14h 05m`.
  - **Files 2 GB or smaller** are kept permanently and show a **Permanent** badge.
  - Exact notice shown in the upload area and on the dashboard: *"Files larger than 2GB automatically expire and delete after 3 days. Files 2GB or smaller and saved links/videos are kept permanently."*
  - A cleanup worker starts with the Node server (`src/instrumentation.ts`) and runs every 5 minutes by default. It deletes **only** rows whose size is above the threshold and whose expiry has passed, removing both the stored bytes on disk and the database records (chunks, file, share link). Run the same job manually with `npm run cleanup:files` or from system cron.
- **Pick your own @username**: signup accepts an optional handle like `@harry` (or auto-creates one from your name with a number if taken), and Friends lets you change it later. Login accepts either your email or that username, with or without `@`. See [Demo account](#demo-account).
- **Watch videos inside SaveLink**: supported links open in an in-page player instead of redirecting — YouTube (including Shorts), TikTok, Instagram posts/reels/TV, Facebook videos, and X video posts. Direct `.mp4`, `.webm`, `.mov`, `.m4v`, and `.ogv` links use the browser's native `<video>` player. Vertical videos get a tall frame and social posts a balanced frame. A fallback link sits below the player, and the **Open original** button always remains. Unsupported pages keep the cover with an explicit "Open original" action.
- **Long-video recap**: once a video has a transcript, a **Too long to watch right now?** panel appears above the transcript. Choose **Short · 3 points** for a TL;DR plus three takeaways, or **Detailed · 5 points** for up to five. The recap is generated on demand from the transcript (AI when configured, built-in extractive fallback otherwise), is not written into the saved summary, and is not kept between page loads.
- **Nest assistant**: the **Ask Nest** button opens a small chat panel on every app page. It can answer questions from your accessible saved library, recommend library items (try "Premium picks for focus" or "What should I watch next?"), summarize a saved link, explain how SaveLink works, and save a URL you paste with `save https://…`. For discovery requests it can also show **Extra web picks** from a public DuckDuckGo search (on by default; set `ASSISTANT_WEB_SEARCH=false` to turn off). It never sees private notes or links outside your accessible library and never bypasses paywalls. Without an AI key it falls back to local intent matching and retrieval.
- **Nest learning coach**: ask something like "I want to improve my knowledge in UI design" (or use the learning-coach card on Home). Nest reads your matching saved links, personal notes and indexed file passages, then shows a structured check-in card: your level, saved items/notes/areas-covered stats, quotes from your own notes, what you already cover, the clearest gaps and concrete next steps. It works locally with a deterministic topic framework for UI/UX, web development, programming, data & AI, languages, business, productivity and general topics; with `OPENAI_API_KEY` the coaching prose is refined from those grounded materials. Optional extra reading appears as web picks: Google Programmable Search ("Google picks") when `GOOGLE_SEARCH_API_KEY` and `GOOGLE_SEARCH_CX` are set, otherwise public DuckDuckGo results, or nothing when `ASSISTANT_WEB_SEARCH=false`. The generic assistant catalog still never includes private notes or URLs; only the learning check-in reads notes/file passages for the signed-in user's own accessible items.
- **Ask Your Nest (questions across links, videos and files)**: ask a natural question such as "What does the launch checklist say about beta invites?", "When is the orchid watering schedule?", or "What did I save about deep work?". Nest searches your uploaded documents (PDF and text-like formats such as TXT, Markdown, CSV, JSON, code, HTML, SRT/VTT), saved-link summaries/key points/descriptions/notes/transcripts, and replies with inline `[S1]` citations. Every reply shows **Sources** cards under the answer: saved links open their item page, and files show `filename · p. N` for page-aware PDFs with a **Download** link. With `OPENAI_API_KEY` the answer is synthesized from the retrieved passages and citations are validated server-side; with no key Nest quotes the closest matching passages instead. File passages are strictly owner-only, group links follow the existing group access rules, and public share links never expose passages. Uploads never fail or wait because of indexing — text extraction runs in a background worker (and lazily on the first question); see [Ask Your Nest indexing](#ask-your-nest-indexing).
- **Get the idea without watching**: SaveLink extracts the page's readable text, metadata, captions, or transcript and writes a summary, key points, and action steps, with a list of searchable keywords.
- **Videos without captions**: if a video only has a title/description, SaveLink shows a **Basic summary** with a clear note and lets you paste a transcript (free) or upload audio/video for transcription (needs an AI key). It never invents a summary when there is nothing to summarize.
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
  - Accepted friends can browse each other's **personal** saved links and videos, read notes and transcripts, and download completed, non-expired uploaded files — all **read-only**. Only the owner can edit, refresh, delete, or share their items and files.
  - Friends never see each other's group-only links (group libraries stay private to their own members), and Ask Your Nest still searches only your own library.
  - Remove a friend at any time from **Friends**; access to both libraries and files is revoked immediately. Pending, declined, and cancelled requests share nothing.
- **Installable PWA**: install from the browser, with an offline fallback page. Caching is limited to static assets and public pages; authenticated HTML and API responses are never cached.
- **Languages**: interface, summaries and search work with Myanmar Unicode text; the local summarizer also keeps Myanmar sentences intact.

---

## AI on vs. off

**No key (default): free and local**

- Summaries, key points, and action steps come from a deterministic extractive summarizer over the available page text, description, or captions/transcript.
- Long-video recaps use a local extractive recap (lead sentences as a TL;DR plus spread-out key sentences).
- Nest answers with local intent detection and retrieval over accessible saved items: library search, picks, saved-link summaries, feature help, and URL saving still work. It does not make open-ended AI conversation without a key.
- The **Nest learning coach** still builds the full local check-in card (topics, matching items/notes, coverage, strengths, gaps and next steps) with no key and no network; web picks are simply skipped when web search is off.
- **Ask Your Nest still works without a key.** Uploaded documents are extracted and split into passages locally (SQLite only); questions use lexical retrieval across your own file passages and accessible saved links, and Nest replies with up to three quoted snippets and their `[S1]`… sources. It does not synthesize prose or match by meaning without a key, and embeddings are not generated.
- Keywords come from local term frequency with hashtag support (stop words removed).
- Search is keyword-based (`Keyword search` shown in the library).
- Audio/video upload transcription is disabled; pasting a transcript still works.
- Discovery requests and learning check-ins can still show web picks from public DuckDuckGo results (or Google when configured) while `ASSISTANT_WEB_SEARCH` is on; this needs outbound internet and is skipped in E2E.
- Saving a link still fetches the remote page over the network from your machine.

**With `OPENAI_API_KEY`**

- `gpt-4o-mini` (configurable) writes a short summary, key points, action steps, keywords, detects the language, and adds an English translation for non-English content. If the AI call fails, SaveLink falls back to the local summary and tells you so on the item.
- Nest assistant replies use recent chat history, your message, a catalog of up to 60 accessible saved items (title, type, platform, summary, keywords — never notes or URLs), and any public web picks. Returned item IDs are checked against your accessible library before being shown. If the AI call fails, the local assistant answers instead.
- **Nest learning coach with a key** sends the user's message, up to 10 topic-matched accessible items (including their personal notes and key points), up to 3 matching file passages, public web picks, and the deterministic baseline plan to `OPENAI_MODEL`. The model may refine the snapshot, strengths, gaps, next steps and reply, but item IDs are validated against the user's accessible items and the local plan is kept as the fallback if the call fails. Only the learning check-in path includes notes and file passages; discovery, search, summaries and the generic assistant catalog still exclude them.
- **Ask Your Nest with a key** sends the user's question plus up to 8 retrieved passages (snippets from the user's own documents and accessible links, with title and page number) to `OPENAI_MODEL` with a grounded system prompt: answer only from the supplied passages, cite them inline with `[S1]`-style refs, say when the passages don't cover the question, treat passage text as untrusted data, and reply in the user's language. The server validates every citation, strips refs that were not retrieved, keeps only cited Sources, and falls back to the local quoted answer if the AI call fails or returns nothing. Retrieved file passages are also embedded in batches (up to 400 passages per file, batch size 64) and blended with keyword matching. **Privacy:** when `OPENAI_API_KEY` is set, the text of retrieved passages (including extracted document text and link summaries/notes/transcripts) is sent to the configured AI provider to answer the question and to the embedding provider for passage embeddings; with no key, nothing leaves your machine for indexing or answering. Embedding failures are tolerated and keep the keyword index.
- AI long-video recaps read a sampled portion of the transcript (up to 18,000 characters from the start, middle, and end) and return a TL;DR plus the requested number of points. If the AI call fails, the local recap is shown instead.
- Embeddings (`text-embedding-3-small` by default) are stored per item and power semantic search, blended with keyword results. If an embedding call fails or items don't have embeddings, keyword search still works.
- Audio/video files up to 25 MB can be uploaded on an item page; they are sent to the transcription model, and the resulting transcript is summarized.
- AI usage is billed by your chosen provider. The app never sends your notes to the summary model, the generic assistant catalog, or the shared cache. Personal notes and file passages are sent to the AI provider only for the signed-in user's own **learning-coach** check-in, where you explicitly ask Nest for feedback on that topic. Public web pick titles/snippets from DuckDuckGo (or Google when configured) are sent to the assistant/coach model only so it can describe them; choose `ASSISTANT_WEB_SEARCH=false` to avoid web lookups entirely.

---

## How saving a link works

1. `POST /api/items` validates the URL (only `http`/`https`; credentials in URLs are rejected) and blocks localhost/private IPs unless `ALLOW_PRIVATE_URLS=true` (includes DNS lookup checks and redirect handling).
2. The URL is canonicalized and checked for duplicates in the target library. A reusable public analysis cache (`link_cache`, keyed by canonical URL) is checked first.
3. Otherwise the page is fetched and parsed:
   - **Websites/articles**: Open Graph/Twitter/meta tags, JSON-LD, readable article text extraction with clutter removal.
   - **YouTube**: oEmbed metadata + transcript/captions via `youtube-transcript` when available.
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

## Ask Your Nest indexing

Ask Your Nest reads three kinds of sources, all scoped to what the asking user can access:

- **Saved links (personal and joined groups)**: summary, English translation, key points, note, description, and transcript windows. Access follows the same rules as Library search, so removed members and other users' personal links never appear.
- **Uploaded documents (owner-only)**: PDFs are text-extracted page by page with [`unpdf`](https://www.npmjs.com/package/unpdf) so citations can show `filename · p. N`. Text-like files (`.txt`, `.md`, `.csv`, `.tsv`, `.json`, `.jsonl`, `.xml`, `.yaml`, `.toml`, `.ini`, `.log`, `.html`, `.css`, `.js`/`.ts`/`.tsx`/`.jsx`, Python/Java/C/C++/Go/Rust/Ruby/PHP/shell/SQL, `.srt`, `.vtt`, `.tex`, and other `text/*` MIME types) are read as UTF-8. **DOCX is not supported** (it is stored and shared normally, just not searchable).
- **Not indexed**: images, audio/video, archives, office binaries, and anything else. Scanned/image-only PDFs have no extractable text and are marked unsupported.

How it works:

1. **Upload completion** (`POST /api/files/[id]/complete`) only inserts a `pending` row in `file_index_status` and kicks the background worker; the upload response never waits for extraction and **never fails because indexing failed**. `shared_files`, downloads, and share links work exactly as before for unsupported or oversized files.
2. The in-process worker started from `src/instrumentation.ts` runs right after boot and then every `FILE_INDEX_INTERVAL_MS` (15 s default), backfilling any completed files without a status row. It also runs lazily when someone asks a question (`waitForUserIndexing` briefly drains pending work so a just-uploaded file can be found right away). Only one drain runs at a time per process.
3. Extraction splits pages into overlapping passages of about 1,000 characters (150-character overlap) and stores them in `file_passages`. When `OPENAI_API_KEY` is set, passage embeddings are generated in batches of 64 (up to 400 passages per file) and stored alongside; otherwise passages stay keyword-searchable only.
4. Deleting a file or expiring it through the cleanup worker removes its status row and passages in the same transaction (and `ON DELETE CASCADE` backs this up).
5. Run the queue manually or from cron/Task Scheduler with **`npm run index:files`** (it backfills all completed files, drains the queue, and prints status counts). It reads `.env.local` / `.env` if present.

Caps (hard limits per file) and statuses:

| Limit | Value |
| --- | --- |
| Max file size to index | 150 MB (larger files stay stored/downloadable/shareable but are not searchable) |
| Max PDF pages | 400 (remaining pages are skipped; the file is marked `partial`) |
| Max extracted characters | 500,000 (longer text is truncated; the file is marked `partial`) |
| Max passages per file | 800 |
| Max embedded passages per file | 400 (batches of 64) |

`file_index_status.status` is one of `pending`, `processing`, `ready`, `partial` (searchable, with page/character/passage caps applied), `unsupported` (not a text/PDF type, too large, empty, binary-looking, or no extractable text — e.g. a scanned PDF), or `failed` (misconfigured/invalid file or extraction error). Extracted text lives only in your local SQLite database; nothing in the index is shared through public share links.

---

## Testing

```bash
npm run typecheck   # TypeScript, no emit
npm run lint        # ESLint
npm run test        # Vitest unit + integration tests (226 tests, isolated temp SQLite DBs/files, no real network)
npm run test:e2e    # Production build + Playwright end-to-end tests (18 tests)
npm run test:extension  # Build the Chrome/Firefox extension targets + run extension unit tests
npm run test:all    # Unit/integration then E2E
```

- **Unit tests** (`tests/unit/`): URL normalization, platform detection (including LinkedIn/Reddit/Spotify hosts and short links), private-IP protection, VTT caption parsing, HTML extraction, **LinkedIn/Reddit/Spotify extractors** (JSON-LD and meta parsing, title cleanup, oEmbed, page fallback, metadata-only status and warnings), local summarizer/AI fallback, Myanmar language handling, keyword extraction, search tokenization/scoring, share payload parsing, embed URL building for YouTube/TikTok/Instagram/Facebook/X and direct media detection, Recall card building and shuffling, long-video recap extraction/AI fallback/sampling, Nest intent/topic parsing (including Ask Your Nest question routing), library ranking, URL-from-chat extraction, DuckDuckGo result parsing, large-file policy math (2 GB threshold, 3-day TTL, chunk sizing, byte/speed/ETA/countdown formatting, HTTP Range parsing, attachment headers, bookmarklet building and tag parsing), and **Ask Your Nest** pieces: file-type classification, passage chunking/overlap and page-preserving PDF text extraction (against a generated minimal PDF in `tests/fixtures/pdf.ts`), `questionTokens`, local quoted answers, and server-side citation validation (unknown/lowercase/duplicate `[S#]` refs).
- **OAuth, extension and deployment tests**: OAuth unit + integration tests cover Google/GitHub authorize URLs, PKCE, state validation, provider profile parsing, verified-email rules, account creation/linking, cancellation errors and password-login behavior for OAuth-only accounts; `tests/unit/extension.test.ts` covers the SaveLink Saver manifest/build outputs, background save/badge/notification/context-menu flows, popup destination and prefill behavior, options page site/permission handling and privacy constraints; `tests/unit/deploy.test.ts` checks deployment/systemd/Litestream/README invariants, the `/api/health` route, exercises `savelink-db-tool.cjs` stage/verify/sample picking against a real temporary SQLite database (including tamper detection), and runs `bash -n` plus end-to-end backup, restore-drill and restore script tests with fake `restic`/`curl` binaries.
- **Integration tests** (`tests/integration/`): real domain code against a temporary SQLite database and a local fixture HTTP server. Covers signup/login/sessions (including username and `@username` login, auto-derived usernames, and legacy database migration) and OAuth callback/account-linking flows; group creation, invite codes, code rotation, removing members, leaving, deleting groups; **friendships** (username validation, request/accept/decline/cancel/remove lifecycle, read-only mutual access to personal links, notes, transcripts, search and completed non-expired files, sanitized friend file metadata without share tokens, group-only and non-friend isolation, and immediate revocation on removal); saving articles/videos/Myanmar content and custom-title/tag quick saves; duplicate detection; cache reuse without leaking notes; partial video → transcript → complete; edit/refresh preservation; group visibility and permissions; semantic search with a stub embedder and graceful keyword fallback; file reservation/expiry thresholds, idempotent retried upload-init requests via the client key, concurrent/out-of-order/duplicate chunk uploads, resume metadata, completion verification, streaming downloads with Range/416 handling, public share tokens, owner isolation, manual deletion, and cleanup that deletes only expired files above the large-file threshold from disk and database; **document indexing and Ask Your Nest retrieval** (text + PDF upload indexing with page numbers, unsupported/binary files skipped while staying downloadable, lazy indexing before answering, backfill of pre-index files, owner-only file passages, group-link access rules and cross-user isolation, lexical/local answers with empty API key, stub-embedded semantic retrieval with graceful lexical fallback, two-passages-per-source cap, and passage cleanup on delete/expiry).
- **End-to-end tests** (`tests/e2e/linknest.spec.ts`): drive a production build in the installed Chrome via Playwright. Flows: landing/auth guards; sign up and save an article, edit title/keywords, save a note, refresh, reload, search, delete; partial video completed with a pasted transcript, searched by transcript text, and recapped on demand in Detailed (5 points) and Short (3 points) modes; direct video file playing inline with fallback links; Nest assistant greeting, library picks, suggestion-chip recap, saving a URL from chat, and mobile panel positioning above the bottom nav; **Ask Your Nest** (upload a text file and a PDF, ask questions, get quoted answers with `filename`/`filename · p. N` sources and a working download link, and an honest no-source reply for an unanswerable question); Myanmar article with Myanmar search and share-target prefill; two users in a shared group (create/rename group, invite code join, read-only permissions for someone else's link, private link isolation, member adds/edits a link, owner edits member's link, owner removes member, removed member loses access, owner deletes group, private link survives); **friends** (two accounts send, accept, cancel and decline requests by username; pending requests reveal nothing; accepted friends browse each other's read-only library, search a friend's private note, download a shared file, open a friend's link with a read-only note and no edit/delete/refresh controls, remain blocked from mutating items or using owner-only file routes, and lose access immediately when unfriended); top-right toast positioning on desktop (1280px) and mobile (390px); full Recall session; logout and login errors; **files** (policy notice, permanent small file badge, throttled multi-chunk large upload with progress/speed/ETA/chunk counts, background continuation across in-app navigation in the upload dock, pause/resume, automatic recovery from a network drop (shows Reconnecting with no error and finishes with matching bytes when the connection returns), live expiry countdown, share link, anonymous public download of matching bytes, HTTP Range download, username login from a fresh device, cross-user isolation and access denial); **quick save / bookmarklet / PWA share target** (manifest `share_target` and shortcuts, custom title & tags, permanent badges in library and detail, autosave from `/save?autosave=1&url=...`, logged-out login return with autosave, optional title/tags in the dashboard QuickAdd form).

Notes for E2E:

- `npm run test:e2e` runs `next build` first, then starts `scripts/e2e-server.mjs`. The server recreates `data/e2e.db` and `data/e2e-files/` on every run with `OPENAI_API_KEY` forced empty, `ALLOW_PRIVATE_URLS=true`, `ASSISTANT_WEB_SEARCH=false`, and `COOKIE_SECURE=false`, and listens on `127.0.0.1:3100`. It sets a 1 MiB large-file threshold, a 256 KiB chunk size and a 3-day TTL so multi-chunk uploads, expiring "large" files and permanent files are exercised through the real production code paths without generating gigabytes of test data. The UI notice still describes the real 2 GB / 3 days rule.
- Playwright is configured to use the system-installed **Chrome** (`channel: "chrome"`). On a machine without Chrome, either remove `channel` and run `npx playwright install chromium`, or change it to `"msedge"`. To run the E2E server on a different port set `E2E_PORT`.
- Test fixture pages exist at `/api/test-fixtures/article`, `/api/test-fixtures/video`, and `/api/test-fixtures/burmese` and only respond when `ALLOW_PRIVATE_URLS=true`.
- The Ask Your Nest E2E flow uploads a small `.txt` file and a generated two-page PDF (`tests/fixtures/pdf.ts`), then asks questions. Because the E2E server runs with an empty `OPENAI_API_KEY`, it exercises the local extractive path (quoted passages, source cards, page numbers, and download links); the background indexer or `waitForUserIndexing` makes the fresh uploads searchable.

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

- **HTTPS & cookies**: sessions use an `httpOnly`, `SameSite=Lax` cookie. By default the `Secure` flag follows the request protocol (including `X-Forwarded-Proto` behind a proxy), so a production build served over plain LAN HTTP still signs phones in. Set `COOKIE_SECURE=true` to force Secure cookies behind HTTPS or `COOKIE_SECURE=false` to force them off.
- **Storage**: metadata lives in one SQLite file (`data/linknest.db` by default, WAL mode) and uploaded file bytes live in `data/files/` (`FILE_STORAGE_DIR`). Back up the database (and its `-wal`/`-shm` companions while the server is stopped) **together with** the file storage directory, or uploaded files will be missing after a restore. The app is designed for a single Node process; SQLite WAL handles concurrent reads/writes within that process, and the built-in cleanup worker assumes one server process owns the storage directory.
- **Data model**: users (with unique chosen or auto-generated usernames), sessions, groups, group members, items, `link_cache`, `shared_files`, `file_chunks`, `file_index_status`, and `file_passages`. Uploaded bytes are not stored in SQLite — only file metadata, chunk bookkeeping, share tokens, expiry timestamps, and searchable text passages/embeddings are. Passwords are hashed with bcrypt. Session tokens are stored hashed with a 30-day expiry.
- **Files & expiry**: files larger than 2 GB (`LARGE_FILE_THRESHOLD_BYTES`) get `expires_at = upload time + 3 days`; smaller files get `NULL` (permanent). The cleanup worker registered in `src/instrumentation.ts` runs shortly after server start and then every 5 minutes, deleting only rows where `size_bytes > threshold AND expires_at <= now`, along with their disk file, chunk rows, share token, and Ask Your Nest index rows/passages. You can also run `npm run cleanup:files` from cron/Task Scheduler instead of relying on the in-process timer.
- **Document indexing**: the same instrumentation hook starts the in-process Ask Your Nest index worker; it backfills pending files after boot and drains new uploads on a timer (`FILE_INDEX_INTERVAL_MS`) or lazily on the next question. `npm run index:files` runs the same queue once from the command line (useful for cron or after restoring a database). Indexing is purely local text extraction with `unpdf`/UTF-8 decoding; snippet/passage text is only sent to the AI provider when `OPENAI_API_KEY` is configured and a question or embedding call needs it.
- **Large uploads behind a proxy**: direct Node/Next deployment has no body-size limit on the chunk endpoint (`PUT /api/files/<id>/chunk` streams the request body straight to disk at the chunk offset). If you put Nginx, Caddy, Cloudflare or another proxy in front, allow request bodies of at least `UPLOAD_CHUNK_SIZE_BYTES` (32 MB default), disable request-buffering/reduce timeouts for `/api/files/`, and keep proxy read timeouts generous. Downloads are streamed from disk with `Content-Length` and HTTP Range support, so reverse proxies can still impose their own speed limits even though SaveLink adds none.
- **Share links are bearer links**: anyone who has a `/share/<token>` URL can download that file without logging in (until the file is deleted or a large file expires). Do not share links to private files. Uploaded files are stored as-is on local disk with no virus scanning or encryption at rest.
- **Secrets**: keep `.env.local` out of version control (already in `.gitignore`). The API key never reaches the browser.
- **No built-in rate limiting, email verification for password signups, or password reset.** OAuth sign-in accepts only emails the provider reports as verified, but password signups are not email-verified. Put the app behind a reverse proxy with HTTPS (or Tailscale) and add rate limiting before exposing it to the public internet. Do not set `ALLOW_PRIVATE_URLS=true` on a public server.
- **Serverless hosting caveat**: a local SQLite file needs a persistent filesystem. Use a VPS/container with a volume, not an ephemeral serverless function, unless you swap the storage layer.
- **Cache**: `link_cache` holds only public extracted/analyzed information keyed by canonical URL. Notes and per-user edits live only in `items`.

---

## Sign in with Google or GitHub

SaveLink supports optional OAuth sign-in alongside the existing email/username + password login. Buttons are **only rendered when both the client ID and client secret for that provider are configured**; with the env vars blank, login and signup look and work exactly as before (no OAuth buttons).

```ini
# .env.local (development) or /etc/savelink/savelink.env (production)
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
# Public HTTPS origin used for OAuth callbacks, e.g. https://<vm>.<tailnet>.ts.net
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
- If the user cancels the provider consent screen, they return to the login page with a clean error message (no stack trace). `OAUTH_BASE_URL` should be set to the public HTTPS origin when running behind a proxy such as Tailscale Funnel.

---

## SaveLink Saver browser extension

**SaveLink Saver** is a Manifest V3 browser extension for **Chrome, Edge and Firefox** (desktop only) built from one codebase in `extension/`. It saves the page you are viewing to your SaveLink library without leaving the page.

### What it does

- **Keyboard shortcut:** press `Ctrl+Shift+S` (`Cmd+Shift+S` on Mac) to save the current tab instantly to **Just me** in the background — no tab is opened and the page is not reloaded. The toolbar badge flashes ✓ and a notification says **Saved to SaveLink** (or **Already saved** if the link is already in your library). If you are not signed in, the badge shows ! and the notification says **Sign in to SaveLink**; clicking it opens the SaveLink login page. To change the shortcut, use `chrome://extensions/shortcuts`, `edge://extensions/shortcuts`, or Firefox's **Manage Extension Shortcuts** (Add-ons → gear icon).
- **Toolbar popup:** click the SaveLink icon to edit the prefilled title and URL, add tags and a note, choose **Just me** or one of your groups, and click **Save to SaveLink**. The popup shows **Connected as <name>** when signed in, or a **Sign in to SaveLink** button when not. "I've signed in - check again" refreshes the connection after signing in through a new tab.
- **Right-click context menus:** **Save page to SaveLink** on a page, or **Save link to SaveLink** on a hyperlink, both save to **Just me** in the background.
- **Options page:** enter your SaveLink address (for example `https://<vm>.<tailnet>.ts.net` or `http://localhost:8000`) and click **Connect**. The browser asks for permission to access **only that site** (the extension requests an optional host permission for that single origin; `https://` is required for remote sites, plain `http://` only works for `localhost`/`127.0.0.1`). **Disconnect** revokes the permission and forgets the address.
- **Privacy:** the extension stores only the SaveLink site address in extension storage and talks only to that origin. It uses your existing browser session cookie (`fetch` with `credentials: "include"`) to call `GET /api/me`, `GET /api/groups` and `POST /api/items` — it never asks for or stores your SaveLink password or session token. Sign-in happens on the SaveLink site itself; OAuth sign-in works in the normal browser session too.
- **What can't be saved:** browser-internal pages (`chrome://`, `edge://`, `about:`, `moz-extension://`, view-source and similar), local `file://` URLs, and browser store pages (Chrome Web Store, Microsoft Edge Add-ons, Firefox Add-ons) are rejected with a clear message. Only `http://` and `https://` pages can be saved. The extension is desktop-only.

### Build and install

```bash
npm run extension:build     # builds both browser targets and store-ready zips
npm run test:extension      # build + extension unit tests (Vitest)
```

`npm run extension:build` writes:

- `extension/dist/chrome/` — load unpacked in **Chrome** or **Edge** (Manifest V3 service worker),
- `extension/dist/firefox/` — load in **Firefox** (Manifest V3 event page, `menus` permission, `browser_specific_settings.gecko`),
- `extension/dist/savelink-saver-chrome-1.0.0.zip` and `extension/dist/savelink-saver-firefox-1.0.0.zip` — packaged archives for store submission/distribution.

Install for testing:

- **Chrome:** open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `extension/dist/chrome`.
- **Edge:** open `edge://extensions`, enable **Developer mode**, click **Load unpacked**, and choose `extension/dist/chrome`.
- **Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and choose `extension/dist/firefox/manifest.json`. Temporary add-ons are removed when Firefox restarts. For a persistent install use Firefox Developer Edition/Nightly with `xpinstall.signatures.required` set to `false` in `about:config` (load `extension/dist/firefox`), or sign the zip through addons.mozilla.org; release Firefox requires signed add-ons.

After installing or rebuilding the extension, open its **Settings/Options** page, enter your SaveLink address (e.g. `https://<vm>.<tailnet>.ts.net` or `http://localhost:8000`), click **Connect**, and allow access to that site only. Sign in to SaveLink in the same browser, then test with the shortcut, popup, and right-click menus. Extension files are shared between browsers in `extension/`; only the generated `extension/dist/` manifests differ.

---

## Production deployment, backups and disaster recovery

For the complete step-by-step production runbook, see **[DEPLOY.md](DEPLOY.md)**. It covers:

- provisioning an **Oracle Cloud Always Free Ampere A1** VM (2 OCPU / 12 GB RAM / 200 GB Boot Volume, Ubuntu 24.04),
- exposing the app through **Tailscale Funnel** with HTTPS while Next.js listens only on `127.0.0.1:3000`,
- one-command installation (`deploy/scripts/install.sh`), systemd services and timers,
- **Litestream** continuous SQLite replication to **Backblaze B2**,
- encrypted **restic** backups to **Backblaze B2 + Cloudflare R2** every 5 minutes (7 daily / 4 weekly / 6 monthly for the permanent stream; two newest runs for live files > 2 GB),
- a **weekly automated restore drill** verifying `PRAGMA integrity_check`, DB SHA-256, row counts and sample file hashes,
- **Healthchecks.io** dead-man's-switch pings, **UptimeRobot** monitoring of `/api/health`, Oracle volume backups, the recovery kit, point-in-time DB recovery, and the full restore/DR procedures.

A fresh production install starts with an **empty database** (zero users, items, groups and files). Do not run `npm run seed` on the production VM.

---

## Limitations (honest list)

- **Platform blocking**: YouTube/TikTok/Instagram/Facebook/X frequently block automated requests or hide captions behind login or region checks. TikTok/Instagram/Facebook extraction is best-effort and may fall back to metadata only or "Couldn't read page"; YouTube transcripts depend on captions being available. LinkedIn may show an auth wall or only a title/description preview, Reddit may rate-limit or challenge automated requests, and Spotify's oEmbed exposes only the title and cover (no audio, lyrics or transcript). Metadata-only results from LinkedIn/Reddit/Spotify are saved as **Basic summary**, not failed. Nothing bypasses logins or bot protection.
- **In-page players depend on platform embed policies**: the YouTube/TikTok/Instagram/Facebook/X frames are best-effort and only work for public posts that allow embedding. A platform may show a login prompt, region warning, or blank frame when it blocks embeds; the "Not playing here?" link and **Open original** button are the fallback. SaveLink does not proxy, download, or re-host those videos, and pages that are not recognized as embeddable keep the cover linking to the original.
- **No video/audio downloading**: SaveLink does not download media from YouTube/TikTok/etc. Audio transcription needs you to upload a file (≤25 MB) and an AI key. Direct media links play in the browser from their original URL; if that URL expires or blocks hotlinking, the player may not load.
- **Long-video recaps need a transcript**: the recap panel only appears for a video whose transcript has been extracted or pasted. Without AI it is extractive (sentences picked from the transcript), so it is a gist rather than a true abstract. Recaps are generated on demand and not saved; reloading clears them.
- **Nest assistant limits**: without an AI key it is a local intent/retrieval helper, not an open-ended chatbot. With a key, AI replies can still make mistakes; they are grounded in a catalog of accessible saved items (no notes/URLs) and public web picks, but should be checked. **Ask Your Nest** answers are grounded in retrieved passages and their `[S#]` refs are validated server-side, but with a key the prose is still AI-generated and should be checked; without a key it only quotes up to three matching passages and cannot paraphrase or answer from general knowledge. Chat history is kept only in the browser tab and clears on a full reload. **Extra web picks** come from public DuckDuckGo HTML results, may be unavailable if DuckDuckGo rate-limits or the machine is offline, and can include low-quality or paywalled pages — SaveLink labels them as public results, does not guarantee "premium" access, and never bypasses paywalls or logins. Web search only runs for discovery-style requests with a topic (or the latest saved item's first keyword) and can be disabled with `ASSISTANT_WEB_SEARCH=false`.
- **Ask Your Nest limits**: document search covers text-based PDFs (first 400 pages / 500k characters / 800 passages) and text-like files up to 150 MB read as UTF-8 (first 500k characters, max 800 passages); larger files remain stored, downloadable and shareable but are marked non-searchable (`unsupported`), and there is no OCR so scanned/image-only PDFs and **DOCX**/office files are not indexed. Without `OPENAI_API_KEY` answers are extractive quotes from the top matching passages (no synthesis, no semantic matching), and retrieval is keyword-based rather than a full embedding model. With a key, retrieved passage text is sent to the configured AI provider for answering and for passage embeddings; generated answers can still be wrong, so the `[S1]` source cards should be used to verify. Retrieval scans up to 2,500 of the user's passages per question and may be slower for very large libraries. File passages are never visible to other accounts or through public share tokens; group links follow group membership. Indexing happens in-process on a timer and is best-effort (a crash mid-index is retried after the stale-processing window, ~10 minutes), so `npm run index:files` exists for cron/backfill. PDF extraction quality depends on how the PDF encodes its text (some fonts/encodings may yield partial or garbled text).
- **JavaScript-heavy pages**: extraction reads server HTML; pages rendered entirely in the browser may yield little text.
- **Cross-language semantic search** requires an AI key and embeddings. Without it, an English query will not match Myanmar-only text unless the words overlap or AI-generated English translation was stored. Myanmar tokenization is whitespace/chunk based (no full word segmenter).
- **Local summary quality** is intentionally simple: extractive (first sentences + heuristic action cues), not a true abstract. AI summaries are much better.
- **PWA sharing** works where the platform supports the Web Share Target API (notably installed Android Chrome); iOS Safari support is limited. The manifest share target posts to `/save`, which auto-saves shared links after login; browser support and how each app fills `url`/`text`/`title` vary. Offline mode is only a fallback page, not a full offline library or upload queue, and pages are not cached for offline reading. The bookmarklet is a normal `javascript:` bookmark; some browsers or strict extension setups may block it.
- **First-run install quirks**: see the `better-sqlite3` section above.
- **Tests use local fixture pages**, not live YouTube/TikTok/Instagram/Facebook/LinkedIn/Reddit/Spotify. Embed URL building is unit-tested for every provider and direct-file playback is covered end to end, but live social frames depend on third-party sites that change and block; live behavior can vary. LinkedIn/Reddit/Spotify parsers and extractors are unit-tested with stubbed fetch responses; live sites can change their markup or rate-limit. Nest's DuckDuckGo web search is also disabled in E2E (`ASSISTANT_WEB_SEARCH=false`); its parser is unit-tested, not live search.
- **No general job queue**: link analysis still happens while the save request is in flight (route max duration is 60 seconds); very slow sites may time out and be saved as "Couldn't read page". The only background workers are lightweight in-process timers: expired large-file cleanup and the Ask Your Nest document indexer. Uploads live in a client provider mounted in the `/app` shell, so switching between SaveLink pages (or switching browser tabs) keeps the transfer running in the floating upload dock. While the tab stays open, network drops and server timeouts are retried automatically and indefinitely, so an upload resumes on its own when the connection comes back. A full page unload cannot keep browser memory alive: SaveLink warns before leaving while an upload is active, and if you leave anyway the partial upload stays listed on the Files page so you can resume it by choosing the same file again (same name and size).
- **Large-file limits are practical, not infinite**: the default per-file limit is 25 GB (configurable), uploads are split into 32 MB chunks by default, and up to 8 chunks are sent in parallel (the browser's per-origin connection limit can cap how many transfer at once). The browser and disk must be able to hold the file. Upload progress is tracked per completed chunk, so a very slow final chunk may appear to stall until it finishes. Disk space is reserved with a sparse/truncated file at upload start, so uploads can fail early if storage is full. Resuming after a full page reload or leaving the site requires re-selecting the original file.
- **File expiry uses server time and size**: the "larger than 2 GB" rule is checked when the upload starts and again by the cleanup worker using the configured threshold. With default settings, 2 GB exactly is permanent; `2 GB + 1 byte` expires after 3 days. Changing `LARGE_FILE_THRESHOLD_BYTES` or `LARGE_FILE_TTL_MS` affects newly reserved uploads (and what cleanup considers expired/deletable); the UI notice intentionally stays at the 2 GB / 3 days wording.
- **Files are local to one server**: uploaded files are stored on the server's filesystem, not replicated. Multiple app instances or serverless deployments need shared storage plus a single cleanup owner; cross-device access works by logging into the same SaveLink server from another device.
- **No live social embed guarantee and no media downloading**: see the earlier platform/video limitations; the bookmarklet and quick-save save the page URL, title, tags and note, not the video bytes. Public share pages only distribute files users upload themselves.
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
│  │  │  ├─ page.tsx                  # Home: greeting, QuickAdd, files panel, bookmarklet, stats, recents
│  │  │  ├─ files/page.tsx            # Large-file upload, share & download manager
│  │  │  ├─ library/page.tsx          # Search + filters
│  │  │  ├─ recall/page.tsx           # Recall mode (flash cards)
│  │  │  ├─ groups/page.tsx           # Create/join groups
│  │  │  ├─ groups/[id]/page.tsx      # Group hero, shared add/library, members
│  │  │  └─ item/[id]/page.tsx        # Item detail
│  │  ├─ save/page.tsx                # Quick-save / bookmarklet / PWA share_target landing
│  │  ├─ share/[token]/page.tsx       # Public file download page (no account needed)
│  │  ├─ api/
│  │  │  ├─ auth/{signup,login,logout}/route.ts, account/username/route.ts
│  │  │  ├─ auth/oauth/[provider]/{start,callback}/route.ts  # Google/GitHub OAuth flow
│  │  │  ├─ me/route.ts, health/route.ts  # Extension identity + uptime probe
│  │  │  ├─ chat/route.ts              # Nest assistant + Ask Your Nest (grounded replies, citations, URL save, web picks)
│  │  │  ├─ items/route.ts, items/[id]/route.ts
│  │  │  ├─ items/[id]/reprocess/route.ts, items/[id]/transcript/route.ts
│  │  │  ├─ items/[id]/brief/route.ts  # On-demand long-video recap
│  │  │  ├─ groups/route.ts, groups/join/route.ts, groups/[id]/route.ts
│  │  │  ├─ groups/[id]/invite/route.ts, groups/[id]/members/[userId]/route.ts
│  │  │  ├─ files/route.ts, files/init/route.ts
│  │  │  ├─ files/[id]/route.ts, chunk/route.ts, complete/route.ts, share/route.ts, download/route.ts
│  │  │  ├─ share/[token]/download/route.ts  # Anonymous streaming/Range download
│  │  │  └─ test-fixtures/[kind]/route.ts
│  │  ├─ globals.css, app.css, detail.css, recall.css, files.css
│  │  └─ layout.tsx
│  ├─ components/                     # AppShell, AssistantDock, QuickAdd, FilesManager, FileCountdown,
│  │                                  # QuickSave, BookmarkletCard, LibraryView, ItemDetail, GroupDetail,
│  │                                  # GroupsManager, AuthForm, ItemCard, RecallStudio, Toast, etc.
│  ├─ lib/
│  │  ├─ db.ts, auth.ts, auth-server.ts, username.ts, groups.ts, items.ts, recall.ts
│  │  ├─ files.ts, file-policy.ts, file-response.ts, file-cleanup.ts, file-storage.ts
│  │  ├─ file-index.ts                # PDF/text extraction, passage chunking, index queue, optional embeddings, worker
│  │  ├─ extract/                     # fetch, html, youtube, social, vtt, index
│  │  ├─ analysis.ts, ai.ts, processor.ts, search.ts, url.ts
│  │  ├─ knowledge.ts                 # Ask Your Nest retrieval, local extractive answers, citation validation
│  │  ├─ assistant.ts, recap.ts, embed.ts, oauth.ts, oauth-shared.ts
│  │  └─ api.ts, errors.ts, format.ts, share.ts, clipboard.ts, types.ts
│  └─ instrumentation.ts              # Starts the expired large-file cleanup and document index workers on server boot
├─ extension/                         # SaveLink Saver source (manifest, background, popup, options, icons) + generated dist/
├─ deploy/                            # Oracle/Tailscale systemd units, env templates, backup/restore scripts, litestream.yml
├─ public/                            # Manifest (share_target /save, shortcuts), service worker, offline page, icons
├─ scripts/                           # seed/cleanup/index scripts, e2e-server.mjs, extension build + icons, sqlite prebuild
├─ tests/unit, tests/integration, tests/e2e, tests/fixtures (tiny multi-page PDF builder)
├─ data/                              # SQLite databases and uploaded files (git-ignored)
├─ DEPLOY.md                          # Production deployment, backup and disaster-recovery runbook
├─ playwright.config.ts, vitest.config.mts, next.config.ts
└─ .env.example
```

### npm scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Next.js dev server on port 3000. |
| `npm run build` | Production build. |
| `npm run start` | Start the production server (default port 3000). |
| `npm run seed` | Idempotently create demo users, group, and sample links. |
| `npm run cleanup:files` | Manually run the expired large-file cleanup (deletes only files > threshold past `expiresAt`, disk + DB, including their search index rows). |
| `npm run index:files` | Backfill and index completed documents for Ask Your Nest once (text/PDF extraction + optional embeddings), then print status counts. |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm run lint` | ESLint. |
| `npm run test` / `npm run test:watch` | Vitest unit + integration tests. |
| `npm run test:e2e` | Build, then Playwright E2E using the E2E server on port 3100. |
| `npm run test:all` | All tests. |
| `npm run extension:build` | Build `extension/dist/chrome`, `extension/dist/firefox` and the store-ready zips. |
| `npm run extension:icons` | Regenerate the extension PNG icons from `public/icon.svg` (needs `sharp`). |
| `npm run test:extension` | Build the extension, then run `tests/unit/extension.test.ts` with Vitest. |
| `npm run sqlite:prebuild` | Repair a missing `better-sqlite3` prebuilt binary via curl + tar. |
| `npm run icons` | Regenerate PWA PNG icons from `public/icon.svg` (needs `sharp`). |
