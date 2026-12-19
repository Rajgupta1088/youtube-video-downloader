# Clipnest implementation report

## Release decision

Local release candidate. External acceptance remains blocked. No commit, push or deployment. Starting revision cd12fc4 on main. The pre-existing local cooldown edits and development type imports were retained. No instance secrets, Prisma schema, migrations, production data configuration, admin policy, historical commits or live deployments were changed. Local tests create session and job records. The new worker fixture creates and removes its own local database schema and queue.

## Architecture and decisions

The original system had a synchronous per-machine URL publisher and a separate PostgreSQL/Redis Studio queue. The Render diagnostic showed a provider timeout plus a rate limit. Provider policy and the hosting account's actual quotas are external dependencies. The project now uses the existing DownloadJob records for processing, uploading, ready, failed and cancelled states. No MongoDB or extra ORM was added. Redis provides expiring metadata, per-owner deduplication and revocable link records. Database owner and expiry indexes remain in use. No migration is required for these changes.

The queue preserves Studio upload and authorized direct import support. Optional approved-source jobs use the persistent authenticated processor, stage a bounded result and validate with FFprobe before streaming to storage. Studio sends streaming multipart requests to Python, which uses PyAV and FFmpeg. The external worker and web must agree on private storage. The compatibility endpoint still supports synchronous work and must run on suitable long-lived compute. Polling uses real job state. There is no SSE requirement for existing consumers.

New links are bearer capabilities with random request IDs, HMAC, bounded expiry, server-controlled names and constant-time verification. Job links can be replaced or revoked by their owner. Playback supports single byte ranges, resume, HEAD, 206 and 416. Direct hosts use public IPv4 DNS pinning and explicit operator permissions. Restricted social URLs require item approval or an authorized export. The hosting rate limit has not been removed.

## Files

* New API handlers under app/api/health, app/api/health/workers, app/api/media/inspect and app/api/media/proxy. New startup validation in instrumentation.ts.
* New lib modules background-client.ts, config.mjs, delivery.mjs, direct.mjs, failures.mjs, health.ts, job-links.ts, multipart.mjs, objects.mjs, permission.mjs, source-job.mjs and sources.ts.
* Modified existing handlers under app/api/[action], download, share, stream/[id] and youtube-mp4. Updated app/client.tsx, app/download-panel.tsx, app/style.css and app/[[...path]]/page.tsx.
* Modified downloads.ts, inspection-gate.mjs, node-youtube.mjs, processor.mjs and system.mjs in lib, plus worker.mjs and media/service.py.
* Updated package.json and lock, .env.example, compose.yaml, Dockerfile.processor, next.config.mjs, ignores and README. New root references ARCHITECTURE.md, SECURITY.md, API.md, WORKER.md, STORAGE.md, TESTING.md and DEPLOYMENT.md.
* Updated e2e, integration and inspection-gate tests. Added cloud, delivery, failures, objects, source-job and ticket tests, worker-integration and production-smoke.
* Preserved the original app.py and index.html, Prisma data model, routes, site assets, main Dockerfile, Python image, Render blueprint, library, translations, sitemap, robots and original docs directory.

## Acceptance evidence

The baseline browser test failed against a hidden input. The repaired suite uses generated local media. The final production build, 36 Node tests, 37 Python media cases plus invalid input, local integration, queue restart and transient retry, and the production-build Chrome suite passed. The browser decoded a real sample, sought, downloaded, and rejected revoked and invalid links. npm audit --omit=dev reported zero known vulnerabilities. Test commands and limits are in [TESTING.md](TESTING.md).

Delivery now reads only requested bytes. Worker transfers stream both ways. Large compatibility uploads, ZIP generation and some source imports still use bounded buffers. Job status is polled. Browser mobile assertions cover layout widths, not a device lab. No production throughput or bandwidth claims are supported by these fixtures.

## Remaining release gates

* BLOCKED. Real R2 and S3 private bucket writes, signed redirects, ACLs, object lifecycle, concurrent worker load and cloud interruption recovery need staging credentials and tests. Offline signing and mock command tests passed.
* BLOCKED. A permitted external provider integration and dedicated authorized range host are required for end-to-end live verification. No restriction evasion or automated live YouTube media download was used.
* BLOCKED. Docker was unavailable. Verify Compose health checks, runtime resources, TLS proxy buffering, restore procedures and hosting account limits on the target host.
* Remaining risks include crash recovery during a write, short-lived provider URLs surviving revocation until expiry, best-effort process-local legacy limits, and source downloads that depend on remote availability. Native browser job creation against a live remote processor was not exercised. No security or load certification is implied.

[API.md](API.md) maps the routes and compatibility changes. [DEPLOYMENT.md](DEPLOYMENT.md) gives local, Docker and rollback commands. [STORAGE.md](STORAGE.md) and [WORKER.md](WORKER.md) describe configuration. [SECURITY.md](SECURITY.md) covers authorization and credentials.
