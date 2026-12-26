# Deploying SaveLink for $0

SaveLink no longer includes file uploads, chunked transfer, public `/share/<token>` links, or document indexing. **Ask Your Nest** now answers only from your saved links (personal links and links in groups you belong to). The SQLite schema still creates the legacy `shared_files`, `file_chunks`, `file_index_status` and `file_passages` tables so existing databases and the backup tooling below keep working; they simply stay empty.

There are three $0 paths:

| Option | Runs without your PC? | Rough effort | Notes |
| --- | --- | --- | --- |
| **A. AlwaysData Free** (section 0 below) | **Yes** | Medium | Managed Node.js hosting. 1 GB disk, 256 MB RAM, ¼ CPU, `*.alwaysdata.net` address, personal use, 3-day provider backups. Site process sleeps after 30 idle minutes by default and starts on the next request. **Not yet verified on AlwaysData** — see section 0.9. |
| **B. Oracle Cloud Always Free** (sections 1–12) | **Yes** | High | Full VM with Tailscale Funnel, Litestream, restic and monitoring. Oracle signup/availability can be a hurdle; the rest of this file is that runbook. |
| **C. Your PC + Tailscale Funnel** | No — PC stays on | Low | Free and simple, but the site is only online while your computer is awake and connected. See the note at the end of section 0. |

---

## 0. Option A — AlwaysData Free runbook (no paid plan, no PC left on)

AlwaysData Free is a managed shared host (France), not a VPS: no root, no Docker, no always-on background programs. A **Node.js site** starts when the first HTTP request arrives and stops after an idle period (30 minutes by default). That suits SaveLink's request-driven Next.js server; in-process timers are not required (there are no upload/cleanup/index workers any more).

### 0.1 Limits to know before you start

From AlwaysData's public pricing page and help docs (checked December 2026):

- **Price:** €0/month, personal use only, one free account per person.
- **Resources:** 1 GB SSD (sites, databases, backups you store, and emails share it), 256 MB RAM, ¼ CPU.
- **Address:** sites can only use the account's `*.alwaysdata.net` address on Free (a custom domain for a site needs a paid plan).
- **Backups:** AlwaysData keeps provider backups for **3 days**. Take your own database backups too (section 0.7).
- **Process lifetime:** the site process starts on the first request, stops after **30 idle minutes** by default, and restarts on the next request. Setting **Advanced → Idle time** to `0` asks AlwaysData not to stop it for inactivity, but it can still be stopped at any time (for example during maintenance), and Free does not allow 24/7 unattended programs.
- **Inactivity:** log in to `https://admin.alwaysdata.com` at least every **120 days** while the profile is under a year old (then every 6 months, then yearly). A suspended profile is deleted after 30 days.
- **Node.js:** choose Node.js **22** (recommended; 24 and 26 also work) under **Environment → Node.js** or in the site settings. The bundle ships native `better-sqlite3` binaries for Node 22, 24 and 26 only.

### 0.2 Create the account and enable access

1. Register for the **Free** plan at <https://www.alwaysdata.com/en/register/?p=2012>. Do not upgrade to a paid plan.
2. Pick an account name, e.g. `savelinkmy`. Your admin panel is <https://admin.alwaysdata.com>, your home directory is `/home/<account>/`, and your free site address will be `https://<account>.alwaysdata.net` (confirm it under **Domains**).
3. Under **Environment → Node.js**, select **22** as the default version.
4. Optional but recommended: create an SSH key on your PC (`ssh-keygen -t ed25519` in PowerShell if you do not have one), then add the **public** key (`%USERPROFILE%\.ssh\id_ed25519.pub`) in **Remote access → SSH/SFTP → SSH keys**. Never share a private key or your AlwaysData password in chat.
5. Connect over SSH: `ssh <account>@ssh-<account>.alwaysdata.net` (port 22; the same login and password work). The browser fallback is `https://ssh-<account>.alwaysdata.net` (slow, but usable).

### 0.3 Build the Linux bundle on your PC

```powershell
cd C:\Users\USER\linknest
npm run deploy:alwaysdata:bundle
```

This runs `next build` with `SAVELINK_STANDALONE=1`, producing `.next/standalone`, then packages it with `.next/static`, `public/`, `alwaysdata-server.cjs`, `backup.cjs` and Linux x64 `better-sqlite3` binaries for Node 22/24/26. Output (about 22 MB):

- `deploy/alwaysdata/dist/savelink/` — staged bundle
- `deploy/alwaysdata/dist/savelink-alwaysdata.tar.gz` — upload this

Nothing from your local `data/` folder or `.env*` files is included. The build needs `curl` and `tar` on your PATH and internet access to GitHub releases for the three SQLite binaries.

### 0.4 Upload and extract on AlwaysData

From PowerShell on your PC (replace `<account>`):

```powershell
scp deploy\alwaysdata\dist\savelink-alwaysdata.tar.gz <account>@ssh-<account>.alwaysdata.net:/home/<account>/
ssh <account>@ssh-<account>.alwaysdata.net
```

Then on the server:

```bash
mkdir -p /home/<account>/savelink
tar -xzf /home/<account>/savelink-alwaysdata.tar.gz -C /home/<account>/
node -v
node -p "process.versions.modules"   # 127 = Node 22, 137 = Node 24, 147 = Node 26
ls /home/<account>/savelink
```

The archive contains a top-level `savelink/` folder with `alwaysdata-server.cjs`, `server.js`, `backup.cjs`, `.next/`, `public/`, `node_modules/` and `native/sqlite/`.

**One-command alternative** (from Git Bash / macOS / Linux, after the site exists in AlwaysData): `bash deploy/alwaysdata/deploy.sh <account>` uploads the bundle, moves the previous `savelink/` aside to `savelink.prev.<timestamp>`, extracts the new bundle, creates `savelink-data/` and stops the old site process so the next request starts the new build.

To deploy an update later, build again, re-upload, then on the server:

```bash
mv /home/<account>/savelink /home/<account>/savelink.prev
tar -xzf /home/<account>/savelink-alwaysdata.tar.gz -C /home/<account>/
# open the site once to confirm it starts, then: rm -rf /home/<account>/savelink.prev
```

Each previous bundle is about 70 MB unpacked and the bundle ships three native SQLite builds, so remove old `savelink.prev*` folders after a successful update to stay well inside the 1 GB disk quota.

The database is stored outside the app folder at `/home/<account>/savelink-data/linknest.db` by default, so replacing `savelink/` never touches your data.

### 0.5 Create the Node.js site

In **Web → Sites → Add a site**:

| Field | Value |
| --- | --- |
| Type | **Node.js** |
| Addresses | your `<account>.alwaysdata.net` address |
| Command | `node /home/<account>/savelink/alwaysdata-server.cjs` |
| Working directory (if shown) | `/home/<account>/savelink` |
| Node.js version | **22** (or 24 / 26 — must match the default you chose) |
| Environment (optional) | see below, one `KEY=value` per line/space |
| SSL / HTTPS | enable **Force HTTPS** (AlwaysData issues certificates for its addresses) |
| Advanced → Idle time | leave `1800` (30 minutes) or set `0` to reduce cold starts |

