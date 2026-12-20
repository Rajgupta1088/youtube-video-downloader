import { validDownloadPath } from "./download-path.mjs";
import { timingSafeEqual } from "node:crypto";

export function workerAuthorized(req, secret) {
  if (!secret || secret.length < 32) return false;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(req.headers.get("authorization") || "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function renderOrigin(url) {
  return /^https:\/\/[a-z0-9][a-z0-9-]*\.onrender\.com\/$/.test(url.href);
}

export function validProcessorBase(base) {
  if (base.username || base.password) return false;
  return (
    base.protocol === "https:" ||
    (base.protocol === "http:" &&
      base.hostname === "127.0.0.1" &&
      base.port !== "" &&
      base.pathname === "/" &&
      !base.search &&
      !base.hash)
  );
}

export async function relay(req, body, env = process.env, send = fetch) {
  return (
    (await forward(req, body, env, send, false)) ??
    new Response(null, { status: 503 })
  );
}

export async function relayMedia(req, body, env = process.env, send = fetch) {
  return forward(req, body, env, send, true);
}

async function forward(req, body, env, send, allowLocal) {
  const free = env.RENDER_FREE_MODE === "1";
  const unavailable = () =>
    new Response(
      free
        ? "Processor sleeping or unavailable. Please retry in a minute."
        : "Media processor unavailable. Try again later.",
      {
        status: 503,
        headers: { "Cache-Control": "no-store", "Retry-After": "15" },
      },
    );
  try {
    const base = new URL(env.PROCESSOR_URL);
    const key = env.PROCESSOR_SECRET;
    if (
      (free && !renderOrigin(base)) ||
      !validProcessorBase(base) ||
      !key ||
      key.length < 32 ||
      env.PROCESSOR_ONLY === "1"
    )
      return unavailable();
    const headers = new Headers({ Authorization: "Bearer " + key });
    if (free) headers.set("Accept-Encoding", "identity");
    let path = "/api/youtube-mp4";
    if (req.method === "POST") {
      headers.set("Content-Type", "application/json");
    } else {
      path = "/api/download" + new URL(req.url).search;
      if (
        !["GET", "HEAD", "DELETE"].includes(req.method) ||
        !validDownloadPath(path)
      )
        return new Response(null, { status: 410 });
      if (req.method === "DELETE") {
        const proof = req.headers.get("x-revoke") || "";
        if (!/^[a-f0-9]{64}$/.test(proof))
          return new Response(null, { status: 403 });
        headers.set("X-Revoke", proof);
      }
      const range = req.headers.get("range");
      if (
        free &&
        range &&
        !/^bytes=(?:\d{1,10}-\d{0,10}|-\d{1,10})$/.test(range)
      )
        return new Response(null, { status: 416 });
      if (range) headers.set("Range", range);
    }
    if (free) {
      const signal = AbortSignal.any([
        req.signal,
        AbortSignal.timeout(req.method === "POST" ? 90000 : 45000),
      ]);
      const call = () =>
        send(new URL(path, base), {
          method: req.method,
          headers,
          body,
          redirect: "error",
          cache: "no-store",
          signal,
        });
      let result = await call();
      if (
        ["GET", "HEAD"].includes(req.method) &&
        [502, 503, 504].includes(result.status) &&
        !result.headers.has("retry-after")
      ) {
        await result.body?.cancel();
        await new Promise((resolve) => setTimeout(resolve, 300));
        signal.throwIfAborted();
        result = await call();
      }
      return await checked(result, req.method, body);
    }
    const result = await send(new URL(path, base), {
      method: req.method,
      headers,
      body,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(180000)]),
    }).catch((error) => {
      // Only a refused loopback connection guarantees no job was accepted.
      if (
        allowLocal &&
        req.method === "POST" &&
        base.protocol === "http:" &&
        !req.signal.aborted &&
        error?.cause?.code === "ECONNREFUSED"
      )
        return null;
      throw error;
    });
    if (result === null) return null;
    if ([401, 403].includes(result.status) || result.status >= 500) {
      await result.body?.cancel();
      return unavailable();
    }
    const safe = new Headers({ "Cache-Control": "private, no-store" });
    safe.set(
      "X-Media-Processor",
      base.hostname.endsWith(".onrender.com") ? "render" : "remote",
    );
    for (const name of [
      "Content-Type",
      "Content-Disposition",
      "Content-Range",
      "Accept-Ranges",
      "Retry-After",
      "X-Download-Engine",
      "X-Format-Reused",
      "X-Robots-Tag",
    ]) {
      const value = result.headers.get(name);
      if (value) safe.set(name, value);
    }
    if (
      !result.headers.has("content-encoding") &&
      result.headers.has("content-length")
    )
      safe.set("Content-Length", result.headers.get("content-length"));
    return new Response(result.body, { status: result.status, headers: safe });
  } catch (err) {
    if (free && err?.name === "TimeoutError") return timeout();
    return unavailable();
  }
}

