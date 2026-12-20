"""Single-worker YouTube processor for the Clipnest relay."""
import asyncio
import json
import logging
import math
import os
import re
import secrets
import shutil
import signal
import sys
import tempfile
import time
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from starlette.background import BackgroundTask
from yt_dlp.version import __version__

FREE = os.getenv("RENDER_FREE_MODE") == "1"
DURATION = 300 if FREE else 3600
LIMIT = (32 if FREE else 128) * 1024 * 1024
TTL = 300 if FREE else 600
FF = os.getenv("FFMPEG_PATH") or shutil.which("ffmpeg")
SECRET = os.getenv("PROCESSOR_SECRET", "").encode()
logger = logging.getLogger("uvicorn.error")
files = {}
cache = {}
sources = {}
busy = asyncio.Lock()
next_start = 0
limits = {}  # provider -> (streak, last failure, cooldown deadline)


async def discard(token):
    item = files.pop(token, None)
    if item:
        item[0].unlink(missing_ok=True)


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
    if FREE:
        if not shutil.which("ffprobe"):
            raise RuntimeError("FFprobe required")
        logger.info("Free HTTP mode: one active job, ephemeral files, no queue")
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
    if FREE:
        return JSONResponse({"error": message}, status, headers)
    return PlainTextResponse(message, status, headers)


def authorized(req):
    return len(SECRET) >= 32 and secrets.compare_digest(
        req.headers.get("authorization", "").encode(), b"Bearer " + SECRET)


@app.exception_handler(Exception)
async def internal_error(req, exc):
    return error("Processor unavailable", 503)


@app.get("/api/youtube-mp4")
async def health():
    if FREE:
        return {"ok": True, "processor": "fastapi", "mode": "free", "queue": False,
                "persistent": False, "busy": busy.locked(), "maxBytes": LIMIT,
                "maxSeconds": DURATION, "sleepPossible": True}
    return {"version": 25, "processor": "fastapi", "yt_dlp": __version__}


SOCIAL = re.compile(
    r"https://www\.(?:facebook\.com/(?:watch/\?v=|reel/)[0-9]{5,25}"
    r"|instagram\.com/(?:reel|p|tv)/[A-Za-z0-9_-]{4,40}/)"
)


async def check_duration(folder, filename):
    raw = await run(folder, "ffprobe", "-v", "error", "-protocol_whitelist", "file",
                    "-show_entries", "format=duration", "-of", "json", filename)
    if not 0 < float(json.loads(raw).get("format", {}).get("duration") or 0) <= DURATION:
        raise ValueError("Invalid duration")


def describe(info, social=False):
    duration = info.get("duration")
    if info.get("is_live") or (not (social and duration is None) and not (duration and 0 < duration <= DURATION)):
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
        silent = not extra and f.get("acodec") == "none"
        if silent and (not social or height in rows):
            continue
        parts = [f, extra] if extra else [f]
        sizes = [p.get("filesize") or p.get("filesize_approx") for p in parts]
        rows[height] = dict(mode="v:" + "+".join(p["format_id"] for p in parts),
                            label=f"{height}p", height=height, silent=silent,
                            bytes=round(sum(sizes)) if all(sizes) else None,
                            exact=bool(not extra and f.get("filesize")))
    choices = [rows[h] for h in sorted(rows, reverse=True)[:18]]
    if audio or any(not row["silent"] for row in choices):
        choices.append(dict(mode="mp3", label="192 kbps", height=None, silent=False,
                            bytes=round(duration * 24000) if duration else None, exact=False))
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
        *args, cwd=folder, start_new_session=os.name == "posix", stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    try:
        stdout, stderr = await proc.communicate()
    finally:
        if os.name == "posix" and proc.returncode is None:
            with suppress(ProcessLookupError):
                os.killpg(proc.pid, signal.SIGKILL)
        elif proc.returncode is None:
            proc.kill()
        if proc.returncode is None:
            await proc.wait()
    if proc.returncode:
        raise ToolError(stderr.decode(errors="replace"), proc.returncode,
                        "yt-dlp" if args[0] == sys.executable else "ffmpeg")
    return stdout


