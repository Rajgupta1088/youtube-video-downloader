"""Single-worker YouTube processor for the Clipnest relay."""
import asyncio
import json
import logging
import math
import os
import re
import secrets
import shutil
import sys
import tempfile
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from starlette.background import BackgroundTask
from yt_dlp.version import __version__

LIMIT = 128 * 1024 * 1024
TTL = 600
FF = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg")
SECRET = os.getenv("PROCESSOR_SECRET", "").encode()
logger = logging.getLogger("uvicorn.error")
files = {}
cache = {}
sources = {}
busy = asyncio.Lock()
next_start = 0
limit_streak = 0
last_limit = 0
limited_until = 0


def sweep():
    for video, (expiry, _) in list(sources.items()):
        if expiry <= time.monotonic():
            del sources[video]
    for token, (path, expires, _) in list(files.items()):
        if expires <= time.time():
            try:
                path.unlink(missing_ok=True)
            except PermissionError:
                continue
            del files[token]


async def cleaner():
    while True:
        await asyncio.sleep(30)
        sweep()


@asynccontextmanager
async def lifespan(app):
    if len(SECRET) < 32 or not FF or not shutil.which(FF) or not shutil.which("node"):
        raise RuntimeError("Set PROCESSOR_SECRET (32+ bytes) and install FFmpeg and Node.")
    with tempfile.TemporaryDirectory(prefix="clipnest-python-") as root:
        app.state.root = Path(root)
        task = asyncio.create_task(cleaner())
        try:
            yield
        finally:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
            files.clear()
            sources.clear()
            cache.clear()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


def error(message, status, retry=None):
    headers = {"Cache-Control": "no-store"}
    if retry:
        headers["Retry-After"] = str(retry)
    return PlainTextResponse(message, status, headers)


def authorized(req):
    return len(SECRET) >= 32 and secrets.compare_digest(
        req.headers.get("authorization", "").encode(), b"Bearer " + SECRET)


@app.get("/api/youtube-mp4")
async def health():
    return {"version": 25, "processor": "fastapi", "yt_dlp": __version__}


def describe(info):
    duration = info.get("duration")
    if info.get("is_live") or not duration or not 0 < duration <= 3600:
        raise ValueError("Only recorded videos up to 60 minutes are supported.")
    tracks = [f for f in info.get("formats", []) if f.get("url") and not f.get("has_drm")
              and re.fullmatch(r"[A-Za-z0-9_-]{1,60}", f.get("format_id", ""))]
    audio = next((f for f in reversed(tracks) if f.get("ext") == "m4a"
                  and f.get("vcodec") == "none"), None)
    rows = {}
    for f in tracks:
        height = f.get("height")
        if not height or f.get("ext") != "mp4" or f.get("vcodec") == "none":
            continue
        extra = audio if f.get("acodec") == "none" else None
        if not extra and f.get("acodec") == "none":
            continue
        parts = [f, extra] if extra else [f]
        sizes = [p.get("filesize") or p.get("filesize_approx") for p in parts]
        rows[height] = dict(mode="v:" + "+".join(p["format_id"] for p in parts),
                            label=f"{height}p", height=height, silent=False,
                            bytes=sum(sizes) if all(sizes) else None,
                            exact=bool(not extra and f.get("filesize")))
    choices = [rows[h] for h in sorted(rows, reverse=True)[:18]]
    if audio or rows:
        choices.append(dict(mode="mp3", label="192 kbps", height=None, silent=False,
                            bytes=round(duration * 24000), exact=False))
    return dict(title=info.get("title", "")[:200], author=(info.get("uploader") or "")[:200],
                duration=duration, rows=choices, listed=[], engine="yt-dlp")


class ToolError(Exception):
    def __init__(self, detail, returncode=None, tool="yt-dlp"):
        super().__init__(detail)
        self.returncode = returncode
        self.tool = tool


