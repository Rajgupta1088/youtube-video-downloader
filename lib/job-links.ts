import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import { hash, services } from "./system.mjs";
import { available, serveObject } from "./objects.mjs";
import { ttl } from "./delivery.mjs";

function signature(value: string) {
  const secret = process.env.HMAC_SECRET || process.env.MEDIA_SECRET;
  if (!secret || secret.length < 32) throw Error("Configure HMAC_SECRET");
  return createHmac("sha256", secret)
    .update("clipnest:job:v1:" + value)
    .digest("hex");
}
function ticket(id: string, token: string, expires: number, name: string) {
  const base =
    "/api/download?job=" +
    id +
    "&request=" +
    token +
    "&expire_ts=" +
    Math.floor(expires / 1000) +
    "&title=" +
    name;
  return base + "&sign=" + signature(base);
}
export async function issue(job: {
  id: string;
  expires: Date;
  formats: { ext: string };
  bytes: number;
  status: string;
}) {
  if (!(await available(job))) return null;
  const expires = Math.min(Date.now() + ttl * 1000, +job.expires);
  const name = "clipnest." + job.formats.ext;
  if (!/^clipnest\.[a-z0-9]{2,6}$/.test(name) || expires <= Date.now())
    return null;
  const token = randomBytes(24).toString("hex");
  const path = ticket(job.id, token, expires, name);
  await services().redis.set(
    "link:" + job.id,
    JSON.stringify({ digest: hash(token), expires, name }),
    "PXAT",
    expires,
  );
  return { path, expires, name, size: job.bytes };
}
export async function jobFile(req: Request) {
  const url = new URL(req.url),
    id = url.searchParams.get("job") || "",
    token = url.searchParams.get("request") || "";
  const gone = () =>
    new Response(null, {
      status: 410,
      headers: { "Cache-Control": "no-store" },
    });
  if (
    !/^[a-f0-9-]{36}$/.test(id) ||
    !/^[a-f0-9]{48}$/.test(token) ||
    url.search.length > 300
  )
    return gone();
  try {
    const { db, redis } = services();
    const entry = await redis.get("link:" + id);
    if (!entry) return gone();
    const { digest, expires, name } = JSON.parse(entry);
    const wanted = Buffer.from(ticket(id, token, expires, name)),
      actual = Buffer.from("/api/download" + url.search);
    if (
      actual.length !== wanted.length ||
      !timingSafeEqual(actual, wanted) ||
      Date.now() >= expires ||
      digest !== hash(token)
    )
      return gone();
    const job = await db.downloadJob.findFirst({
      where: { id, status: "ready", expires: { gt: new Date() } },
    });
    if (!job || "clipnest." + job.formats.ext !== name) return gone();
    return await serveObject(req, job, name, url.pathname === "/api/play");
  } catch {
    return new Response(null, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
