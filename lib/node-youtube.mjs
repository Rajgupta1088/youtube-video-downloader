import { createWriteStream } from "node:fs";
import { stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { describeMedia } from "./describe-media.mjs";

const limit = 128 * 1024 * 1024;

async function distube(id, signal) {
  const { Ytdl } = await import("@distube/ytdl-core");
  const yt = new Ytdl();
  const info = await yt.getInfo(id, { signal });
  const v = info.videoDetails;
  return {
    title: v.title, uploader: v.author?.name, duration: Number(v.lengthSeconds),
    is_live: v.isLive || v.isUpcoming || v.isAgeRestricted,
    formats: info.formats.filter(f => !f.isDrm && !f.isLive && !f.isHLS && f.container === "mp4")
      .map(f => ({
        itag: f.itag, height: f.height, bytes: f.contentLength,
        video: f.hasVideo, audio: f.hasAudio,
        open: signal => yt.download(info, { format: f, signal }),
      })),
  };
}

async function youtubejs(id, signal) {
  const { Innertube } = await import("youtubei.js");
  const client = await Innertube.create({
    retrieve_player: true,
    fetch: (url, options) => fetch(url, { ...options, signal }),
  });
  const info = await client.getBasicInfo(id);
  const v = info.basic_info;
  const data = info.streaming_data;
  if (info.playability_status?.status !== "OK" || !data)
    throw Object.assign(Error("Unavailable"), { code: info.playability_status?.status });
  return {
    title: v.title, uploader: v.author, duration: Number(v.duration), is_live: v.is_live,
    formats: [...(data.formats || []), ...(data.adaptive_formats || [])]
      .filter(f => f.url && !f.drm_families?.length && /^(video|audio)\/mp4/.test(f.mime_type))
      .map(f => ({
        itag: f.itag, height: f.height, bytes: f.content_length,
        video: f.has_video, audio: f.has_audio,
        async open(signal) {
          const url = new URL(f.url);
          if (url.protocol !== "https:" || !url.hostname.endsWith(".googlevideo.com") || url.port)
            throw Error("Invalid media host");
          const res = await fetch(url, { signal, redirect: "error" });
          if (!res.ok || !res.body) throw Error("Media unavailable");
          return res.body;
        },
      })),
  };
}

export function nodeFormats(data, merge) {
  if (!(data.duration > 0 && data.duration <= 3600) || data.is_live) return null;
  const formats = data.formats.filter(f => Number.isInteger(f.itag) &&
    (f.video || f.audio) && (merge || (f.video && f.audio))).map(f => ({
      format_id: String(f.itag), height: f.height, filesize: Number(f.bytes),
      url: "available", protocol: "https", ext: f.video ? "mp4" : "m4a",
      vcodec: f.video ? "video" : "none", acodec: f.audio ? "audio" : "none",
    }));
  const result = describeMedia({ ...data, formats }, merge);
  if (!result) return null;
  result.rows = result.rows.filter(row => !row.silent);
  return result.rows.some(row => row.height) ? result : null;
}

async function save(track, file, budget, signal) {
  if (track.bytes > budget) throw Error("Track too large");
  const stream = await track.open(signal);
  let size = 0;
  await pipeline(stream, async function* (input) {
    for await (const chunk of input) {
      size += chunk.length;
      if (size > budget) throw Error("File too large");
      yield chunk;
    }
  }, createWriteStream(file, { flags: "wx" }), { signal });
  if (!size || (track.bytes && Number(track.bytes) !== size)) throw Error("Incomplete track");
  return size;
}

export function providerFailure(error) {
  const allowed = ["BOT_CHECK", "RATE_LIMITED", "LOGIN_REQUIRED", "PRIVATE",
    "AGE_RESTRICTED", "MEMBERS_ONLY", "PREMIUM_ONLY", "REGION_BLOCKED",
    "NOT_FOUND", "NO_FORMAT", "UNPLAYABLE", "ERR_MODULE_NOT_FOUND", "EACCES"];
  if (allowed.includes(error?.code)) return error.code;
  return error?.name === "TimeoutError" ? "TIMEOUT" : "FAILED";
}

export async function nodeYoutube({ id, mode, inspect, merge, dir, signal, mux, failures }) {
  for (const [engine, load] of Object.entries({ distube, "youtubei.js": youtubejs })) {
    signal.throwIfAborted();
    const files = ["video.mp4", "audio.m4a", "clip.mp4"].map(name => join(dir, name));
    try {
      const data = await load(id, AbortSignal.any([signal, AbortSignal.timeout(10000)]));
      const info = nodeFormats(data, merge);
      if (!info) {
        failures[engine] = "NO_FORMAT";
        continue;
      }
      if (inspect) return { engine, info };
      const row = info.rows.find(r => r.mode === mode ||
        (r.height && (mode === "720" ? r.height <= 720 : String(r.height) === mode)));
      if (!row || (row.bytes && row.bytes > limit)) continue;
      const [video, audio] = row.mode.slice(2).split("+").map(
        tag => data.formats.find(f => String(f.itag) === tag));
      if (!video || (!video.audio && !audio)) continue;
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
      const size = await save(video, audio ? files[0] : files[2], limit, timeout);
      if (audio) {
        await save(audio, files[1], limit - size, timeout);
        await mux();
      }
      const output = await stat(files[2]);
      if (!output.size || output.size > limit) throw Error("Invalid output");
      return { engine, info };
    } catch (error) {
      failures[engine] = providerFailure(error);
      console.warn("YouTube provider failed", engine, failures[engine]);
      await Promise.all(files.map(file => rm(file, { force: true })));
    }
  }
  signal.throwIfAborted();
  return null;
}