def classify_failure(stderr):
    # Do not log stderr: it may contain signed media URLs or request data.
    detail = re.split(r"(?m)^ERROR:", stderr)[-1]
    for pattern, code in (
        (r"\bHTTP(?: Error|/\d(?:\.\d)?)? 429\b", "HTTP_429"),
        (r"\b(?:current session|your account) has been rate-limited", "SESSION_LIMIT"),
        (r"\btoo many requests\b|\brate[ -]limit(?:ed|ing)?\b", "RATE_LIMIT"),
        (r"sign in|confirm you.re not a bot|login required", "VERIFICATION"),
        (r"HTTP Error 403\b", "HTTP_403"),
        (r"timed out|timeout", "TIMEOUT"),
        (r"requested format|no video formats", "NO_FORMAT"),
        (r"private video|video unavailable", "UNAVAILABLE"),
        (r"captcha|verify your age", "VERIFICATION"),
        (r"not available in your country|geo.restricted", "REGION"),
        (r"content isn['’]t available|temporarily unavailable", "SOURCE_UNAVAILABLE"),
        (r"name resolution|getaddrinfo|failed to resolve", "DNS"),
        (r"certificate verify failed|SSL:|TLS handshake", "TLS"),
        (r"connection (?:reset|refused|aborted)|network is unreachable", "CONNECTION"),
        (r"no space left|disk quota", "STORAGE"),
        (r"permission denied|read-only file system", "PERMISSIONS"),
        (r"no module named|modulenotfounderror|importerror", "DEPENDENCY"),
        (r"unrecognized arguments|no such option|invalid filter", "OPTIONS"),
        (r"javascript runtime|challenge solving|signature extraction|n challenge", "PLAYER_JS"),
        (r"unable to download|failed to download", "FETCH_FAILED"),
        (r"unable to extract|failed to extract", "PARSE_FAILED"),
    ):
        if re.search(pattern, detail, re.I):
            return code
    return "TOOL_ERROR"


def diagnostic(exc):
    # Only fixed labels and numeric status codes may cross the relay.
    detail = str(exc)
    code = classify_failure(detail)
    if exc.returncode is not None and exc.returncode < 0:
        code = "PROCESS_SIGNAL"
    elif not detail.strip():
        code = "EMPTY_STDERR"
    statuses = re.findall(r"\bHTTP(?: Error|/\d(?:\.\d)?)? ([45]\d\d)\b", detail, re.I)
    # A final parsing failure can hide an earlier rate-limit response.
    if "429" in statuses and code in {"PARSE_FAILED", "FETCH_FAILED", "TOOL_ERROR"}:
        code = "HTTP_429"
    evidence = sorted({classify_failure(line) for line in detail.splitlines()} - {"TOOL_ERROR", code})
    return code, (f"tool={exc.tool} exit={exc.returncode} code={code} "
                  f"http={','.join(statuses[-3:]) or '-'} hints={','.join(evidence) or '-'}")


def cooldown(streak):
    return min(3600, 60 * 2 ** min(streak - 1, 6))


