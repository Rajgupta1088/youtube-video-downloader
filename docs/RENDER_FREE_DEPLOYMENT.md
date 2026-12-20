# Render Free staging

Use a reviewed revision containing these changes. The target is main after merge. Avoid the root render.yaml and Dockerfile.processor here. Both select the legacy Node service.

## Render dashboard

New > Web Service > Git provider > Rajgupta1088/youtube-video-downloader. Name clipnest-python-processor (choose an available suffix), branch main after merge, runtime Docker, root directory blank, Docker context ., Dockerfile ./python_processor/Dockerfile, instance Free, one instance, auto-deploy Off. Select the region closest to Hostinger. Leave Docker Command blank. Health check path /api/youtube-mp4. No disk or worker. Alternatively select the custom Blueprint file python_processor/render.yaml. Do not create both services.

Set these private service variables. Replace every placeholder.

```dotenv
RENDER_FREE_MODE=1
PROCESSOR_SECRET=<same random 64 hex characters on both servers>
```

Generate a fresh secret with openssl rand -hex 32 or copy the generated Blueprint secret privately. Leave PORT to Render. Any visitor can inspect a valid YouTube link. Downloads require a declaration of permission. This is self-attestation, not independent verification. AUTHORIZED_MEDIA_IDS does not restrict this route. Never add cookies or provider credentials.

## Hostinger Node application

Keep the repository root, Node 24, npm ci, npm run build and npm start. Set the following at build and runtime. Keep all processor variables server-only. Use the assigned HTTPS origin with no path.

```dotenv
SITE_URL=https://youtubevideodownload.store
RENDER_FREE_MODE=1
PROCESSOR_URL=https://<assigned-name>.onrender.com
PROCESSOR_SECRET=<same 64 hex characters>
```

Use an isolated staging configuration. Leave DATABASE_URL, REDIS_URL, PROCESSOR_ONLY, QUEUE_SOURCE_JOBS and ALLOW_SOURCE_REDIRECT unset. Do not run npm run worker. Existing Studio installations need a separate configuration. Never mix free and legacy instances during a rollout.

## Verification after approval

1. Deploy the Python service first. Check build logs for pip check, FFmpeg, FFprobe, yt-dlp and Node. GET /api/youtube-mp4 must report fastapi and mode free. An unauthenticated POST with {} must return 401. Disable traffic if either check fails.
2. Deploy the Hostinger configuration. GET /api/health should report queue false. This is local readiness only. GET /api/health/workers should return 503.
3. Confirm a download request missing authorized=true returns 403. Inspect a short approved recording from the website, select a format and download through the same site. Test range playback, revoke and expiry. Check browser network logs for absence of the secret and upstream hostname. Redact ticket query strings from logs.
4. Roll back by restoring the previous app revision and matching environment together. Free tickets cannot be migrated.

## Operating limits

[Render Free](https://render.com/docs/free) can sleep after 15 idle minutes. Files disappear on sleep, restart or redeploy. Cold starts may exceed the host request budget. Check [port binding](https://render.com/docs/web-services). No durable queue, persistent disk, worker or uptime guarantee.

One compute job, five-second start spacing, up to two retained files, five-minute recordings, 32 MiB per output, 25 s inspection, 60 s processing, 300 s ticket and 30 s sweep. Intermediate tracks can consume extra space. First try a short low-resolution file. For 429 respect Retry-After. For 503 check wake-up, configuration and matching secrets. For 504 check Hostinger proxy timeouts and shorten the clip. For 502 check response type, compression and Python version. For 410 recreate the ticket. A provider refusal is final. Do not bypass it.
