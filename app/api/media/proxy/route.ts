import { NextRequest } from "next/server";
import { services, hash } from "../../../../lib/system.mjs";
import { sourceFor } from "../../../../lib/sources";
import { deliver, throttled } from "../../../../lib/delivery.mjs";
export async function GET(req: NextRequest) {
  if (process.env.RENDER_FREE_MODE === "1") return Response.json({error:"Studio disabled"}, {status:503});
  const session = req.cookies.get("clip")?.value;
  const token = req.nextUrl.searchParams.get("id") || "";
  if (!session || !/^[a-f0-9]{48}$/.test(token))
    return new Response(null, { status: 403 });
  if (throttled(req)) return new Response(null, { status: 429 });
  try {
    const { redis, db } = services();
    const entry = await redis.get("proxy:" + hash(session) + ":" + hash(token));
    if (!entry) return new Response(null, { status: 410 });
    if (
      await db.platform.findFirst({ where: { name: "Direct", enabled: false } })
    )
      return new Response(null, { status: 403 });
    const { url, size } = JSON.parse(entry);
    const src = sourceFor(url, true);
    const file = "clipnest." + src.getMetadata().extension;
    return await deliver(
      req,
      file,
      size,
      true,
      (start: number, end: number, signal: AbortSignal) =>
        src.getMediaStream({ method: "GET", start, end, signal }),
    );
  } catch {
    return new Response(null, { status: 502 });
  }
}
export const HEAD = GET;
