import { lookup } from "node:dns/promises";
import https from "node:https";
import ip from "ipaddr.js";
import { sites, detect, limit } from "./catalog.mjs";
export function parse(raw) {
  if (
    typeof raw !== "string" ||
    raw.length > 2048 ||
    !/^https:\/\/[^/\\@?#]+\/\S+$/i.test(raw)
  )
    throw Error("Use a full HTTPS link to a file.");
  const u = new URL(raw);
  if (
    u.port ||
    u.username ||
    u.password ||
    !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)
  )
    throw Error("Invalid media host.");
  u.hash = "";
  return u;
}
export function publicAddress(s) {
  return ip.parse(s).range() === "unicast";
}
export function allowed(u) {
  return (
    detect(u) === "Direct" &&
    (process.env.MEDIA_HOSTS || "").split(",").includes(u.hostname) &&
    /\.(mp4|mov|webm)$/i.test(u.pathname)
  );
}
async function retrieve(u) {
  if (!allowed(u)) throw Error("Use an approved media host or upload a file.");
  const answers = await lookup(u.hostname, { all: true, family: 4 });
  if (!answers.length || answers.some((a) => !publicAddress(a.address)))
    throw Error("Invalid source address.");
  return new Promise((resolve, reject) => {
    const req = https.get(
      u,
      {
        agent: false,
        family: 4,
        autoSelectFamily: false,
        lookup: (_, opts, cb) => cb(null, answers[0].address, 4),
        signal: AbortSignal.timeout(20000),
      },
      (res) => {
        if (
          res.statusCode !== 200 ||
          Number(res.headers["content-length"]) > limit ||
          !/^video\/(mp4|webm|quicktime)\b/i.test(
            res.headers["content-type"] || "",
          )
        ) {
          res.destroy();
          reject(Error("Expected a video under 32 MiB without redirects."));
          return;
        }
        const parts = [];
        let size = 0;
        res.on("data", (p) => {
          size += p.length;
          if (size > limit) res.destroy(Error("Too large"));
          else parts.push(p);
        });
        res.on("error", reject);
        res.on("end", () => resolve(Buffer.concat(parts)));
      },
    );
    req.on("error", reject);
  });
}
export function provider(name) {
  const direct = name === "Direct";
  return {
    name,
    canHandle: (u) => detect(u) === name,
    validateUrl: (raw) => {
      const u = parse(raw);
      if (detect(u) !== name) throw Error("Incorrect source");
      return u;
    },
    checkAvailability: (u, on) => direct && on && allowed(u),
    getMetadata: async (u, on, inspect) => {
      if (!direct || !on) throw Error("Unavailable");
      return inspect(await retrieve(u));
    },
    getAvailableFormats: (meta) => (direct && meta?.video ? [meta.ext] : []),
    processDownload: async (meta, read) => {
      if (!direct || !meta?.video) throw Error("Unavailable");
      return read();
    },
    getHealthStatus: (on) =>
      direct && on && process.env.MEDIA_HOSTS ? "Configured" : "Unavailable",
  };
}
export const providers = [...Object.keys(sites), "Direct"].map(provider);