const limit = 32 * 1024 * 1024;
const timeout = () =>
  new Response("Processor timed out. Try a shorter clip.", { status: 504 });
async function checked(res, method, body) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Media-Processor": "render",
    "X-Content-Type-Options": "nosniff",
  });
  const fail = async () => {
    await res.body?.cancel();
    return new Response("Invalid processor response.", {
      status: 502,
      headers,
    });
  };
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 504) return timeout();
    const messages = {
      400: "Invalid media request.",
      403: "Media not authorized.",
      410: "Download expired. Prepare it again.",
      413: "File exceeds 32 MiB.",
      416: "Invalid range.",
      422: "Choose an available recorded video up to five minutes.",
      429: "Processor busy or rate limited. Please wait.",
    };
    const retry = res.headers.get("retry-after");
    if (retry && /^\d{1,4}$/.test(retry)) headers.set("Retry-After", retry);
    return new Response(
      messages[res.status] ||
        "Processor sleeping or unavailable. Retry in a minute.",
      { status: messages[res.status] ? res.status : 503, headers },
    );
  }
  if (method === "DELETE")
    return res.status === 204
      ? new Response(null, { status: 204, headers })
      : fail();
  const job = method === "POST" ? JSON.parse(body) : {};
  const type = res.headers.get("content-type");
  const size = Number(res.headers.get("content-length"));
  if (
    res.headers.has("content-encoding") ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > limit
  )
    return fail();
  if (job.action === "inspect" || job.delivery === "link") {
    if (res.status !== 200 || type !== "application/json" || size > 65536)
      return fail();
    let data;
    try {
      data = await res.json();
    } catch (e) {
      if (e.name === "TimeoutError") throw e;
      return new Response("Invalid processor JSON.", { status: 502, headers });
    }
    const invalid = () =>
      new Response("Invalid processor data.", { status: 502, headers });
    if (job.action === "inspect") {
      const { title, author, duration, rows } = data ?? {};
      if (
        typeof title !== "string" ||
        typeof author !== "string" ||
        (!(duration === null && /^https:\/\/www\.(instagram|facebook)\.com\//.test(job.url)) &&
          (!Number.isFinite(duration) || duration <= 0 || duration > 300)) ||
        !Array.isArray(rows) ||
        !rows.length ||
        rows.length > 19
      )
        return invalid();
      const clean = [];
      for (const row of rows) {
        const { mode, height, bytes, exact } = row ?? {};
        if (
          typeof mode !== "string" ||
          (mode !== "mp3" &&
            (!/^v:[\w-]{1,60}(?:\+[\w-]{1,60})?$/.test(mode) ||
              !Number.isSafeInteger(height) ||
              height <= 0)) ||
          (bytes !== null && (!Number.isSafeInteger(bytes) || bytes < 0))
        )
          return invalid();
        clean.push({
          mode,
          height: mode === "mp3" ? null : height,
          bytes,
          exact: exact === true,
          silent: row.silent === true,
          label: mode === "mp3" ? "192 kbps" : height + "p",
        });
      }
      return Response.json(
        {
          title: title.slice(0, 200),
          author: author.slice(0, 200),
          duration,
          rows: clean,
          listed: [],
          engine: "yt-dlp",
        },
        { headers },
      );
    }
    const { path, name, size: bytes, expires, revoke } = data ?? {};
    if (
      !validDownloadPath(path) ||
      path.includes("&") ||
      name !== (job.mode === "mp3" ? "clip.mp3" : "clip.mp4") ||
      !Number.isSafeInteger(bytes) ||
      bytes <= 0 ||
      bytes > limit ||
      !Number.isSafeInteger(expires) ||
      expires <= Date.now() ||
      expires > Date.now() + 330000 ||
      typeof revoke !== "string" ||
      !/^[a-f0-9]{64}$/.test(revoke)
    )
      return invalid();
    return Response.json(
      { path, name, size: bytes, expires, revoke },
      { headers },
    );
  }
  if (
    !["audio/mpeg", "video/mp4"].includes(type) ||
    ![200, 206].includes(res.status)
  )
    return fail();
  if (res.status === 206) {
    const range = res.headers.get("content-range");
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    if (
      !match ||
      Number(match[2]) - Number(match[1]) + 1 !== size ||
      Number(match[3]) > limit ||
      Number(match[2]) >= Number(match[3])
    )
      return fail();
    headers.set("Content-Range", range);
  }
  headers.set("Content-Type", type);
  headers.set("Content-Length", String(size));
  headers.set(
    "Content-Disposition",
    'attachment; filename="clip.' +
      (type === "audio/mpeg" ? "mp3" : "mp4") +
      '"',
  );
  headers.set("Accept-Ranges", "bytes");
  return new Response(res.body, { status: res.status, headers });
}