Optional site environment:

```ini
# DATABASE_PATH=/home/<account>/savelink-data/linknest.db
# COOKIE_SECURE=true
OAUTH_BASE_URL=https://<account>.alwaysdata.net
# OPENAI_API_KEY=...
# GOOGLE_CLIENT_ID=...
# GOOGLE_CLIENT_SECRET=...
# GITHUB_CLIENT_ID=...
# GITHUB_CLIENT_SECRET=...
# ASSISTANT_WEB_SEARCH=false
# ALLOW_PRIVATE_URLS=false
```

- `alwaysdata-server.cjs` maps AlwaysData's `IP`/`PORT` to the `HOSTNAME`/`PORT` that Next.js' standalone server expects, defaults `DATABASE_PATH` to `/home/<account>/savelink-data/linknest.db`, sets `NODE_ENV=production`, and copies the matching native SQLite binary for the running Node.js version.
- Leave `ALLOW_PRIVATE_URLS` unset (never `true`) in production. `NEXT_PUBLIC_DEMO_ENABLED` is not shown on the server.
- OAuth and AI keys are optional; without an `OPENAI_API_KEY` everything works locally with the extractive summarizer and quoted-passage Ask Your Nest (no file indexing). OAuth buttons appear only when both the client ID and secret are set; callback URLs must be `https://<account>.alwaysdata.net/api/auth/oauth/<google|github>/callback`.

### 0.6 First launch and verification

Open `https://<account>.alwaysdata.net/api/health` — it should return `{"ok":true,"service":"savelink"}` with `Cache-Control: no-store`. The first request after idle may take a few seconds while AlwaysData starts the process.

Then in a browser:

1. Open `https://<account>.alwaysdata.net/signup` and create the first account (there is no demo button). **Do not run `npm run seed` on the server** — that is only for local development.
2. Save an article or video from **Home**. Confirm a summary appears and that `/app/files`, `/share/...` and file-upload buttons no longer exist.
3. Open **Nest**, ask a question about the saved link (Ask Your Nest), and confirm a `[S1]` answer with a clickable source card. Ask about something unrelated and confirm the honest "couldn't find anything" reply.
4. Create a group, generate an invite code, save a link, run a Recall session, and try the Quick Save page `/save`.
5. Optional: sign in with Google/GitHub once OAuth is configured.

If the site does not start:

- Check **Web → Sites → logs** (also `/home/<account>/admin/logs/sites/`) for the process output.
- `[alwaysdata] Missing native SQLite binary for Node ABI …` means the site's Node.js version is not 22/24/26 — change it in the site or environment settings.
- `EADDRINUSE` / binding errors: confirm the command is `node /home/<account>/savelink/alwaysdata-server.cjs` (not `npm start`) so the wrapper can bind to AlwaysData's `IP`/`PORT`.
- Check **Advanced → Processes** to confirm the site is running and see memory use.

### 0.7 Backups and restore on AlwaysData

The whole app state is the SQLite database `/home/<account>/savelink-data/linknest.db` (WAL mode). AlwaysData's 3-day provider backups are a safety net, not a full backup plan.

Create a scheduled task in **Advanced → Scheduled tasks**:

- **Command:** `node /home/<account>/savelink/backup.cjs --keep 7`
- **Frequency:** daily (pick a quiet time), add your email for error reports.

`backup.cjs` uses SQLite `VACUUM INTO` to write a consistent copy to `/home/<account>/savelink-backups/linknest-<UTC>.db` while the site is running, verifies `PRAGMA quick_check`, prints the item count, and keeps the newest 7 copies. Run it once over SSH to confirm:

```bash
node /home/<account>/savelink/backup.cjs --keep 7
ls -lh /home/<account>/savelink-backups
```

Restore a backup (replace the date/time with your file):

```bash
# 1. Stop the site process first: Web > Sites > your site > Stop (or kill it from Advanced > Processes).
# 2. Move the current database aside and install the backup
cd /home/<account>/savelink-data
dir="retired-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$dir"
for f in linknest.db linknest.db-wal linknest.db-shm; do [ -e "$f" ] && mv "$f" "$dir/"; done
cp /home/<account>/savelink-backups/linknest-<UTC>.db linknest.db
# 3. Open the site in a browser; the first request starts it again, then check /api/health and log in
```

