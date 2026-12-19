import { installTools } from "../../../scripts/install-downloader.mjs";
import { validOrigin } from "../../../lib/origin";
import { execFile } from "node:child_process";
import type { ExecFileOptions } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";

function run(binary: string, args: string[], options: ExecFileOptions) {
  return new Promise<void>((resolve, reject) => {
    execFile(binary, args, {...options, encoding: "utf8"}, (error, _stdout, stderr) => {
      if (error) reject(Object.assign(error, {stderr}));
      else resolve();
    });
  });
}
let toolCache: Promise<string> | undefined;
async function prepareTools() {
  const path = resolve("download-tools");
  if (
    await Promise.all([
      stat(join(path, "yt-dlp")),
      stat(join(path, "_internal/base_library.zip")),
    ]).then(
      () => true,
      () => false,
    )
  )
    return path;
  const cache = await mkdtemp(join(tmpdir(), "clip-tools-"));
  try {
    await installTools(cache);
    return cache;
  } catch (error) {
    await rm(cache, { recursive: true, force: true });
    toolCache = undefined;
    throw error;
  }
}
export function GET() {
  return Response.json(
    { version: 7 },
    { headers: { "Cache-Control": "no-store" } },
  );
}
let active = false;
let nextStart = 0;
export async function POST(req: Request) {
  if (!validOrigin(req)) return new Response("Invalid origin", { status: 403 });
  if (Number(req.headers.get("content-length")) !== 11)
    return new Response("Invalid video ID", { status: 400 });
  const id = await req.text();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(id))
    return new Response("Invalid video ID", { status: 400 });
  if (active || Date.now() < nextStart)
    return new Response("Downloader busy. Try again in a few seconds.", {
      status: 429,
    });
  active = true;
  nextStart = Date.now() + 5000;
  let dir;
  try {
    dir = await mkdtemp(join(tmpdir(), "clip-"));
    const windows = process.platform === "win32";
    const tools = windows
      ? ""
      : await (toolCache ??= prepareTools()).catch(() => "");
    if (!windows && !tools)
      return new Response("Server could not provision the download tools.", {
        status: 503,
      });
    const binary = windows
      ? resolve(".venv/Scripts/yt-dlp.exe")
      : join(tools, "yt-dlp");
    const ffmpeg = windows
      ? resolve(".tools/ffmpeg.exe")
      : join(tools, "ffmpeg");
    const merge = await stat(ffmpeg).then(
      () => true,
      () => false,
    );
    if (!windows) {
      for (const tool of merge ? [binary, ffmpeg] : [binary]) {
        const info = await stat(tool);
        if (!(info.mode & 0o100)) await chmod(tool, 0o755);
      }
    }
    const options = {
      cwd: dir,
      timeout: 90000,
      signal: req.signal,
      windowsHide: true,
      env: windows
        ? process.env
        : {
            NODE_ENV: process.env.NODE_ENV,
            PATH: process.env.PATH,
            HOME: dir,
            TMPDIR: dir,
            LANG: "C.UTF-8",
          },
    };
    if (!windows) {
      const startup = await run(binary, ["--version"], {
        ...options,
        timeout: 10000,
      }).catch((error) => {
        const reason = String(error.stderr || error.message);
        console.error("Downloader startup failed", reason.slice(-500));
        return /GLIBC_[\d.]+.*not found/.test(reason)
          ? "Incompatible Linux system library."
          : /failed to map|operation not permitted|permission denied/i.test(
                reason,
              )
            ? "Hosting denied loading the bundled runtime libraries."
            : /No such file or directory|not found/i.test(reason)
              ? "A required Linux runtime library is missing."
              : "The bundled downloader failed its startup check.";
      });
      if (typeof startup === "string")
        return new Response(startup, { status: 503 });
    }
    await run(
      binary,
      [
        "--ignore-config",
        "--no-cache-dir",
        "--no-playlist",
        "--quiet",
        "--no-progress",
        "--socket-timeout",
        "12",
        "--retries",
        "1",
        "--extractor-retries",
        "1",
        "--match-filter",
        "!is_live & duration <= 1800",
        "--max-filesize",
        "32M",
        "--js-runtimes",
        "node:" + process.execPath,
        ...(merge ? ["--ffmpeg-location", ffmpeg] : []),
        "-f",
        merge
          ? "bv[ext=mp4][height<=720]+ba[ext=m4a]/b[ext=mp4][height<=720]"
          : "b[ext=mp4][height<=720]",
        "--merge-output-format",
        "mp4",
        "-o",
        "clip.%(ext)s",
        "https://www.youtube.com/watch?v=" + id,
      ],
      options,
    );
    const file = join(dir, "clip.mp4");
    const size = (await stat(file)).size;
    if (!size || size > 32 * 1024 * 1024)
      return new Response("Choose a video under 32 MiB.", { status: 413 });
    const data = await readFile(file);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": "video/mp4",
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="' + id + '.mp4"',
      },
    });
  } catch (err: any) {
    const detail = String(err.stderr || err.message || "").replace(
      /\x1b\[[0-9;]*m/g,
      "",
    );
    console.error(
      "Download failed",
      err.code,
      err.killed,
      detail.replace(/https?:\/\/\S+/g, "[url]").slice(-900),
    );
    const reasons: [RegExp, string][] = [
      [
        /bot|sign.in|login required/i,
        "YouTube requires verification from the hosting server.",
      ],
      [
        /HTTP Error (429|403)|too many requests/i,
        "YouTube refused the request from this hosting server.",
      ],
      [
        /format is not available|no video formats/i,
        "YouTube did not offer a compatible MP4 format to this server.",
      ],
      [
        /certificate|SSL|TLS/i,
        "The hosting server could not verify the media connection.",
      ],
      [
        /PYI-|python|libz|GLIBC|shared object|failed to map/i,
        "The server could not initialize the download runtime.",
      ],
      [/ffmpeg|postprocess/i, "The server could not merge audio and video."],
      [
        /cannot allocate|memory|resource temporarily|pthread|spawn.*EAGAIN/i,
        "Hosting resource limit reached.",
      ],
      [
        /network is unreachable|name resolution|timed out|connection reset/i,
        "The hosting server could not reach YouTube.",
      ],
      [
        /unavailable|private video|removed/i,
        "Video unavailable from this hosting region.",
      ],
      [
        /extractor|unable to extract|player response/i,
        "The server could not read YouTube video information.",
      ],
    ];
    for (const [pattern, message] of reasons)
      if (pattern.test(detail)) return new Response(message, { status: 422 });
    if (err.signal)
      return new Response(
        "Hosting stopped the downloader before it finished.",
        { status: 503 },
      );
    if (
      err.code === "ENOENT" &&
      err.syscall === "stat" &&
      err.path !== join(dir || "", "clip.mp4")
    )
      return new Response("Download tools missing from the server build.", {
        status: 503,
      });
    if (err.code === "EACCES" || err.code === "EPERM")
      return new Response("Server denied execution of the download tools.", {
        status: 503,
      });
    if (/confirm you.re not a bot|sign in to confirm/i.test(err.stderr || ""))
      return new Response(
        "YouTube requires verification from this hosting server.",
        { status: 422 },
      );
    if (
      /failed to load python|cannot open shared object|GLIBC_|permission denied/i.test(
        err.stderr || "",
      )
    )
      return new Response(
        "The hosting runtime cannot launch the download tool.",
        { status: 503 },
      );
    if (
      err.code === "EACCES" ||
      (err.code === "ENOENT" && err.syscall?.startsWith("spawn"))
    )
      return new Response("Download tool unavailable on this server.", {
        status: 503,
      });
    return new Response(
      "Try a public recorded video under 30 minutes and 32 MiB. The source may restrict access.",
      { status: 422 },
    );
  } finally {
    active = false;
    if (dir)
      await rm(dir, { recursive: true, force: true }).catch(() =>
        console.error("Temporary file cleanup failed"),
      );
  }
}
