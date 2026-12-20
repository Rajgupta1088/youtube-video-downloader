# Processor contracts

The legacy root Dockerfile.processor builds Next.js with PROCESSOR_ONLY=1 on port 3000 using npm start. Dockerfile runs the normal web app. The independent python_processor/Dockerfile runs Python 3.13, Node 24 and FFmpeg as UID 10001.

```sh
exec uvicorn main:app --host 0.0.0.0 --port ${PORT:-10000} --workers 1 --timeout-graceful-shutdown 15 --no-access-log
```

For local development override PORT or run uvicorn python_processor.main:app --host 127.0.0.1 --port 8788 from the root. The legacy relay permits explicit HTTP loopback ports. Free mode accepts only a configured single-label HTTPS onrender.com origin and refuses redirects. See [setup](RENDER_FREE_DEPLOYMENT.md).

## HTTP flow

Browser POST /api/youtube-mp4 goes to the Next route. It validates origin and host, normalizes the platform URL, checks the permission declaration on downloads and reconstructs a small JSON job. lib/processor.mjs sends Authorization Bearer PROCESSOR_SECRET to Python for all data operations. Public GET /api/youtube-mp4 is the lightweight unauthenticated health exception. No browser credentials are forwarded.

POST /api/youtube-mp4 accepts at most 4096 bytes. Example payloads use a placeholder ID.

```json
{"url":"https://www.youtube.com/watch?v=abcdefghijk","action":"inspect"}
```
```json
{"url":"https://www.youtube.com/watch?v=abcdefghijk","mode":"720","delivery":"link","authorized":true}
```

Free mode also accepts canonical Facebook /watch/?v=<numeric-id> and /reel/<numeric-id> URLs, plus Instagram /reel/<code>/, /p/<code>/ and /tv/<code>/ on their respective HTTPS www hosts. Use the full Facebook URL instead of a short redirect. Public inspection uses no account cookies. Social downloads require the same authorized boolean. A missing social duration is verified with FFprobe before publishing the video or converting the audio. Silent rows have no audio. Private and login-restricted content is unsupported.

Inspect returns title, author, duration, rows, listed and engine. Mode accepts 720, 1080, 2160, mp3 or a returned v: selector. Free mode maps the frontend progressive shortcut to 720. Python checks the canonical URL and requires the boolean authorized=true for free-mode downloads. Inspection needs no declaration. The declaration does not independently establish ownership. yt-dlp reads the approved recording and FFmpeg merges or converts as needed. No client path or arbitrary source URL is accepted. Omit delivery for a binary response. Link delivery returns path, name, size, expires (epoch ms) and revoke. The path is /api/download?request=<48 lowercase hex>. It is a bearer capability. Keep it private. Next validates the ticket and rebuilds the response.

GET or HEAD that same relative path via Next for file or single-range access. DELETE requires same origin and X-Revoke with the 64-hex proof. Only Python resolves tokens into server-created temporary files. A periodic sweep expires files and lifespan shutdown cancels cleanup and removes the temporary directory. In-flight transfers may fail on restart.

Free Python errors are JSON with an error field. Next maps them to safe text for the existing browser client. Only GET/HEAD retry once on 502/503/504 without Retry-After. One total deadline per request covers both attempts, 45 seconds for downloads and 90 for POST. No replay of jobs. After streaming starts, a timeout can interrupt the transfer. Legacy defaults remain 180 seconds for relay, 45/145 for inspection/processing, 128 MiB, 3600 seconds and 600-second links. Only legacy loopback connection refusal permits local processing.

Studio uses a different Flask/PyAV service in media/service.py with MEDIA_SECRET and multipart POST /process. It is not a Python relay endpoint. See [production](RENDER_PRODUCTION_DEPLOYMENT.md).

## Local checks

Run npm test and npx tsc --noEmit. Install python_processor/requirements.txt plus httpx for tests and run python -m unittest discover -s python_processor. Use python tests/media_test.py in a disposable checkout with media/requirements.txt installed. It writes fixtures under .local. Docker build from the root with docker build -f python_processor/Dockerfile -t clipnest-python . and run with docker run --rm -p 127.0.0.1:10000:10000 -e RENDER_FREE_MODE=1 -e PROCESSOR_SECRET clipnest-python using disposable test variables.
