import { NextRequest } from "next/server";
import { validOrigin } from "../../../../lib/origin";
import { services, hash } from "../../../../lib/system.mjs";
import { sourceFor } from "../../../../lib/sources";
import { classify } from "../../../../lib/failures.mjs";
import { randomBytes } from "node:crypto";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private,no-store" },
  });
export async function POST(req: NextRequest) {
  if (process.env.RENDER_FREE_MODE === "1") return Response.json({error:"Studio disabled"}, {status:503});
  const session = req.cookies.get("clip")?.value;
  if (!session || !validOrigin(req) || req.headers.get("x-clip") !== "1")
    return json({ code: "SOURCE_UNAUTHORIZED" }, 403);
  const n = Number(req.headers.get("content-length"));
  if (!n || n > 4096) return json({ code: "INVALID_URL" }, 413);
  const body = await req.json().catch(() => null);
  if (!body?.rights || body.rights !== true)
    return json({ code: "SOURCE_UNAUTHORIZED" }, 403);
  let source;
  try {
    source = sourceFor(body.url, true);
  } catch {
    return json({ code: "INVALID_URL" }, 400);
  }
  const meta = source.getMetadata(),
    caps = source.getCapabilities();
  if (source.validateUrl().search) return json({ code: "INVALID_URL" }, 400);
  if (!caps.inspect)
    return json(
      {
        metadata: meta,
        capabilities: caps,
        formats: [],
        code: "SOURCE_UNAUTHORIZED",
      },
      403,
    );
  try {
    const { db, redis } = services();
    if (
      await db.platform.findFirst({ where: { name: "Direct", enabled: false } })
    )
      return json({ code: "SOURCE_UNAUTHORIZED" }, 403);
    const owner = hash(session);
    const bucket = "inspect:" + owner + ":" + Math.floor(Date.now() / 60000);
    const count = await redis.incr(bucket);
    if (count === 1) await redis.expire(bucket, 65);
    if (count > 15) return json({ code: "REQUEST_LIMITED" }, 429);
    const key = "meta:" + owner + ":" + hash(body.url);
    const cached = await redis.get(key);
    const info = cached
      ? JSON.parse(cached)
      : await source.getMediaStream({ method: "HEAD" });
    if (!cached) await redis.set(key, JSON.stringify(info), "EX", 30);
    const direct =
      caps.direct &&
      (process.env.DIRECT_DELIVERY_HOSTS || "").split(",").includes(meta.host);
    const token = randomBytes(24).toString("hex");
    if (info.ranges)
      await redis.set(
        "proxy:" + owner + ":" + hash(token),
        JSON.stringify({ url: body.url, size: info.size }),
        "EX",
        120,
      );
    return json({
      metadata: { ...meta, ...info },
      formats: source.getAvailableFormats(),
      capabilities: { ...caps, direct, proxy: info.ranges },
      direct: direct ? source.validateUrl().href : undefined,
      proxy: info.ranges ? "/api/media/proxy?id=" + token : undefined,
    });
  } catch (e) {
    const { code, status } = classify(e instanceof Error ? e.message : "");
    return json({ code }, status);
  }
}
