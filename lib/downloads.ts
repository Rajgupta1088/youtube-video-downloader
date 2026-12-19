import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  mkdir,
  stat,
  readFile,
  writeFile,
  rename,
  readdir,
  rm,
  lstat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deliver, ttl, maxBytes } from "./delivery.mjs";

const root = join(
  tmpdir(),
  "clipnest-links-" + (process.getuid?.() ?? "local"),
);
const lifetime = ttl * 1000;
const tokenPattern = /^[a-f0-9]{48}$/;
function downloadPath(
  token: string,
  name: string,
  expires: number,
  key?: string,
) {
  const base = "/api/download?request=" + token;
  if (!key) return base; // Existing tickets expire within one hour.
  const path =
    base + "&expire_ts=" + Math.ceil(expires / 1000) + "&title=" + name;
  const signature = createHmac("sha256", key).update(path).digest("hex");
  return path + "&sign=" + signature;
}

const remove = (folder: string) =>
  rm(folder, { recursive: true, force: true }).catch(() =>
    console.warn(JSON.stringify({ event: "ticket_cleanup_failed" })),
  );
async function usage() {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const info = await lstat(root);
  if (
    !info.isDirectory() ||
    (process.getuid &&
      (info.uid !== process.getuid() || (info.mode & 0o077) !== 0))
  )
    throw Error("Invalid storage directory");
  let bytes = 0;
  for (const token of await readdir(root)) {
    if (!tokenPattern.test(token)) continue;
    const folder = join(root, token);
    const status = await stat(folder).catch(() => null);
    if (!status) continue;
    if (!(await lstat(folder)).isDirectory()) continue;
    const until = await readFile(join(folder, "info"), "utf8")
      .then((s) => JSON.parse(s).expires)
      .catch(() => status.mtimeMs + 86400000);
    if (until <= Date.now()) await remove(folder);
    else
      bytes += (await stat(join(folder, "media")).catch(() => null))?.size ?? 0;
  }
  return bytes;
}
export async function publish(
  file: string,
  name: string,
  listedHeight?: number,
) {
  if (!/^[\w-]{1,60}\.(mp4|mp3)$/.test(name)) throw Error("Invalid filename");
  const size = (await stat(file)).size;
  if (!size || size > maxBytes)
    return new Response("Invalid file size.", { status: 413 });
  if ((await usage()) + size > 512 * 1024 * 1024)
    return new Response("Temporary storage is full. Try again later.", {
      status: 507,
    });
  const token = randomBytes(24).toString("hex");
  const folder = join(root, token);
  const expires = Date.now() + lifetime;
  const key = randomBytes(32).toString("hex");
  await mkdir(folder, { mode: 0o700 });
  try {
    await rename(file, join(folder, "media"));
    await writeFile(
      join(folder, "info"),
      JSON.stringify({ name, expires, size, listedHeight, key }),
    );
  } catch (error) {
    await remove(folder);
    throw error;
  }
  setTimeout(() => void remove(folder), lifetime).unref();
  return Response.json(
    {
      path: downloadPath(token, name, expires, key),
      name,
      size,
      expires,
      revoke: createHmac("sha256", key)
        .update("revoke:" + token)
        .digest("hex"),
    },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function revoke(token: string, proof: string) {
  if (!tokenPattern.test(token) || !/^[a-f0-9]{64}$/.test(proof)) return false;
  const folder = join(root, token);
  const info = await readFile(join(folder, "info"), "utf8").catch(() => null);
  if (!info) return false;
  const { key } = JSON.parse(info);
  if (
    !key ||
    !timingSafeEqual(
      Buffer.from(proof, "hex"),
      createHmac("sha256", key)
        .update("revoke:" + token)
        .digest(),
    )
  )
    return false;
  await rm(join(folder, "info"), { force: true });
  await remove(folder);
  return true;
}
export async function serve(req: Request) {
  const token = new URL(req.url).searchParams.get("request") ?? "";
  const missing = () =>
    new Response("This download link is invalid or expired.", {
      status: 410,
      headers: { "Cache-Control": "no-store" },
    });
  if (!tokenPattern.test(token)) return missing();
  const folder = join(root, token);
  try {
    const { expires, name, size, key } = JSON.parse(
      await readFile(join(folder, "info"), "utf8"),
    );
    if (Date.now() >= expires) {
      await remove(folder);
      return missing();
    }
    if (!/^[\w-]{1,60}\.(mp4|mp3)$/.test(name)) return missing();
    if (key) {
      const expected = Buffer.from(downloadPath(token, name, expires, key));
      const actual = Buffer.from("/api/download" + new URL(req.url).search);
      if (
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      )
        return missing();
    }
    const file = join(folder, "media");
    if ((await stat(file)).size !== size) return missing();
    return await deliver(
      req,
      name,
      size,
      false,
      (start: number, end: number, signal: AbortSignal) =>
        createReadStream(file, { start, end, signal }),
    );
  } catch {
    return missing();
  }
}

// Only the paired uploader may opt a YouTube export into lookup by video ID.
export async function listedExports(id: string) {
  if (!/^[\w-]{11}$/.test(id)) return [];
  const entries = await readdir(root).catch(() => [] as string[]);
  const rows = [];
  for (const token of entries) {
    if (!tokenPattern.test(token)) continue;
    const folder = join(root, token);
    try {
      const { name, expires, size, listedHeight, key } = JSON.parse(
        await readFile(join(folder, "info"), "utf8"),
      );
      if (expires <= Date.now()) {
        await remove(folder);
        continue;
      }
      if (
        !Number.isInteger(listedHeight) ||
        ![id + ".mp4", id + ".mp3"].includes(name)
      )
        continue;
      if ((await stat(join(folder, "media"))).size !== size) continue;
      rows.push({
        name,
        expires,
        size,
        height: listedHeight,
        path: downloadPath(token, name, expires, key),
      });
    } catch {
      continue;
    }
  }
  return rows.sort((a, b) => b.expires - a.expires);
}
