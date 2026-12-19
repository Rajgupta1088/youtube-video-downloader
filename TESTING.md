# Validation

Run in a local disposable environment on Node 24 with local PostgreSQL, Redis, the private media service, a matching worker, Python media dependencies, Chrome and FFmpeg. Windows uses .tools/ffmpeg.exe for the processor fixture. Elsewhere put ffmpeg in PATH or set FFMPEG_PATH. The Python suite generates .local/sample.mp4. Local tests use administrator and queue operations. Never point tests at production.

```powershell
npm.cmd test
.venv\Scripts\python.exe tests/media_test.py
npm.cmd run test:worker
$env:CLIP_TEST_BUILD='1'
npm.cmd run build
node --env-file=.env tests/production-smoke.mjs
Remove-Item Env:CLIP_TEST_BUILD
npm.cmd audit --omit=dev
```

The smoke runner starts and stops its own Next instance on 127.0.0.1:3311. It runs the existing integration and browser suites and checks rejected inspection requests. To exercise a separately running development server set SITE_URL to its exact origin and run npm.cmd run integration and npm.cmd run e2e. The browser suite uses local generated media, Takeout ZIP and a separate browser context. It may fetch public preview metadata, but does not download live YouTube videos.

The worker integration uses a generated PostgreSQL fixture schema and unique BullMQ queue, then cleans its own test resources. It verifies owner separation, pending link rejection, duplicate handling, cancellation, restart with queued work, one simulated transient 503 followed by real local conversion, file reuse, byte ranges and revocation. It does not simulate a crash halfway through a cloud PUT. The source job test supplies a local FFmpeg fixture instead of sending a video request. Cloud tests mock SDK responses and use offline signing.

## Verification record

Baseline passed 25 unit tests, Python media fixtures and local integration. The old browser test stopped at a hidden input. It now opens the current advanced panel. After implementation 36 Node tests passed, 37 Python media cases passed plus invalid input rejection, worker integration passed, and the isolated production build generated 47 pages. npm audit --omit=dev reported zero known production dependency vulnerabilities during this run. These checks are not a penetration test or load benchmark.

BLOCKED until separately provisioned: real private R2 and S3 credentials, Docker runtime rehearsal, an explicitly approved external source test, deployment account limits and production proxy behavior. Test range reads, revoked links, lifecycle and cleanup with disposable private objects before enabling cloud traffic.
