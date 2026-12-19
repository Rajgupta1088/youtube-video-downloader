import { validDownloadPath } from "../../../lib/download-path.mjs";
import { sign, createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { serve } from "../../../lib/downloads";
import { validOrigin } from "../../../lib/origin";
import { host } from "../../../lib/share-config";

export async function POST(req: Request) {
  if (
    req.headers.get("host") !== "127.0.0.1:3200" ||
    !validOrigin(req) ||
    req.headers.get("x-share-confirmed") !== "yes"
  )
    return new Response(null, { status: 403 });
  if (Number(req.headers.get("content-length")) > 300)
    return new Response(null, { status: 400 });
  const input = await req.text();
  const path = /^[a-f0-9]{48}$/.test(input) ? "/api/download?request=" + input : input;
  if (!validDownloadPath(path)) return new Response(null, { status: 400 });
  const key = await readFile(
    /* webpackIgnore: true */ ".local/share-private.pem",
  ).catch(() => null);
  if (!key)
    return new Response("Sharing is not configured on this device.", {
      status: 503,
    });
  const local = await serve(
    new Request("http://127.0.0.1:3200" + path),
  );
  if (!local.ok) return local;
  const name = local.headers.get("content-disposition")?.split('"')[1];
  const bytes = Buffer.from(await local.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex");
  let proof = [
    Date.now(),
    name,
    bytes.length,
    digest,
    randomBytes(16).toString("hex"),
  ].join(":");
  const listing = req.headers.get("x-list-youtube");
  if (
    listing !== null &&
    (!/^\d{1,5}$/.test(listing) ||
      !name ||
      !/^[\w-]{11}\.(mp4|mp3)$/.test(name))
  )
    return new Response("Invalid listing.", { status: 400 });
  if (listing !== null) proof += ":" + listing;
  const signature = sign(null, Buffer.from(proof), key).toString("base64url");
  try {
    const result = await fetch(host + "/api/download", {
      method: "POST",
      redirect: "error",
      headers: {
        "x-clip-proof": proof,
        "x-clip-signature": signature,
        "content-type": "application/octet-stream",
      },
      body: bytes,
      signal: AbortSignal.timeout(100000),
    });
    if (!result.ok)
      return new Response(
        result.status === 413
          ? "File exceeds the hosting upload limit."
          : "Upload failed. Try again later.",
        { status: result.status },
      );
    const data = await result.json();
    if (
      !validDownloadPath(data.path) ||
      data.name !== name ||
      data.size !== bytes.length
    )
      throw Error("Invalid transfer");
    return Response.json(
      { ...data, path: host + data.path },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return new Response("Could not reach the sharing server.", { status: 502 });
  }
}