async def process(video, mode, inspect, link, folder):
    social = bool(SOCIAL.fullmatch(video))
    url = video if social else "https://www.youtube.com/watch?v=" + video
    extractor = "youtube"
    if social:
        extractor = "instagram" if url.startswith("https://www.instagram.com/") else "facebook,facebook:reel"
    common = [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-plugin-dirs",
              "--no-playlist", "--no-cache-dir", "--quiet", "--no-progress",
              "--use-extractors", extractor, "--js-runtimes", "node", "--ffmpeg-location", FF,
              "--socket-timeout", "15", "--retries", "0", "--extractor-retries", "0",
              "--max-filesize", str(LIMIT), "--match-filter", f"!is_live & duration <= {DURATION}"]
    if social:
        common[-1] = f"!is_live & duration <=? {DURATION}"
        common.extend(["--playlist-end", "1"])
    if FREE:
        common.extend(["--fragment-retries", "0", "--file-access-retries", "0"])
    if inspect:
        raw = await run(folder, *common, "--dump-single-json", "--skip-download", url)
        info = json.loads(raw)
        if social and "entries" in info:
            return error("Paste a single video or Reel link.", 422)
        data = describe(info, social)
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
            if social:
                await check_duration(folder, "source.media")
            await run(folder, FF, "-nostdin", "-loglevel", "error", "-protocol_whitelist",
                      "file", "-i", "source.media", "-vn", "-t", str(DURATION), "-c:a",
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
        return error(f"No output within the {LIMIT // 1048576} MiB limit.", 413)
    if social and not audio:
        await check_duration(folder, output.name)
    token = secrets.token_hex(24)
    path = app.state.root / (token + "." + ext)
    output.replace(path)
    if not link:
        files[token] = (path, time.time() + TTL, secrets.token_hex(32))
        return FileResponse(path, filename=output.name, background=BackgroundTask(discard, token))
    expires = time.time() + TTL
    revoke = secrets.token_hex(32)
    files[token] = (path, expires, revoke)
    return JSONResponse(dict(path="/api/download?request=" + token, name=output.name,
                             size=path.stat().st_size, expires=int(expires * 1000), revoke=revoke))


@app.post("/api/youtube-mp4")
async def media(req: Request):
    global next_start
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
    video = match[1] if match else str(body.get("url"))
    if not (match or (FREE and SOCIAL.fullmatch(video))) or not (inspect or re.fullmatch(r"720|1080|2160|mp3|v:[A-Za-z0-9_-]{1,60}(?:\+[A-Za-z0-9_-]{1,60})?", mode)):
        return error("Invalid video URL or format", 400)
    if FREE:

        if (body.keys() - {"url", "action", "mode", "diagnostics", "delivery", "authorized"}
                or body.get("action") not in (None, "inspect")
                or body.get("delivery") not in (None, "link")
                or (inspect and "mode" in body)):
            return error("Invalid request", 400)
        if not inspect and body.get("authorized") is not True:
            return error("Media not authorized", 403)
    provider = "youtube" if match else ("instagram" if video.startswith("https://www.instagram.com/") else "facebook")
    limited_until = limits.get(provider, (0, 0, 0))[2]
    now = time.monotonic()
    if inspect and video in cache and cache[video][0] > now:
        return JSONResponse(cache[video][1])
    if now < limited_until:
        return error("The source rate limited this processor. Try later.", 429, math.ceil(limited_until - now))
    if busy.locked() or now < next_start:
        return error("Processor busy. Please wait.", 429, max(5, math.ceil(next_start - now)))
    sweep()
    if not inspect and len(files) >= (2 if FREE else 8):
        return error("Temporary storage busy.", 429, 30)
    async with busy:
        next_start = now + 5
        try:
            with tempfile.TemporaryDirectory(dir=app.state.root) as tmp:
                async with asyncio.timeout((25 if inspect else 60) if FREE else (45 if inspect else 145)):
                    result = await process(video, mode, inspect, body.get("delivery") == "link", Path(tmp))
                    if result.status_code == 200:
                        limits.pop(provider, None)
                    return result
        except TimeoutError:
            logger.warning("processor timeout inspect=%s", inspect)
            return error("Media processing timed out.", 504, 30)
        except ValueError:
            return error(f"Choose a recorded video up to {DURATION // 60} minutes.", 422)
        except ToolError as exc:
            sources.pop(video, None)
            cache.pop(video, None)
            code, summary = diagnostic(exc)
            retry = 0
            if code in {"HTTP_429", "RATE_LIMIT", "SESSION_LIMIT"}:
                now = time.monotonic()
                streak, last_limit, _ = limits.get(provider, (0, 0, 0))
                streak = 1 if now - last_limit > 7200 else streak + 1
                retry = cooldown(streak)
                limits[provider] = (streak, now, now + retry)
            logger.warning("extractor failed inspect=%s %s retry_seconds=%d", inspect, summary, retry)
            if not FREE and inspect and body.get("diagnostics") is True:
                return error(summary, 429 if retry else 422, retry)
            if retry:
                return error("The source rate limited this processor. Try later.", 429, retry)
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