Keep a copy off AlwaysData too (for example in your PC's Documents folder or a private cloud drive): `scp <account>@ssh-<account>.alwaysdata.net:/home/<account>/savelink-backups/linknest-*.db .` The 7 local copies share the same 1 GB disk, and a deleted account takes them with it.

### 0.8 What was verified locally (and what has not)

- Verified locally on Windows with the staged bundle booted through `alwaysdata-server.cjs` using a test `IP`/`PORT`: `/api/health`, `/login`, `/signup` and `/manifest.webmanifest` all returned 200, and `backup.cjs` produced a verified snapshot. The standalone server used about **101 MB RSS / 123 MB private memory** after those page loads, leaving roughly half of the 256 MB AlwaysData Free allowance for request work — parsing a large page could spike above that, so watch memory in **Advanced → Processes**.
- **Not yet verified on AlwaysData itself** (no account exists yet at the time of writing): actual cold-start time, RAM use under 256 MB on real traffic, link extraction on real articles/videos, and the scheduled backup task. Treat the first launch as a trial until sections 0.6–0.7 pass.
- If AlwaysData's 256 MB RAM or idle stops get in the way, fall back to Option B (Oracle Always Free) or Option C (your PC + Tailscale Funnel, which needs the PC on).

### 0.9 Fallback — your PC + Tailscale Funnel

If AlwaysData is too tight, or while waiting for an account, you can serve SaveLink from your own computer for $0 with Tailscale Funnel (`npm run build`, `npm run start`, then `tailscale funnel 3000`). Requests work from any device at your `https://<machine>.<tailnet>.ts.net` address, but only while your PC is on and online. In that setup set `COOKIE_SECURE=true` and `OAUTH_BASE_URL=https://<machine>.<tailnet>.ts.net` in `.env.local` (or your environment), and keep `ALLOW_PRIVATE_URLS=false`.

---

## Option B — Oracle Cloud Always Free runbook (sections 1–12)

This is the runbook for running SaveLink on a single **Oracle Cloud Always Free Ampere A1** VM (**2 OCPU / 12 GB RAM / 200 GB Boot Volume**, **Ubuntu 24.04** arm64) with:

- public HTTPS through **Tailscale Funnel** (no open application ports),
- continuous SQLite replication with **Litestream** to **Backblaze B2**,
- encrypted **restic** snapshots to **Backblaze B2** and **Cloudflare R2** every 5 minutes,
- a **Weekly restore drill** that restores the latest database and sample files and verifies them,
- dead-man's-switch monitoring with **Healthchecks.io** and uptime checks with **UptimeRobot**,
- **Oracle volume backups** as a last-resort whole-disk copy.

The first launch is a **fresh start**: the database is created empty with zero users, items, groups and files. Do not run `npm run seed` on the VM. The current 5.4 GB working set fits in the free tiers for roughly **$0/month**.

All deployment assets live in `deploy/`:

| File | Purpose |
| --- | --- |
| `deploy/scripts/install.sh` | One-time VM bootstrap (Node 22, Litestream, Tailscale, restic, user, app build, systemd units). |
| `deploy/scripts/savelink-db-tool.cjs` | Consistent SQLite snapshot, file staging/classification, verification, sample picking. |
| `deploy/scripts/savelink-backup` | 5-minute backup run (B2 + R2), `--init` creates restic repositories. |
| `deploy/scripts/savelink-restore-check` | Weekly restore drill (latest DB + sample files, both providers). |
| `deploy/scripts/savelink-restore` | Full disaster-recovery restore into a data directory. |
| `deploy/litestream.yml` | Litestream v0.5 config (installed to `/etc/litestream.yml`). |
| `deploy/systemd/*.service`, `*.timer` | Services and timers (installed to `/etc/systemd/system/`). |
| `deploy/env/savelink.env.example` | App environment (installed to `/etc/savelink/savelink.env`). |
| `deploy/env/backup.env.example` | Backup/Litestream/monitoring environment (installed to `/etc/savelink/backup.env`). |
| `deploy/alwaysdata/` | Option A bundle builder (`build-bundle.mjs`), site launcher (`alwaysdata-server.cjs`) and DB backup helper (`backup.cjs`). |

> **Files feature removed:** SaveLink no longer uploads, stores, shares or indexes files (section 0). The Oracle scripts and `deploy/env/savelink.env.example` still understand the legacy `shared_files`/`file_chunks` schema and `FILE_STORAGE_DIR`; with the feature removed those tables stay empty and the file set is empty, so the same backup and restore commands keep working. On AlwaysData use `deploy/alwaysdata/backup.cjs` instead (section 0.7).

---

## 1. Architecture and what is protected

```text
Browser / SaveLink Saver extension
        │  HTTPS (443)
        ▼
Tailscale Funnel  https://<vm>.<tailnet>.ts.net
        │  proxies to 127.0.0.1:3000
        ▼
savelink.service (Next.js, user savelink)
  ├─ /srv/savelink/data/linknest.db   SQLite (WAL)
  └─ /srv/savelink/data/files/        uploaded file bytes

litestream.service ── continuous DB replication ──► Backblaze B2 (private bucket)

savelink-backup.timer (every 5 minutes)
  └─ consistent DB snapshot + files
       ├─ tag permanent -> restic ──► Backblaze B2
       └─ tag large     -> restic ──► Backblaze B2
       └─ (same two streams) ────────► Cloudflare R2

savelink-restore-check.timer (weekly, Sun 04:00 UTC)
  └─ restore latest permanent snapshot from B2 and R2 to temp
       ├─ PRAGMA integrity_check, DB SHA-256, table row counts
       ├─ manifest vs restored DB cross-check
       └─ sample file SHA-256 vs live files on disk
```

The app listens on `127.0.0.1:3000` only. **Tailscale Funnel** terminates public HTTPS on port 443 and proxies to the local Next.js server, so port 3000/8000 never needs to be opened in the Oracle security list or NSG.

### Retention policy

| Stream | Contents | restic selection | Retention |
| --- | --- | --- | --- |
| `permanent` | Consistent `linknest.db` snapshot, `manifest.json`, and all complete uploaded files **2 GB or smaller** | `--tag permanent --host savelink` | **7 daily, 4 weekly, 6 monthly** (`--keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune`) |
| `large` | `manifest.json` plus complete uploaded files **larger than 2 GB** that are still live (`expires_at` is NULL or in the future) | `--tag large --host savelink` | `--keep-last 2 --prune` (the two newest runs) |

Both streams are written to **Backblaze B2** and **Cloudflare R2** on every run. restic deduplicates and encrypts snapshots client-side; `--prune` removes data that no snapshot references any more.

Files larger than 2 GB (`LARGE_FILE_THRESHOLD_BYTES=2147483648`) expire 3 days after upload and the app's cleanup worker deletes their bytes. They are intentionally **not** part of the 7/4/6 long-term history: they only live in the two most recent `large` snapshots. With backups every 5 minutes, an expired or deleted large file disappears from the `large` stream within about 10 minutes and is pruned. A file exactly 2 GB is permanent; `2 GB + 1 byte` expires.

> If you change `LARGE_FILE_THRESHOLD_BYTES` or the 3-day TTL, update it in **both** `/etc/savelink/savelink.env` (the app's upload policy) and `/etc/savelink/backup.env` (backup classification), then restart `savelink` and litestream/backup units. The defaults are already set in both templates.

---

## 2. Prerequisites and accounts

Create these accounts first (all have a free tier; only OAuth is optional):

1. **Oracle Cloud** account with Always Free resources available.
2. **Tailscale** account (Personal plan is enough). In the Tailscale admin console enable **HTTPS certificates** and **Funnel** for the tailnet when prompted.
3. **Backblaze B2** account with two private buckets:
   - `savelink-litestream` for Litestream (continuous DB replica),
   - `savelink-backups` for restic snapshots (prefix `savelink`).
   Keep **Object Versioning disabled** on these buckets unless you add a lifecycle rule, otherwise pruned/deleted backup files remain as hidden versions and count toward storage.
4. **Cloudflare R2** account with a private bucket `savelink-backups`.
5. **Healthchecks.io** account (two checks: backup + restore drill).
6. **UptimeRobot** account (one HTTP monitor).
7. Optional: **Google Cloud** project for Google sign-in and a **GitHub** OAuth App.

### Create the Oracle Cloud VM

1. In the Oracle Cloud Console choose a home region and create an instance:
   - Shape: **VM.Standard.A1.Flex** (Ampere A1), **2 OCPU**, **12 GB memory**.
   - Image: **Ubuntu 24.04** (aarch64/arm64).
   - Boot volume: up to **200 GB** (the Always Free block volume storage allowance; leaving headroom lets you use 4 OCPU later if you want).
   - Add your SSH public key.
2. Networking: put the instance in a public subnet so it gets a public IPv4 for initial SSH, and attach a security list / NSG with:
   - Ingress SSH (TCP 22) **from your own IP only** (or use Tailscale SSH / Oracle Cloud Shell instead),
   - remove the default `0.0.0.0/0` rules for ports 80, 443, 3000 and 8000 — Funnel does not need any inbound port,
   - egress allow all (needed for Tailscale, B2, R2, GitHub/Google, apt/npm).
3. Optional hardening: restrict SSH further after Tailscale is connected (`sudo tailscale up --ssh`), keep OS updates on (`unattended-upgrades`).

Then SSH in and get the code onto the VM:

```bash
ssh ubuntu@<vm-public-ip>

# Option A: clone your repository (use a deploy key or PAT if private)
git clone <your-repo-url> savelink
cd savelink

# Option B: copy the checkout from your computer instead of git
# rsync -az --exclude node_modules --exclude .next --exclude data --exclude .git \
#   ./linknest/ ubuntu@<vm-public-ip>:/home/ubuntu/savelink/
```

---

## 3. Install SaveLink on the VM

From the repository checkout on the VM (the script must run as root):

```bash
sudo bash deploy/scripts/install.sh
```

`install.sh` is safe to re-run and **never overwrites** `/etc/savelink/*.env`, `/etc/savelink/restic-password` or `/srv/savelink/data`. It:

1. installs OS packages (`curl`, `gnupg`, `rsync`, `openssl`, `build-essential`, `python3`, `restic`, `sqlite3`),
2. installs **Node.js 22** if the current Node is older than 22,
3. installs **Litestream 0.5.21** (link `/usr/local/bin/litestream`), **Tailscale** if missing,
4. creates the system user `savelink` and directories `/srv/savelink/{app,data,backup-stage}`, `/var/cache/savelink-backup`, `/etc/savelink`,
5. copies the checkout to `/srv/savelink/app` (excluding local `data/`, `.env*`, `node_modules`, `.next`), runs `npm ci` and `npm run build`,
6. installs scripts into `/usr/local/bin/` and units into `/etc/systemd/system/`, plus `/etc/litestream.yml`,
7. creates `/etc/savelink/savelink.env` and `/etc/savelink/backup.env` from the templates (`chmod 0600`),
8. generates a random 32-byte **restic repository password** at `/etc/savelink/restic-password` (`chmod 0600`),
9. if you pass `TAILSCALE_AUTHKEY` and `TAILSCALE_HOSTNAME`, connects Tailscale during install:

   ```bash
   # Optional non-interactive Tailscale login (auth key from the Tailscale admin console)
   sudo TAILSCALE_AUTHKEY=tskey-auth-... TAILSCALE_HOSTNAME=savelink-vm \
     bash deploy/scripts/install.sh
   ```

Services are **not** started by the installer; finish the configuration below first.

### Connect Tailscale and turn on Funnel

If you did not pass `TAILSCALE_AUTHKEY`, connect interactively (the printed URL opens a browser login):

```bash
sudo tailscale up
sudo tailscale status          # note this machine's DNS name: <vm>.<tailnet>.ts.net
```

Enable HTTPS certificates and Funnel in the Tailscale admin console if not already enabled, then:

```bash
# Public HTTPS on https://<vm>.<tailnet>.ts.net -> http://127.0.0.1:3000
sudo tailscale funnel --bg 3000
tailscale funnel status
```

The first Funnel command may print a confirmation URL to enable Funnel for the tailnet; open it once as the tailnet admin. Verify with `curl -fsS https://<vm>.<tailnet>.ts.net/api/health` once the app is started (step 6).

> **Private alternative:** if only devices on your tailnet (and the extension on those devices) need access, use `sudo tailscale serve --bg 3000` instead of Funnel. You then get `https://<vm>.<tailnet>.ts.net` reachable only through Tailscale. Funnel is required if you want public `/share/<token>` links or access from devices without Tailscale.

---

## 4. Configure the app (`/etc/savelink/savelink.env`)

Edit as root (or via `sudo nano`):

```bash
sudo nano /etc/savelink/savelink.env
```

Keep `NODE_ENV=production`, `DATABASE_PATH=/srv/savelink/data/linknest.db`, `FILE_STORAGE_DIR=/srv/savelink/data/files`. Set:

```ini
OAUTH_BASE_URL=https://<vm>.<tailnet>.ts.net
COOKIE_SECURE=true
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
```

`OAUTH_BASE_URL` is the public origin used for OAuth callback URLs; with it set to your Funnel HTTPS origin, OAuth is allowed there even though the Node process itself sees HTTP on localhost. Leave `OPENAI_API_KEY` empty to stay free/local, and never enable `ALLOW_PRIVATE_URLS` or `NEXT_PUBLIC_DEMO_ENABLED` in production.

The file is read by systemd as root, so `chmod 0600` is fine. Restart the app after changes:

```bash
sudo systemctl restart savelink
```

### Google OAuth setup

1. Go to **Google Cloud Console → APIs & Services → OAuth consent screen**:
   - User type: **External**.
   - App name: SaveLink, support email and developer contact of your choice.
   - Scopes: `openid`, `email`, `profile` (the app reads the verified email and basic profile only).
   - While publishing status is **Testing**, add your Google accounts under **Test users**. Testing mode is capped at **100 test users** and is the simplest setup when you do not have a custom domain. Without a custom domain, staying in Testing mode with your own accounts as test users is recommended; publishing to Production may require domain/branding verification depending on Google's current rules.
2. Go to **Credentials → Create credentials → OAuth client ID → Web application**:
   - Authorized JavaScript origin (optional): `https://<vm>.<tailnet>.ts.net`
   - **Authorized redirect URI:** `https://<vm>.<tailnet>.ts.net/api/auth/oauth/google/callback`
   - For local development on your own computer, create a second Web client (or add) `http://localhost:3000/api/auth/oauth/google/callback` and `http://localhost:8000/api/auth/oauth/google/callback`.
3. Put the **Client ID** and **Client secret** into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `/etc/savelink/savelink.env` and restart `savelink`.

### GitHub OAuth setup

1. Go to **GitHub → Settings → Developer settings → OAuth Apps → New OAuth App** (or create one under an organization).
   - Application name: SaveLink
   - Homepage URL: `https://<vm>.<tailnet>.ts.net`
   - **Authorization callback URL:** `https://<vm>.<tailnet>.ts.net/api/auth/oauth/github/callback`
   - For local development, use a separate OAuth App with callback `http://localhost:3000/api/auth/oauth/github/callback` (or `http://localhost:8000/...`).
2. Register the app, generate a **Client secret**, and put **Client ID** and secret into `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `/etc/savelink/savelink.env`, then restart `savelink`.

### How OAuth behaves

- The **Continue with Google** and **Continue with GitHub** buttons appear on `/login` and `/signup` only when **both** the client ID and client secret for that provider are set. Unset providers show no button; email/password login is unchanged.
- First OAuth sign-in auto-creates an account using the provider's **verified** email, display name and a generated unique `@username`.
- If an existing email/password account has the same verified email, the OAuth identity is linked to it. Unverified provider emails are rejected.
- OAuth-only accounts have no usable password, so they cannot sign in through the password form.
- Cancelling the provider consent screen returns to the login page with a clean, non-technical error message.

---

## 5. Configure backups and monitoring (`/etc/savelink/backup.env`)

Gather the credentials first, then edit:

```bash
sudo nano /etc/savelink/backup.env
```

### Backblaze B2 (Litestream + restic)

1. Create private buckets `savelink-litestream` and `savelink-backups` (keep default encryption and no public access).
2. Note the **Endpoint** shown on the bucket details page, e.g. `s3.us-west-004.backblazeb2.com` (region portion `us-west-004`).
3. Create one **Application Key** restricted to `savelink-litestream` (capabilities: list/read/write; Litestream needs list buckets or at least list/read/write on its bucket) and another key restricted to `savelink-backups` (read/write/delete/list). Avoid the master key.
4. Fill in:

   ```ini
   LITESTREAM_ACCESS_KEY_ID=<litestream-bucket key id>
   LITESTREAM_SECRET_ACCESS_KEY=<litestream-bucket application key>
   LITESTREAM_BUCKET=savelink-litestream
   LITESTREAM_ENDPOINT=s3.us-west-004.backblazeb2.com
   LITESTREAM_PATH=linknest/linknest.db

   RESTIC_B2_REPOSITORY=s3:s3.us-west-004.backblazeb2.com/savelink-backups/savelink
   RESTIC_B2_ACCESS_KEY_ID=<backups-bucket key id>
   RESTIC_B2_SECRET_ACCESS_KEY=<backups-bucket application key>
   ```

   The restic repository format is `s3:<endpoint>/<bucket>/<prefix>`.

### Cloudflare R2 (second restic copy)

1. In Cloudflare Dashboard → **R2 Object Storage**, create a private bucket `savelink-backups` and note your **Account ID**.
2. Create an **R2 API Token** with **Object Read & Write** permission scoped to that bucket. Note the **Access Key ID** and **Secret Access Key** (the secret is shown once).
3. Fill in:

   ```ini
   RESTIC_R2_REPOSITORY=s3:https://<ACCOUNT_ID>.r2.cloudflarestorage.com/savelink-backups/savelink
   RESTIC_R2_ACCESS_KEY_ID=<R2 access key id>
   RESTIC_R2_SECRET_ACCESS_KEY=<R2 secret access key>
   RESTIC_R2_REGION=auto
   ```

### restic password

`install.sh` generated `/etc/savelink/restic-password` and `backup.env` points to it via `RESTIC_PASSWORD_FILE=/etc/savelink/restic-password`. **Copy it into your password manager now** (see the Recovery kit in section 10). Both B2 and R2 repositories use this password. If you lose it, every restic snapshot is unrecoverable; if you change it, you must keep the old password and the old repositories readable.

### Healthchecks.io dead-man switches

Create two checks in Healthchecks.io (both use the simple ping URL form `https://hc-ping.com/<uuid>`):

| Check | Schedule | Grace | Pinged by |
| --- | --- | --- | --- |
| `SaveLink backup` | Period **5 minutes** (or cron `*/5 * * * *`) | **10 minutes** | `savelink-backup` every 5 minutes: GET `<url>/start`, GET `<url>` on success, GET `<url>/fail` on failure |
| `SaveLink restore drill` | Cron weekly Sunday 04:00 UTC (`0 4 * * 0`) | e.g. **12 hours** | `savelink-restore-check` weekly: `/start`, success ping, `/fail` on failure |

Set the ping URLs in `backup.env`:

```ini
HEALTHCHECKS_BACKUP_PING_URL=https://hc-ping.com/<backup-check-uuid>
HEALTHCHECKS_RESTORE_PING_URL=https://hc-ping.com/<restore-check-uuid>
```

Configure email/Slack/webhook notifications in Healthchecks.io. Because Healthchecks alerts when pings **stop arriving**, a dead VM, dead timer, failed backup or broken network all trigger an alert; failed runs also send an explicit `/fail` ping.

### UptimeRobot

Create an **HTTP(S) monitor** in UptimeRobot:

- URL: `https://<vm>.<tailnet>.ts.net/api/health`
- Interval: 5 minutes (free plan default)
- Expected: HTTP 200 and keyword `"ok":true` (or at least the keyword `"service":"savelink"`). `/api/health` is unauthenticated, does not touch the database, and is served with `Cache-Control: no-store`.

Optionally add a second keyword monitor on `https://<vm>.<tailnet>.ts.net/login` for the word `SaveLink`. UptimeRobot catches a dead server, broken Funnel/Tailscale, or failed HTTPS certificate; Healthchecks catches missing/failed backups and restore drills.

---

## 6. Initialise restic and start everything

```bash
# 1. Initialise both restic repositories (or report them ready if they already exist)
sudo /usr/local/bin/savelink-backup --init

# 2. Start the app and continuous database replication
sudo systemctl enable --now litestream savelink

# 3. Enable the 5-minute backup timer and weekly restore drill timer
sudo systemctl enable --now savelink-backup.timer savelink-restore-check.timer

# 4. Check status
systemctl status savelink litestream --no-pager
systemctl list-timers 'savelink*' --all --no-pager
```

- `savelink.service` runs as `savelink`, starts `/usr/bin/node /srv/savelink/app/node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000`, and reads `/etc/savelink/savelink.env`.
- `litestream.service` runs as `savelink` with `/etc/savelink/backup.env` and `/etc/litestream.yml`, replicating `/srv/savelink/data/linknest.db` to B2.
- `savelink-backup.timer` fires `savelink-backup.service` every 5 minutes (first run 2 minutes after boot, `Persistent=true`).
- `savelink-restore-check.timer` fires `savelink-restore-check.service` weekly on **Sunday 04:00 UTC** plus up to 30 minutes random delay (`Persistent=true`).

Run the first backup and restore drill manually:

```bash
sudo systemctl start savelink-backup.service
sudo journalctl -u savelink-backup.service -n 50 --no-pager

sudo systemctl start savelink-restore-check.service
sudo journalctl -u savelink-restore-check.service -n 80 --no-pager
```

Or run the scripts directly as root with the same environment: `sudo -i` then `set -a; . /etc/savelink/backup.env; set +a; /usr/local/bin/savelink-backup`. The backup prints a one-line JSON summary (`staged: {...}`) and logs `SaveLink backup OK` on success; the restore drill logs `[b2] verified: {...}`, `[r2] verified: {...}` and `restore drill PASSED`.

---

## 7. Verification checklist

Run through these after enabling services and after any restore:

```bash
# Local health (no auth, no DB)
curl -fsS http://127.0.0.1:3000/api/health
# {"ok":true,"service":"savelink"}

# Public health through Tailscale Funnel (200 + same JSON)
curl -fsS https://<vm>.<tailnet>.ts.net/api/health

# Pages
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login    # 200
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/signup   # 200

# Service + timer health
systemctl status savelink litestream --no-pager
systemctl list-timers 'savelink*' --all --no-pager
journalctl -u savelink -n 50 --no-pager
journalctl -u litestream -n 50 --no-pager
journalctl -u savelink-backup -n 30 --no-pager
journalctl -u savelink-restore-check -n 30 --no-pager

# Fresh database has no users yet
sudo sqlite3 /srv/savelink/data/linknest.db 'SELECT COUNT(*) AS users FROM users;'

# Confirm the app is only listening on loopback
ss -ltnp | grep -E ':3000|:8000' || true
```

Then check in a browser:

1. Open `https://<vm>.<tailnet>.ts.net/login` — the page loads and **no demo button** is shown.
2. If Google/GitHub env values are set, the **Continue with Google** / **Continue with GitHub** buttons appear; sign in once with each configured provider (creates a verified user). If values are blank, those buttons are hidden and email/password signup works.
3. Sign out and confirm password login cannot access an OAuth-only account.
4. Save a link in the app; wait up to 5 minutes (or run `sudo systemctl start savelink-backup.service`) and check the backup journal + Healthchecks.io check history.
5. Confirm restic snapshots exist for **both** providers. To inspect a repository manually:

   ```bash
   sudo bash -c '
     set -a; . /etc/savelink/backup.env; set +a
     export RESTIC_REPOSITORY="$RESTIC_B2_REPOSITORY"
     export AWS_ACCESS_KEY_ID="$RESTIC_B2_ACCESS_KEY_ID"
     export AWS_SECRET_ACCESS_KEY="$RESTIC_B2_SECRET_ACCESS_KEY"
     restic snapshots --tag permanent --latest 1
   '
   ```

   (Swap the `RESTIC_B2_*` variables for `RESTIC_R2_*` and add `AWS_DEFAULT_REGION=auto` for R2.)
6. Confirm Healthchecks.io shows recent pings for both checks and UptimeRobot shows the monitor up.
7. Install/configuring the **SaveLink Saver** extension against the public URL (see README) and test the shortcut/right-click save.
8. Check the first restore drill result in `journalctl` and Healthchecks.io.

---

## 8. How the backup and restore drill work

### 5-minute backup (`savelink-backup.service` → `savelink-backup`)

1. Healthchecks ping `/start`; `flock` on `/run/lock/savelink-backup.lock` makes an overlapping run exit immediately without touching data or pings (the held run continues normally, and the next timer tick retries).
2. `savelink-db-tool.cjs stage` opens `linknest.db` with `better-sqlite3` and uses its online `backup()` API to create a **transactionally consistent snapshot** into `/srv/savelink/backup-stage/permanent/linknest.db` while the live app keeps serving writes. The snapshot is switched to `journal_mode=DELETE` so it is one standalone file (no `-wal`/`-shm`), then checked with `PRAGMA integrity_check`.
3. `stage` records every table's row count and the snapshot DB **SHA-256** in `permanent/manifest.json`, and lists complete uploaded files (`shared_files.status = 'complete'`) in `manifest.json`:
   - `size_bytes <= threshold` → `permanent/files/<storage_name>`,
   - `size_bytes > threshold` and live (`expires_at IS NULL OR expires_at > now`) → `large/files/<storage_name>`,
   - expired large files and rows still `uploading` are skipped.
   Files are **hardlinked** into the staging tree so a run does not copy gigabytes; if staging is on another filesystem it falls back to a copy. Hardlinks keep the bytes readable for restic even if the app deletes the live file mid-backup.
   A complete DB row whose file is missing, has the wrong size, or has an unsafe `storage_name` fails the whole backup loudly (and pings `/fail`) instead of silently omitting data.
4. For each provider (`b2`, then `r2`):
   - `restic backup --host savelink --tag permanent /srv/savelink/backup-stage/permanent`
   - `restic forget --tag permanent --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune`
   - `restic backup --host savelink --tag large /srv/savelink/backup-stage/large`
   - `restic forget --tag large --keep-last 2 --prune`
5. On success the script pings Healthchecks success with a summary. Any failure pings `/fail`, logs `backup FAILED`, and exits non-zero. Restic caches live in `/var/cache/savelink-backup`.

Backups run every 5 minutes, so the ordinary snapshot RPO is at most about 5 minutes. Litestream replicates SQLite changes continuously for a much smaller **DB** RPO.

### Weekly restore drill (`savelink-restore-check.service` → `savelink-restore-check`)

Every Sunday at 04:00 UTC (plus up to 30 minutes random delay), for **each provider independently (B2 and R2)** the drill:

1. finds the latest snapshot with tag `permanent` (restores only into a throwaway `mktemp -d` directory; live data is never touched),
2. restores `linknest.db` and `manifest.json`,
3. picks up to **5 sample files** with a **512 MB** total budget using a deterministic rule (smallest, largest, then evenly spaced middle files; always at least one file when the manifest has files),
4. restores those sample files from the same snapshot,
5. runs `savelink-db-tool.cjs verify`:
   - `PRAGMA integrity_check` on the restored DB,
   - DB **SHA-256** against the manifest,
   - every table's **row count** against the manifest (and no missing/extra tables),
   - manifest file entries against the restored `shared_files` rows (id, user, size, expiry),
   - restored sample files exist with the expected size, and their **SHA-256** compared with the live file on disk,
6. logs the verification summary and cleans up the temp directory; success pings the restore Healthchecks URL, any failure pings `/fail` and fails the unit.

If a live sample file has already been deleted, verification records `live_hash_missing` instead of failing; if the live file exists but differs from the restored backup, the drill fails. This is intentional (the backup may still be good when a live file was deleted), and the summary shows how many were compared. The drill does not test every file: it is a fast weekly end-to-end proof that snapshots are readable, decryptable, consistent and restorable; full restores check every restored file's size and all DB rows.

---

## 9. Restore procedures

### A. Full restore on the same VM (`savelink-restore`)

Use this when the DB is corrupt, a bad deploy/migration changed data, or files were accidentally deleted, and restic snapshots are intact:

```bash
# Stops savelink + litestream, restores latest permanent snapshot from B2,
# verifies it in a temp directory, then installs into /srv/savelink/data.
# If existing data is present it refuses unless --force is given; --force
# moves old data aside to /srv/savelink/data.retired-<UTC timestamp> (nothing deleted).
sudo /usr/local/bin/savelink-restore --provider b2 --target /srv/savelink/data --force
# (use --provider r2 to restore from Cloudflare R2 instead)
```

What it does:

1. Stops `savelink.service` and `litestream.service` (skip with `--no-stop` if restoring to a separate test directory; pass `--target /tmp/... --no-stop` to try it without touching production, though it copies all permanent files).
2. Finds the latest `permanent` snapshot (or the one given with `--snapshot <id>`) and runs `restic restore --verify <id> --target <tempdir>`.
3. Verifies the restored DB (integrity, manifest SHA-256, row counts, manifest vs DB consistency) and checks every restored file's presence and size. If verification fails, nothing is installed.
4. Moves any existing `linknest.db`, `-wal`, `-shm`, `-journal`, `.db-litestream` and `files/` in the target into `<target>.retired-<timestamp>/`, then copies in `linknest.db`, `files/` and `restore-manifest.json`, owned by `savelink:savelink`.
5. Prints next steps. **Before starting Litestream**, give it a fresh replica path so new replication does not collide with the old B2 history:

   ```bash
   sudo nano /etc/savelink/backup.env
   # LITESTREAM_PATH=linknest/recovered-YYYYMMDDTHHMMSSZ/linknest.db
   sudo systemctl start litestream savelink
   ```

   The old replica path stays untouched in B2 in case you still need it for manual point-in-time recovery; delete it later once the new path has healthy snapshots (or leave it if storage allows).
6. Verify with `/api/health`, log in, open an item, download a file, run `sudo systemctl start savelink-backup.service`, then `sudo systemctl start savelink-restore-check.service`.

The full restore restores files from the `permanent` stream (all files ≤ 2 GB as of that snapshot). Large files > 2 GB are only recoverable from the `large` stream while their last live copy is still within the two newest large snapshots (about 10 minutes) — see Limitations.

### B. Full disaster recovery on a new VM (total loss of the instance/boot disk)

1. Create a new **Oracle Cloud Always Free** Ampere A1 VM (2 OCPU / 12 GB / 200 GB, Ubuntu 24.04) in any region, as in section 2.
2. Install SaveLink from your repository (section 3): `sudo bash deploy/scripts/install.sh`.
3. Connect Tailscale and enable Funnel (section 3). You can keep the same Tailscale machine name if you remove the dead node from the tailnet first and pass `--hostname`/`TAILSCALE_HOSTNAME`; otherwise update `OAUTH_BASE_URL` and the OAuth callback URLs in Google/GitHub to the new `https://<new-vm>.<tailnet>.ts.net`.
4. Restore configuration from your password manager / recovery kit:
   - edit `/etc/savelink/savelink.env` (at minimum `OAUTH_BASE_URL=https://<new-host>`, `COOKIE_SECURE=true`, OAuth client ID/secret, and keep the data paths unchanged),
   - edit `/etc/savelink/backup.env` with the B2/R2 keys, buckets/endpoints, Healthchecks URLs, and `LITESTREAM_PATH` set to a **new unique path** such as `linknest/recovered-<UTC timestamp>/linknest.db`,
   - replace the freshly generated `/etc/savelink/restic-password` with the **original restic password** from the recovery kit (`sudo nano /etc/savelink/restic-password`, `chmod 0600`, `chown root:root`). The newly generated one cannot decrypt the existing B2/R2 repositories.
5. Restore the data **before starting services**:

   ```bash
   sudo /usr/local/bin/savelink-restore --provider b2 --target /srv/savelink/data --force
   # or --provider r2 if B2 is unavailable; both are independent copies
   ```

   `--force` is needed because `install.sh` created an empty `/srv/savelink/data/files` directory; it is moved aside to `data.retired-<timestamp>`. Nothing is deleted.
6. Confirm `/etc/litestream.yml` is installed and start services:

   ```bash
   sudo systemctl enable --now litestream savelink
   sudo systemctl enable --now savelink-backup.timer savelink-restore-check.timer
   sudo systemctl start savelink-backup.service
   sudo journalctl -u savelink-backup.service -n 50 --no-pager
   ```

   The restic repositories already exist, so do not re-initialise them. Litestream sees the fresh `LITESTREAM_PATH` and creates a new replica chain without mixing it with the old one.
7. Run through the verification checklist (section 7), check UptimeRobot and Healthchecks, and if the hostname changed update the extension's SaveLink address (options page → reconnect) and any UptimeRobot/Healthchecks/OAuth URLs.

### C. Point-in-time recovery of the database with Litestream

Litestream continuously replicates **`linknest.db` only** (not uploaded files), so it can recover the database to a timestamp within seconds, e.g. just before an accidental bulk delete or bad migration. Uploaded files still come from the live disk or restic, so pair a PITR database rollback with restic file recovery when file rows point to bytes that no longer exist.

```bash
# 1. Stop writers and Litestream
sudo systemctl stop savelink litestream

# 2. Restore the DB to a timestamp (RFC 3339) to a temporary file; omit
#    -timestamp to get the latest Litestream state. The env file is needed for
#    ${LITESTREAM_*} expansion in /etc/litestream.yml.
sudo bash -c '
  set -a; . /etc/savelink/backup.env; set +a
  /usr/local/bin/litestream restore -config /etc/litestream.yml \
    -timestamp 2026-12-26T03:00:00Z \
    -o /tmp/linknest-pitr.db /srv/savelink/data/linknest.db
'

# 3. Verify the recovered DB before using it
sudo sqlite3 /tmp/linknest-pitr.db 'PRAGMA integrity_check;'
```

If the recovered DB looks right:

```bash
# 4. Move the current DB + local Litestream tracking state aside (do not delete).
#    Uploaded files are left in place.
sudo bash -c '
  set -e
  cd /srv/savelink/data
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  mkdir -p "/srv/savelink/data.retired-$stamp"
  for item in linknest.db linknest.db-wal linknest.db-shm linknest.db-journal .db-litestream; do
    [ -e "$item" ] && mv "$item" "/srv/savelink/data.retired-$stamp/"
  done
'

# 5. Install the recovered DB and fix ownership. Local Litestream tracking state
#    is already moved aside; `litestream reset` is an optional extra cleanup.
sudo install -o savelink -g savelink -m 0644 /tmp/linknest-pitr.db /srv/savelink/data/linknest.db
sudo /usr/local/bin/litestream reset /srv/savelink/data/linknest.db

# 6. Set a fresh LITESTREAM_PATH in /etc/savelink/backup.env, then start
sudo nano /etc/savelink/backup.env      # LITESTREAM_PATH=linknest/pitr-<stamp>/linknest.db
sudo systemctl start litestream savelink
```

`litestream reset` removes only local tracking files (`.db-litestream`); it never modifies the SQLite database. A fresh `LITESTREAM_PATH` keeps the pre-rollback B2 replica history intact. Because the DB rolls back to an earlier moment while `files/` stays at the present, files uploaded after the chosen timestamp become harmless orphans, and if the older DB references an expired large file that the cleanup worker already deleted after that timestamp, restore that file from the recent `large` restic snapshot or remove the stale file record before relying on the next backup. After recovery, run a backup and restore drill. Litestream restore supports `-timestamp`, `-o`, and `-integrity-check` (check `litestream restore -h` on the VM for exact flags of the installed version); stale or future timestamps error clearly.

> The simpler and safer choice for whole-app recovery is always `savelink-restore` from restic (sections A/B). Use Litestream PITR when you specifically need a DB state newer than the last 5-minute restic snapshot or want to roll back a bad DB change by seconds/minutes.

---

## 10. Recovery kit and Oracle volume backups

### Recovery kit (store outside the VM in a password manager)

Without these, a total VM loss cannot be fully recovered. Keep copies in a password manager (and optionally a printed offline copy in a safe place):

- **restic repository password** — `sudo cat /etc/savelink/restic-password` (same password unlocks both B2 and R2 restic repos; losing it makes all restic snapshots unrecoverable).
- **Backblaze B2**: account login (2FA), bucket names, endpoint/region, Litestream application key ID + secret, restic B2 application key ID + secret.
- **Cloudflare R2**: account login (2FA), account ID, bucket name, R2 access key ID + secret.
- **Google OAuth**: Google account login, Cloud project/client ID + secret, authorized redirect URIs.
- **GitHub OAuth**: GitHub account login, OAuth App client ID + secret, callback URL.
- **Oracle Cloud**: tenancy/login, region, compartment, instance and **Boot Volume** OCIDs, SSH private key, volume backup policy settings.
- **Tailscale**: tailnet login, Funnel/HTTPS enabled, auth key or ability to re-auth, machine name.
- **Monitoring**: Healthchecks.io login/check ping URLs and UptimeRobot login/monitor URL.
- **Hostname/config**: `https://<vm>.<tailnet>.ts.net`, `OAUTH_BASE_URL`, and the app/backup env values. Never store secrets only inside `/etc/savelink/*.env` on the VM itself.

### Oracle volume backups

Complement restic/Litestream with OCI volume backups for whole-boot-disk recovery (OS, built app, env files, database, files):

1. In the OCI Console open **Compute → Instances → your instance → Boot volume → Backups → Create backup** (or **Storage → Block Volumes → Boot Volume → Backups**). Name it (e.g. `savelink-boot-YYYYMMDD`) and create.
2. Assign an **OCI backup policy** to the Boot Volume (and any additional block volume) for scheduled volume backups. The Always Free tier includes a small number of volume backups; extra backup storage beyond the free allowance can be billable, so check the Console's cost estimate.
3. Keep backups in at least one separate compartment/region if you want protection from a regional incident; delete old manual backups as needed.
4. To recover: create a new boot volume from the backup (**Boot volume backups → Create boot volume from backup**) and attach it to a new instance (or use it as the boot volume for a replacement instance), or restore files from a mounted restored volume.

Oracle volume backups are **crash-consistent at best** and tied to Oracle Cloud; they do not replace restic's app-consistent, encrypted, off-provider copies or Litestream. Also do not rely on an Oracle volume backup as your only recovery kit: env files and `/etc/savelink/restic-password` are on the disk, which is why the password manager copy matters.

---

## 11. Costs (current 5.4 GB working set)

| Item | Free allowance | Cost at ~5.4 GB |
| --- | --- | --- |
| Oracle Cloud Ampere A1 compute + 200 GB block/boot volume | Always Free: Ampere A1 up to 4 OCPU / 24 GB RAM (this VM uses 2 OCPU / 12 GB), 200 GB total block volume storage, 5 volume backups | **$0** |
| Tailscale Personal + Funnel | Free for personal use | **$0** |
| Backblaze B2 (Litestream + restic) | First 10 GB stored free; egress free up to 3× stored | **$0** (restic dedupes snapshots; Litestream stores only the DB) |
| Cloudflare R2 (restic) | First 10 GB-month stored free; $0 egress | **$0** |
| Healthchecks.io / UptimeRobot | Free tiers cover 2 checks / HTTP monitor | **$0** |
| Litestream, restic, SaveLink | Open source | **$0** |
| Google / GitHub OAuth | Free | **$0** |
| OpenAI (optional) | Not configured | **$0** |

Total for the current ~5.4 GB working set: roughly **$0/month**. Beyond the free allowances, Backblaze B2 is about **$6/TB-month ($0.006/GB-month)** and Cloudflare R2 is about **$0.015/GB-month** (example: an extra 40 GB beyond each free tier would cost roughly $0.24 + $0.60 ≈ **$0.84/month**). Keep bucket versioning off or lifecycle-limited so pruned snapshots and deleted large files do not linger as billable hidden versions. Oracle Always Free compute resources may be subject to Oracle's idle reclamation policy; the app and Litestream keep the VM lightly active, and restic backups provide recovery if the instance is ever reclaimed.

---

## 12. Limitations and operational notes

- **Large files (> 2 GB) are transient in backups.** They are only in the two newest `large` snapshots (~10 minutes after expiry/deletion), by design, to keep storage near the size of live data. They are not recoverable after that. If you need long-term retention for a particular large file, keep your own copy or temporarily raise the threshold/change retention deliberately.
- **Snapshot RPO is about 5 minutes for everything; Litestream gives second-level RPO for the DB only.** Uploaded files are protected by restic every 5 minutes. Litestream restores do not include file bytes.
- **Restore drill sampling.** The weekly drill verifies the latest permanent snapshot per provider, all table row counts, and up to 5 sample files (≤512 MB total); it does not hash every file on every run. Full restores verify the DB hash/integrity, all row counts and all restored file sizes. Live files deleted before the drill are reported as `live_hash_missing`, not as failures; same-size silent corruption of an unsampled live file is caught only when it is sampled or downloaded.
- **Backup failure is loud.** A missing or wrong-size file for a complete DB row makes the backup fail and ping `/fail`; fix the live file (restore it from the last good snapshot or let the app delete the row) before the next run.
- **Single VM.** There is no automatic failover. Tailscale Funnel or VM outage makes the site unreachable until restart or DR; restoring on a fresh VM is a manual runbook (section 9B) designed to take a few minutes, using either B2 or R2.
- **Hostname changes.** No custom domain means the URL is `<vm>.<tailnet>.ts.net`. If it changes, update Google/GitHub OAuth redirect URIs, `OAUTH_BASE_URL`, UptimeRobot URL, Healthchecks schedule if needed, and the extension's SaveLink address.
- **No custom domain + Google OAuth Testing mode.** Testing mode is limited to 100 test users; add each Google account as a test user. Publishing the OAuth consent screen may require domain/branding verification depending on Google's rules.
- **No built-in rate limiting or account recovery.** Funnel exposes the login page publicly. Use strong unique passwords or OAuth; for a private deployment use `tailscale serve` instead of Funnel so only tailnet devices can connect. Backups contain password hashes and session tokens (encrypted by restic) — protect the restic password and provider keys.
- **Secrets on disk.** `/etc/savelink/savelink.env`, `/etc/savelink/backup.env` and `/etc/savelink/restic-password` are root-only (`0600`) and are included in Oracle volume backups, but not in restic snapshots (restic backs up only the stage directory). Keep the recovery kit in your password manager.
- **Do not run `npm run seed` in production.** A fresh production start intentionally has zero users, items and groups.
