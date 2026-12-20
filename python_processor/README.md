# FastAPI processor

This is a separate candidate for the existing Next.js relay. The repository's
root Blueprint still deploys the Node processor. Do not change production
settings until the candidate has passed the remote test.

## Local verification

Run from the repo root with Node 24, Python 3.13 or newer and FFmpeg.
Install `python_processor/requirements.txt` in the project virtual environment.
On Windows the smoke test uses `.venv/Scripts/python.exe` and
`.tools/ffmpeg.exe`. On Linux activate the environment and put FFmpeg on PATH.

Run `node python_processor/smoke.mjs`. It starts a temporary loopback service,
uses the existing relay with a test transport, and downloads a sample clip
and audio. It checks authorization, validation, byte ranges, file sizes,
full decoding, revocation and expired links. Use a sample you may download.

## Render staging and rollout

1. Create a new Blueprint from this repository using the path
   `python_processor/render.yaml`. Keep the existing service running.
2. Verify that GET `/api/youtube-mp4` returns processor `fastapi`.
3. In a secure test environment set `PROCESSOR_URL` to the new HTTPS origin
   and `PROCESSOR_SECRET` to the generated secret. Keep both out of client
   code and source control. Run `node python_processor/smoke.mjs --remote`.
4. Only after it passes, save the existing Hostinger settings for rollback.
   Set both variables together on the Next.js server, leave PROCESSOR_ONLY
   unset and verify through the website. Restore the previous pair if needed.

Use one worker and one instance. Format caching, throttling and download
tickets are process-local. Files expire after ten minutes and do not survive
restarts. Switching processors invalidates existing remote links until the
previous processor is selected again. An upstream rate limit returns 429
with a cooldown. A successful health check does not establish media access.
