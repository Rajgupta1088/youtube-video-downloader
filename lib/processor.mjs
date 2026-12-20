import { validDownloadPath } from "./download-path.mjs";
import { timingSafeEqual } from "node:crypto";

export function workerAuthorized(req, secret) {
  if (!secret || secret.length < 32) return false;
  const expected = Buffer.from("Bearer " + secret);
  const actual = Buffer.from(req.headers.get("authorization") || "");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function validProcessorBase(base) {
  if (base.username || base.password) return false;
  return base.protocol === "https:" ||
    (base.protocol === "http:" && base.hostname === "127.0.0.1" &&
      base.port !== "" && base.pathname === "/" && !base.search && !base.hash);
}

export async function relay(req, body, env = process.env, send = fetch) {
  return (await forward(req, body, env, send, false)) ?? new Response(null, { status: 503 });
}

export async function relayMedia(req, body, env = process.env, send = fetch) {
  return forward(req, body, env, send, true);
}

async function forward(req, body, env, send, allowLocal) {
  const unavailable = () => new Response("Media processor unavailable. Try again later.", {
    status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "15" },
  });
  try {
    const base = new URL(env.PROCESSOR_URL);
    const key = env.PROCESSOR_SECRET;
    if (!validProcessorBase(base) ||
        !key || key.length < 32 || env.PROCESSOR_ONLY === "1") return unavailable();
    const headers = new Headers({ Authorization: "Bearer " + key });
    let path = "/api/youtube-mp4";
    if (req.method === "POST") {
      headers.set("Content-Type", "application/json");
    } else {
      path = "/api/download" + new URL(req.url).search;
      if (!["GET", "HEAD","DELETE"].includes(req.method) || !validDownloadPath(path))
        return new Response(null, { status: 410 });
      if(req.method==="DELETE"){
        const proof=req.headers.get("x-revoke")||"";
        if(!/^[a-f0-9]{64}$/.test(proof))return new Response(null,{status:403});
        headers.set("X-Revoke",proof);
      }
      const range = req.headers.get("range");
      if (range) headers.set("Range", range);
    }
    const result = await send(new URL(path, base), {
      method: req.method, headers, body, redirect: "error", cache: "no-store",
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(180000)]),
    }).catch(error => {
      // Only a refused loopback connection guarantees no job was accepted.
      if (allowLocal && req.method === "POST" && base.protocol === "http:" &&
          !req.signal.aborted && error?.cause?.code === "ECONNREFUSED") return null;
      throw error;
    });
    if (result === null) return null;
    if ([401, 403].includes(result.status) || result.status >= 500) {
      await result.body?.cancel();
      return unavailable();
    }
    const safe = new Headers({ "Cache-Control": "private, no-store" });
    safe.set("X-Media-Processor", base.hostname.endsWith(".onrender.com") ? "render" : "remote");
    for (const name of ["Content-Type", "Content-Disposition", "Content-Range",
      "Accept-Ranges", "Retry-After", "X-Download-Engine", "X-Format-Reused", "X-Robots-Tag"]) {
      const value = result.headers.get(name);
      if (value) safe.set(name, value);
    }
    if (!result.headers.has("content-encoding") && result.headers.has("content-length"))
      safe.set("Content-Length", result.headers.get("content-length"));
    return new Response(result.body, { status: result.status, headers: safe });
  } catch {
    return unavailable();
  }
}
