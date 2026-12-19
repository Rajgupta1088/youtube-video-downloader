import { Readable } from "node:stream";
export function setting(name, fallback, max) {
  const n = Number(process.env[name] || fallback);
  if (!Number.isSafeInteger(n) || n < 1 || n > max)
    throw Error("Invalid " + name);
  return n;
}
export const ttl = setting("DOWNLOAD_LINK_TTL_SECONDS", 3600, 86400);
export const maxBytes = setting("MAX_DOWNLOAD_SIZE_MB", 128, 128) * 1048576;
export function rangeOf(header, size) {
  if (header === null) return [0, size - 1];
  const m = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
  return start <= end ? [start, end] : null;
}
const types = {
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};
export async function deliver(req, name, size, inline, open) {
  if (
    !/^[\w-]{1,80}\.[a-z0-9]{2,6}$/.test(name) ||
    !Number.isSafeInteger(size) ||
    size < 1
  )
    return new Response(null, { status: 410 });
  const range = req.headers.get("range");
  const bounds = rangeOf(range, size);
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "Accept-Ranges": "bytes",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
    "Content-Type": types[name.split(".")[1]] || "application/octet-stream",
    "Content-Disposition":
      (inline ? "inline" : "attachment") + '; filename="' + name + '"',
  });
  if (!bounds) {
    headers.set("Content-Range", "bytes */" + size);
    return new Response(null, { status: 416, headers });
  }
  const [start, end] = bounds;
  headers.set("Content-Length", String(end - start + 1));
  if (range !== null)
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  let body = null;
  if (req.method !== "HEAD") {
    const stream = await open(start, end, req.signal);
    stream.on("error", () => {
      if (!req.signal.aborted)
        console.warn(JSON.stringify({ event: "stream_error" }));
    });
    body = Readable.toWeb(stream);
  }
  console.info(
    JSON.stringify({
      event: "delivery",
      inline,
      partial: range !== null,
      method: req.method,
    }),
  );
  return new Response(body, { headers, status: range !== null ? 206 : 200 });
}
const windows = new Map();
export function throttled(req) {
  const key =
    process.env.TRUST_PROXY === "1"
      ? req.headers.get("x-real-ip") || "unknown"
      : "local";
  const now = Date.now();
  if (windows.size >= 4096)
    for (const [k, v] of windows) if (v.until <= now) windows.delete(k);
  let w = windows.get(key);
  if (!w || w.until <= now) {
    if (windows.size >= 4096) return true;
    windows.set(key, (w = { until: now + 60000, count: 0 }));
  }
  return ++w.count > 600;
}
