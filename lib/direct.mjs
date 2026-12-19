import https from "node:https";
import { lookup } from "node:dns/promises";
import { Transform, pipeline } from "node:stream";
import { allowed, parse, publicAddress } from "./providers.mjs";
import { limit } from "./catalog.mjs";
/** @param {string} raw @param {{method?:string,start?:number,end?:number,signal?:AbortSignal}} options */
export async function remoteMedia(
  raw,
  { method = "HEAD", start, end, signal } = {},
) {
  const u = parse(raw);
  if (!allowed(u)) throw Error("Unsupported source");
  const addresses = await lookup(u.hostname, { family: 4, all: true });
  if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
    throw Error("Invalid URL");
  const range = start !== undefined;
  const res = await new Promise((resolve, reject) => {
    https
      .request(
        u,
        {
          method,
          agent: false,
          family: 4,
          autoSelectFamily: false,
          lookup: (_host, _options, done) =>
            done(null, addresses[0].address, 4),
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
            : AbortSignal.timeout(10000),
          headers: range ? { Range: "bytes=" + start + "-" + end } : {},
        },
        resolve,
      )
      .on("error", reject)
      .end();
  });
  const size = Number(res.headers["content-length"]);
  if (
    res.statusCode !== (range ? 206 : 200) ||
    !/^video\/(mp4|webm|quicktime)\b/i.test(
      res.headers["content-type"] || "",
    ) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > limit ||
    res.headers["content-encoding"] ||
    (range &&
      (size !== end - start + 1 ||
        !res.headers["content-range"]?.startsWith(
          "bytes " + start + "-" + end + "/",
        )))
  ) {
    res.destroy();
    throw Error(
      size > limit
        ? "File too large"
        : "HTTP Error " + res.statusCode + " source unavailable",
    );
  }
  if (method === "HEAD") {
    res.resume();
    return { size, ranges: res.headers["accept-ranges"] === "bytes" };
  }
  let bytes = 0;
  const bounded = new Transform({
    transform(chunk, enc, cb) {
      bytes += chunk.length;
      if (bytes > size) cb(Error("File too large"));
      else cb(null, chunk);
    },
  });
  pipeline(res, bounded, (err) => {
    if (err && !signal?.aborted)
      console.warn(JSON.stringify({ event: "source_stream_error" }));
  });
  return bounded;
}
