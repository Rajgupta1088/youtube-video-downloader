import { streamRedirect } from "../../../../lib/node-youtube.mjs";
import {permitted} from "../../../../lib/permission.mjs";

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  if (process.env.RENDER_FREE_MODE === "1" || process.env.PROCESSOR_ONLY === "1") return new Response(null, { status: 404 });
  const { id } = await context.params;
  const quality = new URL(req.url).searchParams.get("quality") ?? "720p";
  if (!/^[\w-]{11}$/.test(id) || !/^(144|240|360|480|720|1080|1440|2160)p?$/.test(quality))
    return new Response("Invalid video ID or quality.", { status: 400 });
  if(!permitted("YouTube",id)||process.env.ALLOW_SOURCE_REDIRECT!=="1")
    return Response.json({code:"SOURCE_UNAUTHORIZED"},{status:403});
  return streamRedirect(id, parseInt(quality, 10), req.signal);
}

export const HEAD = GET;
