# Clipnest

Clipnest is a self-hosted Next.js media workspace. The app accepts authorized file uploads and direct HTTPS videos on operator-approved hosts. An owner can disable remote imports independently of file uploads. The social download endpoint handles authorized public recordings separately from the upload queue. The project does not request social passwords, cookies or browser sessions. 

## Current release candidate

Use [Architecture](ARCHITECTURE.md), [API](API.md), [Storage](STORAGE.md), [Worker](WORKER.md), [Security](SECURITY.md), [Testing](TESTING.md) and [Deployment](DEPLOYMENT.md) for current configuration. See [Verification and change report](REPORT.md) for remaining release gates.

Start with Direct file links and upload a file you own. Open My files to preview, download, issue a temporary link or revoke it. Studio files use the queue. Only explicitly approved items can use external extraction. Set AUTHORIZED_MEDIA_IDS on both app and processor. Unlisted items now receive a permission error. Enable this only with platform and content authorization.

Use Node 24. A clean install needs npm ci, npm run generate and the existing PostgreSQL migrations. The Windows services are instance-specific. Read the deployment guide before restarting anything.

## Try the existing Windows workspace

Open http://127.0.0.1:3200 on this computer. Use Upload file or Try a sample video. This installation allows the MDN interactive examples host for its CC0 flower clip. Confirm permission, submit and wait for a real queue result. My files lists recent results and a ZIP selector. The default retention period is 60 minutes.

The owner login is at /en/admin. Use ADMIN_TOKEN from the ignored local .env file. Do not paste it into a URL, chat or source control. Keep the site URL identical to the browser origin, including the port and protocol. Switching from 127.0.0.1 to localhost changes the origin and session.

The existing .local directory holds instance-specific PostgreSQL and Redis state. scripts/local.ps1 restarts this instance after a reboot. It assumes the existing Python virtual environment, database files, Redis distribution, secret files and production build. For a new machine use the container setup below. Stop the local worker and Next server before regenerating Prisma Client on Windows to release its engine DLL. The original Flask project in app.py and index.html is preserved separately and excluded from the new deployment.

## Architecture

