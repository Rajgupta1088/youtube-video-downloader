# Clipnest architecture and audit

## Baseline at cd12fc4 plus local cooldown changes

The Next.js 16.5 App Router serves localized landing pages, tools, a library, history and operations. The homepage combines two distinct services.

* DownloadPanel calls /api/youtube-mp4 for inspection and conversion. A paired Windows server or a bearer-authenticated Render processor can run youtubei.js, yt-dlp and FFmpeg. Local files use expiring HMAC links, with a separate opt-in upload and listing. /api/stream redirects only combined streams. An adaptive video and separate audio cannot be played as one URL.
* Studio uses /api/[action], an anonymous cookie or member identity, PostgreSQL via Prisma, Redis and BullMQ. worker.mjs submits to a Python PyAV/FFmpeg service. Object storage was local or S3. Studio and the URL processor have different limits, lifetimes and delivery mechanisms. app.py and index.html are legacy, outside the Next build.
* SEO already includes canonical, localized metadata, Twitter, Open Graph, breadcrumbs, sitemap and robots. Existing Compose has a persistent worker and internal media network. The separate processor blueprint is a web process with ephemeral disk.

## Findings before edits

The hosted inspection returned youtubei.js TIMEOUT and yt-dlp RATE_LIMITED. Local inspection succeeded. This establishes a provider response, not why the provider selected that server. Changing hosts is no guarantee. The uncommitted cooldown changes are retained.

Legacy URL processing can outlive web request deadlines. Its cache, throttle and disk are instance-local. The old fixed-hour disk sweep could not support configurable TTL. Links lacked revocation. Studio buffered outputs for playback and lacked byte seeking. Queue duplicate suppression lasted ten seconds. Cancellation and cleanup could race a worker. Worker exceptions could disclose infrastructure details. Direct fetch already checked HTTPS, allowlist, public IPv4 and pinned DNS. Public provider extraction lacked an operator permission gate. Private storage ACLs, proxy headers and hosting limits need deployment verification.

Baseline unit tests passed (25), local integration passed. Browser suite targeted a hidden Studio input after the homepage redesign. Python media fixture results require a clean rerun. Preserve the PostgreSQL schema and deployed clients. Extend the existing queue for authorized files, isolate provider-specific compatibility code, and use one range implementation for disk and object storage. Prefer owner-scoped reuse and revocable links over cross-user caching.