async def run(folder, *args):
    proc = await asyncio.create_subprocess_exec(
        *args, cwd=folder, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        stdout, stderr = await proc.communicate()
    finally:
        if proc.returncode is None:
            proc.kill()
            await proc.wait()
    if proc.returncode:
        raise ToolError(stderr.decode(errors="replace"), proc.returncode,
                        "yt-dlp" if args[0] == sys.executable else "ffmpeg")
    return stdout


async def process(video, mode, inspect, link, folder):
    url = "https://www.youtube.com/watch?v=" + video
    common = [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-plugin-dirs",
              "--no-playlist", "--no-cache-dir", "--quiet", "--no-progress",
              "--use-extractors", "youtube", "--js-runtimes", "node", "--ffmpeg-location", FF,
              "--socket-timeout", "15", "--retries", "0", "--extractor-retries", "0",
              "--max-filesize", str(LIMIT), "--match-filter", "!is_live & duration <= 3600"]
    if inspect:
        raw = await run(folder, *common, "--dump-single-json", "--skip-download", url)
        data = describe(json.loads(raw))
        if not data["rows"]:
            return error("No compatible formats.", 422)
        if len(cache) >= 80:
            cache.pop(next(iter(cache)))
        expiry = time.monotonic() + 120
        cache[video] = (expiry, data)
        # Keep signed stream metadata private and bounded independently of public rows.
        if len(raw) <= 2 * 1024 * 1024:
            if len(sources) >= 6:
                sources.pop(next(iter(sources)))
            sources[video] = (expiry, raw)
        return JSONResponse(data)

    source = [url]
    cached = sources.get(video)
    if cached and cached[0] > time.monotonic():
        (folder / "source.json").write_bytes(cached[1])
        source = ["--load-info-json", "source.json"]
    audio = mode == "mp3"
    ext = "mp3" if audio else "mp4"
    output = folder / ("clip." + ext)
    if audio:
        await run(folder, *common, "-f", "ba/b", "-o", "source.media", *source)
        if (folder / "source.media").exists():
            await run(folder, FF, "-nostdin", "-loglevel", "error", "-protocol_whitelist",
                      "file", "-i", "source.media", "-vn", "-t", "3600", "-c:a",
                      "libmp3lame", "-b:a", "192k", output.name)
    else:
        if mode.startswith("v:"):
            parts = mode[2:].split("+")
            selector = parts[0] + "[ext=mp4][vcodec!=none]"
            if len(parts) == 2:
                selector += "+" + parts[1] + "[vcodec=none][acodec!=none]"
        else:
            selector = f"bv[ext=mp4][height<={mode}]+ba[ext=m4a]/b[ext=mp4][height<={mode}]"
        await run(folder, *common, "-f", selector, "--merge-output-format", "mp4",
                  "-o", "clip.%(ext)s", *source)
    if not output.exists() or not 0 < output.stat().st_size <= LIMIT:
        return error("No output within the 128 MiB limit.", 413)
    token = secrets.token_hex(24)
    path = app.state.root / (token + "." + ext)
    output.replace(path)
    if not link:
        return FileResponse(path, filename=output.name, background=BackgroundTask(path.unlink, missing_ok=True))
    expires = time.time() + TTL
    revoke = secrets.token_hex(32)
    files[token] = (path, expires, revoke)
    return JSONResponse(dict(path="/api/download?request=" + token, name=output.name,
                             size=path.stat().st_size, expires=int(expires * 1000), revoke=revoke))


@app.post("/api/youtube-mp4")
async def media(req: Request):
    global next_start, limit_streak, last_limit, limited_until
    if not authorized(req):
        return error("Unauthorized", 401)
    raw = bytearray()
    async for chunk in req.stream():
        if len(raw) + len(chunk) > 4096:
            return error("Invalid request size", 400)
        raw.extend(chunk)
    try:
        body = json.loads(raw)
    except (ValueError, RecursionError):
        return error("Invalid JSON", 400)
    if not isinstance(body, dict):
        return error("Invalid request", 400)
    match = re.fullmatch(r"https://www\.youtube\.com/watch\?v=([A-Za-z0-9_-]{11})", str(body.get("url")))
    inspect = body.get("action") == "inspect"
    mode = str(body.get("mode"))
    if not match or not (inspect or re.fullmatch(r"720|1080|2160|mp3|v:[A-Za-z0-9_-]{1,60}(?:\+[A-Za-z0-9_-]{1,60})?", mode)):
        return error("Invalid YouTube URL or format", 400)
    video = match[1]
    now = time.monotonic()
    if inspect and video in cache and cache[video][0] > now:
        return JSONResponse(cache[video][1])
    if now < limited_until:
        return error("YouTube rate limited this processor. Try later.", 429, math.ceil(limited_until - now))
    if busy.locked() or now < next_start:
        return error("Processor busy. Please wait.", 429, max(5, math.ceil(next_start - now)))
    sweep()
    if not inspect and len(files) >= 8:
        return error("Temporary storage busy.", 429, 30)
    async with busy:
        next_start = now + 5
        try:
            with tempfile.TemporaryDirectory(dir=app.state.root) as tmp:
                async with asyncio.timeout(45 if inspect else 145):
                    result = await process(video, mode, inspect, body.get("delivery") == "link", Path(tmp))
                    if result.status_code == 200:
                        limit_streak = 0
                    return result
        except TimeoutError:
            logger.warning("processor timeout inspect=%s", inspect)
            return error("Media processing timed out.", 504, 30)
        except ValueError:
            return error("Choose a recorded video up to 60 minutes.", 422)
        except ToolError as exc:
            sources.pop(video, None)
            cache.pop(video, None)
            code, summary = diagnostic(exc)
            retry = 0
            if code in {"HTTP_429", "RATE_LIMIT", "SESSION_LIMIT"}:
                now = time.monotonic()
                limit_streak = 1 if now - last_limit > 7200 else limit_streak + 1
                last_limit = now
                retry = cooldown(limit_streak)
                limited_until = now + retry
            logger.warning("extractor failed inspect=%s %s retry_seconds=%d", inspect, summary, retry)
            if inspect and body.get("diagnostics") is True:
                return error(summary, 429 if retry else 422, retry)
            if retry:
                return error("YouTube rate limited this processor. Try later.", 429, retry)
            return error("This source or format is unavailable.", 422)


@app.api_route("/api/download", methods=["GET", "HEAD", "DELETE"])
async def download(req: Request):
    if not authorized(req):
        return error("Unauthorized", 401)
    token = req.query_params.get("request", "")
    item = files.get(token)
    if not item or item[1] <= time.time():
        return error("Expired", 410)
    path, _, revoke = item
    if req.method == "DELETE":
        if not secrets.compare_digest(req.headers.get("x-revoke", "").encode(), revoke.encode()):
            return error("Invalid proof", 403)
        path.unlink(missing_ok=True)
        del files[token]
        return Response(status_code=204)
    return FileResponse(path, filename="clip" + path.suffix, headers={"Cache-Control": "private, no-store"})