- app/[[...path]] renders landing pages, availability, admin, legal and tool routes. The client submits actual files and polls the session history while jobs are active.
- lib/catalog.mjs lists link patterns, formats and tool controls. lib/providers.mjs enforces host checks. A registered name does not grant download access.
- app/api/[action] accepts same-origin forms. Server validates the selected tool, checks authorization and saves input objects, then queues object identifiers and numeric controls.
- PostgreSQL tracks jobs and administration. Redis backs BullMQ, session permissions, duplicate prevention, heartbeats and rate limits. worker.mjs handles media requests, deletion, retries and provider monitoring.
- media/service.py uses PyAV for stream inspection, Pillow for still images and FFmpeg for conversion. Inputs and results each have a 32 MiB limit. Combined inputs share the limit. The processing timeout is 95 seconds. Streams with known durations over 30 minutes are rejected. The worker polls for expired objects every 45 seconds. Keep a worker running even when traffic stops.
- File results default to private shared storage. Optional S3 configuration uses S3_BUCKET, S3_ENDPOINT, AWS_REGION and scoped AWS credentials. Both services must use the same backend. Restrict object actions to clipnest/* and configure a bucket lifecycle fallback.
- Admin sessions last 30 minutes. Owner can issue editor and viewer keys. Editors manage plain-text posts, English tool metadata and language menu visibility. Viewers see operational data. A revoked key stops new logins. Existing staff sessions can remain valid until expiry. Members can sign in with operator-issued keys in My files. Plan and credit assignments are administrative records. Premium hides the optional sponsor text. Payment collection, metered billing and paid public API access are not active.

## Installation and operation

See [deployment](docs/deployment.md), [API](docs/api.md) and [testing](docs/testing.md). Use Node 24 and the lock file. The pinned Prisma 6 CLI has audited transitive overrides for effect and deepmerge-ts. Re-test migrations on dependency upgrades.

## Coverage and limitations

- All 20 catalog tools run on submitted media. The frame extractor takes pixels from a video. It does not retrieve protected platform artwork. Subtitle extraction requires a text stream. Editors can change subtitle text manually. Automatic translation is not enabled.
- File import is limited to MP4, MOV and WebM on approved hosts. The batch form handles five individual URLs. No platform playlist extraction, private links, DRM handling or resumable download claims.
- The upload queue keeps its social adapters disabled until an operator verifies current platform terms, obtains an authorized API or export method and adds acceptance tests. YouTube provides [an official own-upload export flow](https://support.google.com/youtube/answer/56100?hl=en).
- Twelve locales offer translated tool names, key form controls, basic instructions and metadata. Secondary help, errors, account controls, legal and operations copy still include English. Localized tool pages stay out of the sitemap and use noindex pending review. English tool pages have dedicated answers, canonical tags, structured data and internal links. Redirect or remove language variants from public indexing where a complete translation is required.
- Analytics show distinct session cookies and served file responses over 30 days. The dashboard groups currently retained jobs. Bytes served do not prove completion on the device. Preview and ZIP traffic are excluded. Deleting a running job suppresses delivery and purges objects. In-flight encoding can continue until completion or timeout.
- This is a local test installation. External deployment, third-party storage, production traffic, full legal localization and Core Web Vitals are not certified.

## Managed Node.js deployment

For link downloads without queued uploads select Next.js, Node 24, repository root, npm ci (including optional dependencies), npm run build and npm start. Set SITE_URL to the exact HTTPS origin. Leave REDIS_URL and DATABASE_URL unset. Saved jobs, uploads, conversion tools and dashboard operations require the full stack described above.

The Linux x64 build downloads a checksum-verified yt-dlp executable and copies FFmpeg into download-tools. The runtime must preserve this directory, allow child processes and have executable temporary storage. POST /api/youtube-mp4 accepts a single canonicalizable HTTPS video URL in a JSON object with url and mode fields. Supported sources are YouTube, Facebook, Instagram and TikTok. Use the string 720 for up to 720p, 1080 or 2160 for exact heights, or mp3 for 192 kbps audio. Legacy YouTube IDs default to 720. Processing is limited to one job at a time per process, 30 minutes when duration is known, 128 MiB final output and 90 seconds for extraction. This endpoint streams results directly without a saved job. Sign-in challenges and unavailable formats may prevent downloads. A local handoff requires a separate running Clipnest installation. Apply ingress rate limits before opening to public traffic. Host or source restrictions can still block downloads.

## Temporary links

Choose Download Now or Copy link after processing. The browser requests a random one-hour link. Anyone with the URL can download the file. Files are stored in temporary storage with a 512 MiB budget per instance. A restart, migration or temporary storage reset may invalidate links early. Use shared storage before scaling to multiple instances.

On the paired Windows installation open http://127.0.0.1:3200 and choose Create share link after confirming permission. The local server reads an existing Clipnest ticket and signs the upload for the configured host. Only the public verification key is in lib/share-config.ts. Keep .local/share-private.pem private and out of deployments. To revoke pairing, replace the public key and redeploy. Other installations need their own matching key pair and host configuration.
## Format discovery

POST /api/youtube-mp4 with a same-origin JSON body containing url and action set to inspect. The response includes title, author, duration when supplied, format rows, and any active owner-approved listings. Standard YouTube oEmbed provides a title fallback only. A preview does not imply a downloadable stream. Source metadata is cached in memory for up to two minutes.

Submit a returned mode with the same url and delivery set to link. Each successful preparation creates its own expiring ticket. Estimated sizes are approximate until the server has merged or converted the streams. Prepare all links runs sequentially within the same limits as individual downloads. Keep the tab open. The server does not obtain private videos or use viewer login sessions.

Only the paired owner can opt into public lookup of an authorized YouTube export by its video ID. The additional listing checkbox starts unchecked. Public lookup lasts only until that share expires. Ordinary shared tickets remain unlisted. Independent providers, external accounts, or paid subscriptions are not configured.
