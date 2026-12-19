import { createWriteStream } from "node:fs";
import { stat, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { describeMedia } from "./describe-media.mjs";

import {maxBytes as limit,setting} from "./delivery.mjs";
const durationLimit=setting("MAX_VIDEO_DURATION_SECONDS",3600,3600);

export function playerSummary(raw) {
  const status = raw?.playabilityStatus?.status;
  const data = raw?.streamingData;
  return {
    playabilityStatus: ["OK", "ERROR", "LOGIN_REQUIRED", "UNPLAYABLE",
      "AGE_CHECK_REQUIRED", "AGE_VERIFICATION_REQUIRED", "LIVE_STREAM_OFFLINE",
      "CONTENT_CHECK_REQUIRED"].includes(status) ? status : "UNKNOWN",
    streamingData: !!data,
    formats: Array.isArray(data?.formats) ? data.formats.length : 0,
    adaptiveFormats: Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats.length : 0,
  };
}

// Inspect a copy before the provider parses or filters the player response.
function observePlayer(engine, diagnostics) {
  if (!diagnostics) return fetch;
  return async (input, init) => {
    const res = await fetch(input, init);
    if (res.url && /\/youtubei\/v1\/player\/?$/.test(new URL(res.url).pathname)
        && diagnostics.length < 24) {
      const entry = { engine, httpStatus: res.status };
      try {
        Object.assign(entry, playerSummary(await res.clone().json()));
      } catch {
        Object.assign(entry, { parseError: true });
      }
      diagnostics.push(entry);
    }
    return res;
  };
}

async function youtubejs(id, signal, request) {
  const { Innertube } = await import("youtubei.js");
  const client = await Innertube.create({
    retrieve_player: true,
    fetch: (url, options) => request(url, { ...options, signal }),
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
        mediaUrl() {
          const url = new URL(f.url);
          if (url.protocol !== "https:" || !url.hostname.endsWith(".googlevideo.com") || url.port || url.username || url.password)
            throw Error("Invalid media host");
          return url.href;
        },
        async open(signal) {
          const res = await fetch(this.mediaUrl(), { signal, redirect: "error" });
          if (!res.ok || !res.body) throw Error("Media unavailable");
          return res.body;
        },
      })),
  };
}

export function progressiveUrl(data, ceiling) {
  if (data.is_live || !(data.duration > 0 && data.duration <= durationLimit)) return null;
  const track = data.formats
    .filter(f => f.audio && f.video && f.height > 0 && f.height <= ceiling)
    .sort((a, b) => b.height - a.height)[0];
  return track?.mediaUrl() ?? null;
}

let nextLookup = 0;
export async function streamRedirect(id, ceiling, signal) {
  const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
  try {
    const cached = lookups.get(id);
    let data = cached?.until > Date.now() ? cached.data : null;
    if (!data) {
      if (nextLookup > Date.now())
        return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "5" } });
      nextLookup = Date.now() + 5000;
      data = await youtubejs(id, AbortSignal.any([signal, AbortSignal.timeout(10000)]), fetch);
      remember(id, "youtubei.js", data);
    }
    const location = progressiveUrl(data, ceiling);
    if (!location) return new Response("No compatible MP4 with audio.", { status: 404, headers });
    return new Response(null, { status: 307, headers: { ...headers, Location: location } });
  } catch (error) {
    return new Response("Stream unavailable.", {
      status: error?.name === "TimeoutError" ? 504 : 502, headers,
    });
  }
}

export function nodeFormats(data, merge) {
  if (!(data.duration > 0 && data.duration <= durationLimit) || data.is_live) return null;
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

// Keep track handles server-side only, for the same lifetime as the format list.
const lookups = new Map();
function remember(id, engine, data) {
  lookups.delete(id);
  if (lookups.size >= 6) lookups.delete(lookups.keys().next().value);
  const entry = { engine, data, until: Date.now() + 120000 };
  lookups.set(id, entry);
  setTimeout(() => {
    if (lookups.get(id) === entry) lookups.delete(id);
  }, 120000).unref();
}

export async function nodeYoutube({ id, mode, inspect, merge, dir, signal, mux, failures, diagnostics }) {
  const cached = !inspect && lookups.get(id);
  const providers = Object.entries({ "youtubei.js": youtubejs });
  const reuse = cached && cached.until > Date.now();
  if (reuse) providers.unshift([cached.engine, async () => cached.data]);
  for (const [index, [engine, load]] of providers.entries()) {
    signal.throwIfAborted();
    const files = ["video.mp4", "audio.m4a", "clip.mp4"].map(name => join(dir, name));
    try {
      const data = await load(id, AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        observePlayer(engine, diagnostics));
      const info = nodeFormats(data, merge);
      if (!info) {
        failures[engine] = "NO_FORMAT";
        continue;
      }
      if (inspect) {
        remember(id, engine, data);
        return { engine, info, reused: false };
      }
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
      return { engine, info, reused: Boolean(reuse && index === 0) };
    } catch (error) {
      if (reuse && index === 0 && lookups.get(id) === cached) lookups.delete(id);
      failures[engine] = providerFailure(error);
      console.warn("YouTube provider failed", engine, failures[engine]);
      await Promise.all(files.map(file => rm(file, { force: true })));
    }
  }
  signal.throwIfAborted();
  return null;
}
