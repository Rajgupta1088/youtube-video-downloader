import { relayMedia, workerAuthorized } from "../../../lib/processor.mjs";
import { createInspectionGate } from "../../../lib/inspection-gate.mjs";
import { classify } from "../../../lib/failures.mjs";
import {downloadAllowed} from "../../../lib/permission.mjs";
import {maxBytes,setting} from "../../../lib/delivery.mjs";
const maxSeconds=setting("MAX_VIDEO_DURATION_SECONDS",3600,3600);
import { describeMedia, isVariant } from "../../../lib/describe-media.mjs";
import { nodeYoutube } from "../../../lib/node-youtube.mjs";
import { publish, listedExports } from "../../../lib/downloads";
import {
  mediaLink,
  choices,
  formatArgs,
  audioArgs,
} from "../../../lib/media-link.mjs";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { installTools } from "../../../scripts/install-downloader.mjs";
import { validOrigin } from "../../../lib/origin";
import { isHosted } from "../../../lib/site-origins.mjs";
import { execFile } from "node:child_process";
import type { ExecFileOptions } from "node:child_process";
import { chmod, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";

function run(binary: string, args: string[], options: ExecFileOptions) {
  return new Promise<string>((resolve, reject) => {
    execFile(
      binary,
      args,
      { ...options, maxBuffer: 12 * 1024 * 1024, encoding: "utf8" },
      (error, _stdout, stderr) => {
        if (error) reject(Object.assign(error, { stderr }));
        else resolve(_stdout);
      },
    );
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
    { version: 22 },
    { headers: { "Cache-Control": "no-store" } },
  );
}
type Media = NonNullable<ReturnType<typeof describeMedia>>;
const cache = new Map<string, { info: Media; until: number }>();
const noStore = { "Cache-Control": "private,no-store" };
async function youtubePreview(url: string) {
  try {
    const response = await fetch(
      "https://www.youtube.com/oembed?format=json&url=" +
        encodeURIComponent(url),
      {
        redirect: "error",
        signal: AbortSignal.timeout(4500),
        cache: "no-store",
      },
    );
    if (response.ok) {
      const data = await response.json();
      return {
        title: String(data.title || "").slice(0, 200),
        author: String(data.author_name || "").slice(0, 160),
      };
    }
  } catch {}
  return { title: "YouTube", author: "" };
}
const inspectOnce = createInspectionGate();
const inspectOther = createInspectionGate();
let active = false;
let nextStart = 0;
function paired(req: Request) {
  return req.headers.get("host") === "127.0.0.1:3200" &&
    isHosted(req.headers.get("origin"));
}
const cors = (req: Request) => ({
  "Access-Control-Allow-Origin": req.headers.get("origin")!,
  "Access-Control-Expose-Headers": "Retry-After",
  "Access-Control-Allow-Methods": "POST",
  "Access-Control-Allow-Headers": "Content-Type, X-Clipnest-Local",
  "Access-Control-Allow-Private-Network": "true",
  Vary: "Origin",
});
export function OPTIONS(req: Request) {
  return paired(req)
    ? new Response(null, { status: 204, headers: cors(req) })
    : new Response(null, { status: 403 });
}
export async function POST(req: Request) {
  if (process.env.RENDER_FREE_MODE === "1") {
    if (!validOrigin(req)) return new Response("Invalid origin", {status:403});
    return processMedia(req);
  }
  if (process.env.PROCESSOR_ONLY === "1") {
    if (!workerAuthorized(req, process.env.PROCESSOR_SECRET))
      return new Response(null, { status: 401 });
    return processMedia(req);
  }
  if (paired(req) && req.headers.get("x-clipnest-local") === "1") {
    if (new URL(req.url).searchParams.get("health") === "1")
      return new Response(null, { status: 204, headers: cors(req) });
    const result = await processMedia(req);
    for (const [key, value] of Object.entries(cors(req))) result.headers.set(key, value);
    return result;
  }
  if (!validOrigin(req)) return new Response("Invalid origin", { status: 403 });
  return processMedia(req);
}
async function processMedia(req: Request) {
  const length = Number(req.headers.get("content-length"));
  if (!length || length > 4096)
    return new Response("Invalid request size", { status: 400 });
  const raw = await req.text();
  const legacy = /^[a-zA-Z0-9_-]{11}$/.test(raw);
  let payload;
  try {
    payload = legacy
      ? { url: "https://youtu.be/" + raw, mode: "720" }
      : JSON.parse(raw);
  } catch {
    return new Response("Invalid link", { status: 400 });
  }
  const link = mediaLink(payload?.url);
  const mode = payload?.mode;
  const inspect = payload?.action === "inspect";
  const progressive = !inspect && link?.site === "YouTube" &&
    mode === "progressive" && payload.delivery === "link";
  if (!link || (!inspect && !progressive && !choices.includes(mode) && !isVariant(mode)))
    return new Response("Use a supported public video link and format.", {
      status: 400,
    });
  if (process.env.PROCESSOR_ONLY === "1" && link.site !== "YouTube")
    return new Response(null, { status: 400 });
  const ext = mode === "mp3" ? "mp3" : "mp4";
  const id = link.id;
  const free = process.env.RENDER_FREE_MODE === "1";
  if (free && link.site === "Facebook" && "short" in link && link.short)
    return new Response("Open the Facebook share link and paste the full video or Reel URL.", {status:400});
  if (free && !inspect && payload.authorized !== true)
    return new Response("Confirm that you own this media or have permission to download it.", {
      status: 403, headers: { ...noStore, "X-Error-Code": "SOURCE_UNAUTHORIZED" },
    });
  const listed =
    !free && inspect && link.site === "YouTube" ? await listedExports(id) : [];
  if(!listed.length && !downloadAllowed(link.site,id)){
    return new Response("This item is not approved for link downloads. Upload your own authorized export instead.",
      {status:403,headers:{...noStore,"X-Error-Code":"SOURCE_UNAUTHORIZED"}});
  }
  const diagnostics: object[] | undefined =
    inspect && link.site === "YouTube" && payload.diagnostics === true ? [] : undefined;
  const cached = cache.get(link.url);
  if (inspect && !diagnostics && cached && cached.until > Date.now())
    return Response.json({ ...cached.info, listed }, { headers: noStore });
  if (inspect && listed.length)
    return Response.json(
      { ...(await youtubePreview(link.url)), rows: [], listed },
      { headers: noStore },
    );
  const delivery = payload.delivery;
  const remote = link.site === "YouTube" && process.env.PROCESSOR_URL &&
    process.env.PROCESSOR_ONLY !== "1" && !paired(req);
  const job = JSON.stringify({ url: link.url, action: inspect ? "inspect" : undefined,
    authorized: free && !inspect ? true : undefined,
    diagnostics: diagnostics ? true : undefined,
    mode: inspect ? undefined : free && progressive ? "720" : mode, delivery: delivery === "link" ? "link" : undefined });
  const execute = async () => {
    if (free) return (await relayMedia(req, job)) ?? new Response("Processor unavailable", {status:503});
    if (remote) {
      const response = await relayMedia(req, job);
      if (response) {
        if (inspect && response.ok && process.env.QUEUE_SOURCE_JOBS === "1")
          response.headers.set("X-Background-Jobs", "1");
        return response;
      }
      console.warn("Loopback processor refused connection. Processing in Next.js.");
    }
    let dir;
    const failures: Record<string, string> = {};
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
      if (!merge && mode === "mp3")
        return new Response("MP3 conversion requires FFmpeg on this server.", {
          status: 503,
        });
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
          ? { NODE_ENV:process.env.NODE_ENV,PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:dir,TMP:dir,USERPROFILE:dir }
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
        })
          .then(() => null)
          .catch((error) => {
            const reason = String(error.stderr || error.message);
            console.error(JSON.stringify({event:"downloader_startup_failed"}));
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
      let source = link.url;
      if ("short" in link && link.short) {
        for (let count = 0; count < 3; count++) {
          const res = await fetch(source, {
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
            cache: "no-store",
          });
          await res.body?.cancel();
          const location = res.headers.get("location");
          const target = location
            ? mediaLink(new URL(location, source).href)
            : null;
          if (!target || target.site !== "Facebook" || target.url === source)
            return new Response("Paste the full Facebook video or reel link.", {
              status: 422,
            });
          source = target.url;
          if (!("short" in target)) break;
        }
      }
      const common = [
        "--ignore-config",
        "--no-cache-dir",
        "--no-playlist",
        "--playlist-end",
        "1",
        "--no-plugin-dirs",
        "--use-extractors",
        "youtube,instagram,facebook,facebook:reel,facebookredirecturl,tiktok,vm.tiktok",
        "--quiet",
        "--no-progress",
        "--socket-timeout",
        "12",
        "--retries",
        "1",
        "--extractor-retries",
        "1",
        "--match-filter",
        "!is_live & duration <=? "+maxSeconds,
        "--max-filesize",
        String(maxBytes),
        "--js-runtimes",
        "node:" + process.execPath,
        ...(merge ? ["--ffmpeg-location", ffmpeg] : []),
      ];
      const node = !progressive && link.site === "YouTube" && (inspect || mode !== "mp3")
        ? await nodeYoutube({
            id, mode, inspect, merge, dir, signal: req.signal, failures, diagnostics,
            mux: () => run(ffmpeg, [
              "-nostdin", "-loglevel", "error", "-protocol_whitelist", "file",
              "-i", "video.mp4", "-protocol_whitelist", "file", "-i", "audio.m4a",
              "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", "clip.mp4",
            ], { ...options, timeout: 20000 }),
          })
        : null;
      const engine = node?.engine ?? "yt-dlp";
      if (inspect) {
        const info = node?.info ?? describeMedia(JSON.parse(await run(
          binary,
          [...common, "--skip-download", "--dump-single-json", source],
          { ...options, timeout: 45000 },
        )), merge);
        if (!info || (info.duration && info.duration>maxSeconds))
          return new Response("Choose a recorded video up to 60 minutes.", {
            status: 422,
          });
        if (cache.size >= 80) cache.delete(cache.keys().next().value!);
        const details = { ...info, engine };
        cache.set(link.url, { info: details, until: Date.now() + 120000 });
        return Response.json({ ...details, listed, diagnostics }, { headers: noStore });
      }
      if (!node) await run(
        binary,
        [
          ...common,
          // yt-dlp resolves and consumes the temporary URL on this server.
          ...(progressive ? ["-f", "best[ext=mp4][protocol=https]"] : formatArgs(mode, merge)),
          "-o",
          mode === "mp3" ? "source.media" : "clip.%(ext)s",
          source,
        ],
        options,
      );
      if (mode === "mp3") {
        const input = await stat(join(dir, "source.media")).catch(() => null);
        if (!input || input.size > 128 * 1024 * 1024)
          return new Response("No accessible audio within the file limit.", {
            status: 422,
          });
        await run(ffmpeg, audioArgs(), { ...options, timeout: 20000 }).catch(
          (err) => {
            console.error(JSON.stringify({event:"conversion_failed",code:"FFMPEG_FAILED"}));
            throw err;
          },
        );
      }
      const file = join(dir, "clip." + ext);
      const size = (await stat(file).catch(() => null))?.size;
      if (!size)
        return new Response(
          "No file was produced. Choose a recorded video up to 60 minutes and 128 MiB.",
          { status: 422 },
        );
      if (size > maxBytes)
        return new Response("Choose a video within the file size limit.", { status: 413 });
      if (delivery === "link") {
        const ticket = await publish(file, id + "." + ext);
        ticket.headers.set("X-Download-Engine", engine);
        if (node?.reused) ticket.headers.set("X-Format-Reused", "yes");
        return ticket;
      }
      const folder = dir;
      const stream = createReadStream(file);
      stream.once(
        "close",
        () =>
          void rm(folder, { recursive: true, force: true }).catch(() =>
            console.error("Cleanup failed"),
          ),
      );
      const response = new Response(Readable.toWeb(stream) as ReadableStream, {
        headers: {
          "Content-Type": ext === "mp3" ? "audio/mpeg" : "video/mp4",
          "Content-Length": String(size),
          "X-Download-Engine": engine,
          "Cache-Control": "private, no-store",
          "Content-Disposition": 'attachment; filename="' + id + "." + ext + '"',
        },
      });
      dir = undefined;
      return response;
    } catch (err: any) {
      const detail = String(err.stderr || err.message || "").replace(
        /\x1b\[[0-9;]*m/g,
        "",
      );
      const {code}=classify(detail);
      console.error(JSON.stringify({event:"processing_failed",site:link.site,code}));
      if(!inspect&&code==="SOURCE_RATE_LIMITED")
        return new Response("Source rate limited. Please wait.",{status:429,headers:{"Retry-After":"60","X-Error-Code":code}});
      if (inspect && link.site === "YouTube" && !req.signal.aborted) {
        const preview = await youtubePreview(link.url);
        const limited = code==="SOURCE_RATE_LIMITED";
        const restricted = /\bbot\b|sign.in|verification|login required/i.test(detail);
        failures["yt-dlp"] = limited ? "RATE_LIMITED" : restricted ? "VERIFICATION"
          : /HTTP Error 403/i.test(detail) ? "FORBIDDEN" : "FAILED";
        return Response.json(
          {
            ...preview,
            listed,
            rows: [],
            failures,
            code,
            diagnostics,
            notice: limited ? "YouTube is rate limiting this server. Try again later."
              : restricted || failures["youtubei.js"] === "LOGIN_REQUIRED"
              ? "YouTube requested verification from this server."
              : "YouTube formats could not be verified. Try another public video.",
          },
          { headers: noStore },
        );
      }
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
          "YouTube did not offer this format. Try 720p or another video.",
        ],
        [
          /certificate|SSL|TLS/i,
          "The hosting server could not verify the media connection.",
        ],
        [
          /PYI-|python|libz|GLIBC|shared object|failed to map/i,
          "The server could not initialize the download runtime.",
        ],
        [
          /does not match any streams|matches no streams|no audio|does not contain any stream/i,
          "No audio track was available.",
        ],
        [
          /unknown encoder|libmp3lame/i,
          "The MP3 encoder is unavailable on this server.",
        ],
        [
          /captcha|challenge|blocked|ip address/i,
          "YouTube restricted this request from the hosting server.",
        ],
        [
          /ffmpeg|postprocess/i,
          mode === "mp3"
            ? "Audio conversion failed on this server."
            : "The server could not merge audio and video.",
        ],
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
        if (pattern.test(detail))
          return new Response(message.replace("YouTube", link.site), {
            status: 422,
          });
      if (err.signal)
        return new Response(
          "Hosting stopped the downloader before it finished.",
          { status: 503 },
        );
      if (
        err.code === "ENOENT" &&
        err.syscall === "stat" &&
        err.path !== join(dir || "", "clip." + ext)
      )
        return new Response("Download tools missing from the server build.", {
          status: 503,
        });
      if (err.code === "EACCES" || err.code === "EPERM")
        return new Response("Server denied execution of the download tools.", {
          status: 503,
        });
      if (
        err.code === "EACCES" ||
        (err.code === "ENOENT" && err.syscall?.startsWith("spawn"))
      )
        return new Response("Download tool unavailable on this server.", {
          status: 503,
        });
      return new Response(
        "Try a public recorded video up to 60 minutes and 128 MiB. The source may restrict access.",
        { status: 422 },
      );
    } finally {
      if (dir)
        await rm(dir, { recursive: true, force: true }).catch(() =>
          console.error("Temporary file cleanup failed"),
        );
    }
  };
  if (inspect) return (link.site === "YouTube" ? inspectOnce : inspectOther)(
    link.url, execute, req.signal, Boolean(remote && !diagnostics),
  );
  if (active || Date.now() < nextStart)
    return new Response("Downloader busy. Try again in a few seconds.", {
      status: 429,
    });
  active = true;
  nextStart = Date.now() + 5000;
  try {
    return await execute();
  } finally {
    // The relay returns before the local temporary-file cleanup runs.
    active = false;
  }
}
