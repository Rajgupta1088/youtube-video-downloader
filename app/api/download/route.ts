import { validOrigin } from "../../../lib/origin";
import { relay, workerAuthorized } from "../../../lib/processor.mjs";
import { revoke, serve, publish } from "../../../lib/downloads";
import { host, publicKey } from "../../../lib/share-config";
import { createHash, verify } from "node:crypto";
import { mkdtemp, rm, open } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { throttled } from "../../../lib/delivery.mjs";
import { jobFile } from "../../../lib/job-links";
export async function DELETE(req: Request) {
  if (
    process.env.PROCESSOR_ONLY === "1" &&
    !workerAuthorized(req, process.env.PROCESSOR_SECRET)
  )
    return new Response(null, { status: 401 });
  if (throttled(req)) return new Response(null, { status: 429 });
  if (process.env.RENDER_FREE_MODE === "1") {
    if (!validOrigin(req)) return new Response(null,{status:403});
    return relay(req, undefined);
  }
  const ok = await revoke(
    new URL(req.url).searchParams.get("request") || "",
    req.headers.get("x-revoke") || "",
  );
  if (!ok && process.env.PROCESSOR_URL && process.env.PROCESSOR_ONLY !== "1")
    return relay(req, undefined);
  return new Response(null, { status: ok ? 204 : 404 });
}
export async function GET(req: Request) {
  if (throttled(req))
    return new Response(null, {
      status: 429,
      headers: { "Retry-After": "60" },
    });
  if (process.env.RENDER_FREE_MODE === "1") return relay(req, undefined);
  const worker = process.env.PROCESSOR_ONLY === "1";
  if (worker && !workerAuthorized(req, process.env.PROCESSOR_SECRET))
    return new Response(null, { status: 401 });
  if (new URL(req.url).searchParams.has("job")) {
    if (worker || !process.env.DATABASE_URL || !process.env.REDIS_URL)
      return new Response(null, { status: 404 });
    return jobFile(req);
  }
  const local = await serve(req);
  if (!worker && process.env.PROCESSOR_URL && local.status === 410)
    return relay(req, undefined);
  return local;
}
export const HEAD = GET;

const used = new Set<string>();
export async function POST(req: Request) {
  if (process.env.RENDER_FREE_MODE === "1") return new Response(null, {status:503});
  const proof = req.headers.get("x-clip-proof") || "";
  const signature = req.headers.get("x-clip-signature") || "";
  const [stamp, name, length, digest, nonce, height] = proof.split(":");
  if (
    req.headers.get("host") !== new URL(host).host ||
    !/^\d{13}:[\w-]{1,60}\.(mp4|mp3):\d{1,9}:[a-f0-9]{64}:[a-f0-9]{32}(?::\d{1,5})?$/.test(
      proof,
    ) ||
    !/^[\w-]{86}$/.test(signature) ||
    Math.abs(Date.now() - Number(stamp)) > 120000 ||
    used.has(nonce) ||
    !verify(
      null,
      Buffer.from(proof),
      publicKey,
      Buffer.from(signature, "base64url"),
    )
  )
    return new Response(null, { status: 403 });
  if (
    !req.body ||
    req.headers.get("content-length") !== length ||
    Number(length) > 128 * 1024 * 1024
  )
    return new Response(null, { status: 413 });
  used.add(nonce);
  setTimeout(() => used.delete(nonce), 245000).unref();
  const dir = await mkdtemp(join(tmpdir(), "clip-upload-"));
  try {
    const file = join(dir, "upload");
    const hash = createHash("sha256");
    const reader = req.body.getReader();
    const out = await open(file, "wx", 0o600);
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > Number(length)) return new Response(null, { status: 413 });
        hash.update(value);
        await out.writeFile(value);
      }
    } finally {
      await out.close();
    }
    if (size !== Number(length) || hash.digest("hex") !== digest)
      return new Response(null, { status: 400 });
    return await publish(
      file,
      name,
      height === undefined ? undefined : Number(height),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
