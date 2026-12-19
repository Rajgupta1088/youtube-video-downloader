import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { UnrecoverableError } from "bullmq";
import probe from "@ffprobe-installer/ffprobe";
import { relay } from "./processor.mjs";
import { maxBytes, setting } from "./delivery.mjs";
import { retrySeconds } from "./failures.mjs";
import { mediaLink, choices } from "./media-link.mjs";
import { isVariant } from "./describe-media.mjs";
import { downloadAllowed } from "./permission.mjs";
import { upload } from "./objects.mjs";

export function approvedSource(url, mode) {
  const link = mediaLink(url);
  return link?.site === "YouTube" &&
    downloadAllowed(link.site, link.id) &&
    (choices.includes(mode) || isVariant(mode))
    ? link
    : null;
}
export async function verifyFile(file, ext, signal) {
  const { stdout } = await promisify(execFile)(
    probe.path,
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      "mov,mp3",
      "-show_entries",
      "stream=codec_type,width,height:format=duration,format_name",
      "-of",
      "json",
      file,
    ],
    { timeout: 12000, signal, windowsHide: true, maxBuffer: 65536 },
  );
  const { streams, format } = JSON.parse(stdout);
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.some((s) => s.codec_type === "audio");
  const duration = Number(format.duration);
  if (
    !(
      duration > 0 &&
      duration <= setting("MAX_VIDEO_DURATION_SECONDS", 3600, 3600)
    ) ||
    (ext === "mp4"
      ? !video || !format.format_name.split(",").includes("mp4")
      : !audio || format.format_name !== "mp3")
  )
    throw new UnrecoverableError("UNSUPPORTED_FORMAT");
  return {
    ext,
    duration,
    width: video?.width,
    height: video?.height,
    video: !!video,
    audio,
  };
}
export async function sourceJob(job, { redis, db }, signal, send = relay) {
  const {
    id,
    data: { url, mode },
  } = job;
  const link = approvedSource(url, mode);
  if (!link || process.env.QUEUE_SOURCE_JOBS !== "1")
    throw new UnrecoverableError("SOURCE_UNAUTHORIZED");
  const cooldown = "source:YouTube:cooldown";
  const lock = "source:YouTube:active";
  if (await redis.exists(cooldown))
    throw new UnrecoverableError("SOURCE_RATE_LIMITED");
  if (!(await redis.set(lock, id, "NX", "EX", 620)))
    throw Error("Processor busy");
  let dir;
  try {
    dir = await mkdtemp(join(tmpdir(), "clip-source-"));
    const file = join(dir, "output");
    const req = new Request("https://processor.invalid/api/youtube-mp4", {
      method: "POST",
      signal,
    });
    const res = await send(req, JSON.stringify({ url: link.url, mode }));
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429) {
        await redis.set(
          cooldown,
          "1",
          "EX",
          Math.max(60, retrySeconds(res.headers.get("retry-after"))),
        );
        throw new UnrecoverableError("SOURCE_RATE_LIMITED");
      }
      if (res.status < 500)
        throw new UnrecoverableError(
          res.status === 413 ? "FILE_TOO_LARGE" : "SOURCE_UNAVAILABLE",
        );
      throw Error("Processor unavailable");
    }
    const bytes = Number(res.headers.get("content-length"));
    if (
      !res.body ||
      !Number.isSafeInteger(bytes) ||
      bytes < 1 ||
      bytes > maxBytes
    ) {
      await res.body?.cancel();
      throw new UnrecoverableError("FILE_TOO_LARGE");
    }
    let total = 0;
    await pipeline(
      res.body,
      async function* (stream) {
        for await (const chunk of stream) {
          total += chunk.length;
          if (total > bytes) throw new UnrecoverableError("FILE_TOO_LARGE");
          yield chunk;
        }
      },
      createWriteStream(file, { flags: "wx", mode: 0o600 }),
      { signal },
    );
    if ((await stat(file)).size !== bytes) throw Error("Incomplete file");
    const meta = await verifyFile(file, mode === "mp3" ? "mp3" : "mp4", signal);
    const sending = await db.downloadJob.updateMany({
      where: { id, status: "processing", expires: { gt: new Date() } },
      data: { status: "uploading" },
    });
    if (!sending.count) return null;
    await upload(id, "out", createReadStream(file, { signal }), bytes);
    return { meta, bytes };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
    await redis.eval(
      "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",
      1,
      lock,
      id,
    );
  }
}
