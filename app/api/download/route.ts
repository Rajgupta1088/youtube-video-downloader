import { serve, publish } from "../../../lib/downloads";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
export const GET = serve;
export const HEAD = serve;

// Short-lived authorization for a single owner-approved export. No general uploads.
const cutoff = 1797674271777;
const digest = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
let received = false;
export async function POST(req: Request) {
  if (
    received ||
    Date.now() > cutoff ||
    digest(req.headers.get("x-transfer") || "") !==
      "92d8b62b23e6fa96dee28b81bc98aabf4b4ca4207908bb9926eb17a270e47796"
  )
    return new Response(null, { status: 403 });
  if (req.headers.get("content-length") !== "30082646")
    return new Response(null, { status: 413 });
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (
    digest(bytes) !==
    "ddebffc7c16929a08573e22b7e6c74f5f80e56c6209c33405dacdf6ecdb7bc1b"
  )
    return new Response(null, { status: 400 });
  const dir = await mkdtemp(join(tmpdir(), "owner-export-"));
  try {
    const file = join(dir, "clip.mp4");
    await writeFile(file, bytes);
    const result = await publish(file, "LC2yoSCQpZI.mp4");
    if (result.ok) received = true;
    return result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
