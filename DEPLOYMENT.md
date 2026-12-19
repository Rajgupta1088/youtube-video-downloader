# Deployment and rollback

## Local Windows

The existing installation uses a Python virtual environment, local PostgreSQL and Redis, a media service on 8791 and a Next server on 3200. Preserve .env and .local. Existing running processes keep the code they loaded. Use a maintenance window to restart them. For a separate development web process, run the following in PowerShell after the local dependencies are available.

```powershell
$env:SITE_URL='http://127.0.0.1:3000'
npm.cmd run dev -- -H 127.0.0.1 -p 3000
```

Start a single updated worker using npm.cmd run worker when the old worker is drained. Run .venv\Scripts\python.exe media/service.py with MEDIA_SECRET in its environment for the private media service. Avoid running two different software versions on the same queue.

## New Linux installation

Use a dedicated host with supported Docker Engine and Compose v2. Fork configuration from the example on the new host only. Do not replace a working .env. Generate a different value with openssl rand -hex 32 for every required secret. Fill SITE_URL, POSTGRES_PASSWORD, REDIS_PASSWORD, DATABASE_URL, REDIS_URL, MEDIA_SECRET, ADMIN_TOKEN, HMAC_SECRET and storage options. Compose interpolates the example password references. For a bare Node process provide fully resolved URLs.

```sh
test -f .env || cp .env.example .env
chmod 600 .env
# Edit .env privately before continuing
docker compose config --quiet
docker compose build
docker compose up -d
docker compose ps -a
docker compose logs --tail=60 migrate worker media web
curl -fsS http://127.0.0.1:3200/api/health
curl -fsS http://127.0.0.1:3200/api/health/workers
```

Compose starts the Prisma migration job before web and worker. This update adds no schema migration. On an existing site back up PostgreSQL, Redis, secrets, object storage and current images first. Validate the proxy before opening traffic. Only expose the TLS reverse proxy. Forward Host and scheme, overwrite X-Real-IP, disable response buffering and caching for signed files, retain Range and Content-Range, allow the intended body sizes, redact query strings and set upstream timeout above processing time. Use rate limits on upload, link issuance and downloads.

## Hosted roles

Studio requires a persistent Node worker, PostgreSQL, Redis with persistence, private media service and shared local volume or private object storage. Set QUEUE_SOURCE_JOBS=1 only for a verified persistent HTTPS processor with the same PROCESSOR_SECRET, permitted media IDs and required binaries. It is optional. Keep synchronous compatibility processing off short-lived serverless functions. The existing Render blueprint describes a web processor. [Render free service limits](https://render.com/docs/free) include ephemeral files and spin-down. [Render background workers](https://render.com/docs/background-workers) are a separate role. The current Hostinger plan, quotas, private network connectivity and live processor permission are unverified. Verify actual request, memory, storage, worker availability and egress policies with the account owner before rollout.

Release gates include the fixture suite, private bucket round trip, real HTTPS range and cancel tests, queue recovery, processor authorization and rollback rehearsal. Docker validation and external acceptance are BLOCKED in this workspace. No production deployment was performed.

## Rollback

Stop new submissions, drain queued work and wait for active uploads to finish. Save the failure logs without credentials. Restore the previous versioned images and matching environment, keep volumes and Redis intact, run docker compose up -d --no-build and verify the previous health and media paths. No database downgrade is required. Before reverting to workers that do not understand uploading or approved-source jobs, make sure those jobs have drained. Signed links created by this version may need reissue. Do not run compose down -v.
