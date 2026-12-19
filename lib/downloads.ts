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
import { Readable } from "node:stream";

const root = join(
  tmpdir(),
  "clipnest-links-" + (process.getuid?.() ?? "local"),
);
const lifetime = 3600000;
const tokenPattern = /^[a-f0-9]{48}$/;
function downloadPath(token: string, name: string, expires: number, key?: string) {
  const base = "/api/download?request=" + token;
  if (!key) return base; // Existing tickets expire within one hour.
  const path = base + "&expire_ts=" + Math.ceil(expires / 1000) + "&title=" + name;
  const signature = createHmac("sha256", key).update(path).digest("hex");
  return path + "&sign=" + signature;
}

const remove = (folder: string) =>
  rm(folder, { recursive: true, force: true }).catch(() => {});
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
    if (status.mtimeMs + lifetime < Date.now()) await remove(folder);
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
  if (
    !size ||
    size > 128 * 1024 * 1024 ||
    (await usage()) + size > 512 * 1024 * 1024
  )
    return new Response("Temporary storage is full. Try again later.", {
      status: 507,
    });
  const token = randomBytes(24).toString("hex");
  const folder = join(root, token);
  const expires = Date.now() + lifetime;
  const key = randomBytes(32).toString('hex');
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
    { path: downloadPath(token, name, expires, key), name, size, expires },
    { headers: { "Cache-Control": "private, no-store" } },
  );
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
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
        return missing();
    }
    const file = join(folder, "media");
    if ((await stat(file)).size !== size) return missing();
    const headers = new Headers({
      "Content-Disposition": 'attachment; filename="' + name + '"',
      "Content-Type": name.endsWith(".mp3") ? "audio/mpeg" : "video/mp4",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "Accept-Ranges": "bytes",
    });
    let start = 0,
      end = size - 1;
    const range = req.headers.get("range");
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!m || (!m[1] && !m[2]))
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": "bytes */" + size },
        });
      start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
      if (start > end)
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": "bytes */" + size },
        });
      headers.set("Content-Range", "bytes " + start + "-" + end + "/" + size);
    }
    headers.set("Content-Length", String(end - start + 1));
    return new Response(
      req.method === "HEAD"
        ? null
        : (Readable.toWeb(
            createReadStream(file, { start, end }),
          ) as ReadableStream),
      { headers, status: range ? 206 : 200 },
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
