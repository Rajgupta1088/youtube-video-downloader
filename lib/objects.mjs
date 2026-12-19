import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rm, stat, rename, opendir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { limit } from "./catalog.mjs";
import { deliver, maxBytes } from "./delivery.mjs";
function key(id, part) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !["a", "b", "out"].includes(part))
    throw Error("Invalid object");
  return "clipnest/" + id + part;
}
export class LocalStorageProvider {
  constructor(root) {
    this.root = resolve(root || ".local");
  }
  async upload(k, body, size) {
    const file = join(this.root, k),
      temp = file + "." + randomUUID() + ".part";
    await mkdir(join(this.root, "clipnest"), { recursive: true, mode: 0o700 });
    try {
      await pipeline(
        body,
        createWriteStream(temp, { flags: "wx", mode: 0o600 }),
      );
      if ((await stat(temp)).size !== size) throw Error("Incomplete upload");
      await rename(temp, file);
    } finally {
      await rm(temp, { force: true });
    }
  }
  async getMetadata(k) {
    return stat(join(this.root, k));
  }
  async exists(k) {
    return this.getMetadata(k)
      .then(() => true)
      .catch((e) => {
        if (e.code === "ENOENT") return false;
        throw e;
      });
  }
  getRange(k, start, end, signal) {
    return createReadStream(join(this.root, k), { start, end, signal });
  }
  download(k) {
    return createReadStream(join(this.root, k));
  }
  delete(k) {
    return rm(join(this.root, k), { force: true });
  }
  getSignedUrl() {
    return null;
  }
  async *entries() {
    const root = join(this.root, "clipnest");
    await mkdir(root, { recursive: true, mode: 0o700 });
    for await (const file of await opendir(root)) {
      if (!file.isFile()) continue;
      const info = await stat(join(root, file.name)).catch(() => null);
      if (info) yield { key: "clipnest/" + file.name, modified: info.mtime };
    }
  }
}
export class S3StorageProvider {
  constructor(bucket, config) {
    if (!bucket || (config.endpoint && !config.endpoint.startsWith("https://")))
      throw Error("Invalid cloud configuration");
    this.bucket = bucket;
    this.client = new S3Client({
      ...config,
      maxAttempts: 2,
      forcePathStyle: true,
      requestChecksumCalculation: "WHEN_REQUIRED",
    });
  }
  args(Key) {
    return { Bucket: this.bucket, Key };
  }
  async upload(k, Body, ContentLength) {
    await this.client.send(
      new PutObjectCommand({
        ...this.args(k),
        Body,
        ContentLength,
        CacheControl: "private,no-store",
      }),
    );
    if ((await this.getMetadata(k)).size !== ContentLength)
      throw Error("Incomplete upload");
  }
  async getMetadata(k) {
    const r = await this.client.send(new HeadObjectCommand(this.args(k)));
    return { size: r.ContentLength };
  }
  async exists(k) {
    return this.getMetadata(k)
      .then(() => true)
      .catch((e) => {
        if (e.$metadata?.httpStatusCode === 404) return false;
        throw e;
      });
  }
  async getRange(k, start, end, signal) {
    const r = await this.client.send(
      new GetObjectCommand({
        ...this.args(k),
        Range: "bytes=" + start + "-" + end,
      }),
      { abortSignal: signal },
    );
    if (
      r.ContentLength !== end - start + 1 ||
      !r.ContentRange?.startsWith("bytes " + start + "-" + end + "/")
    ) {
      r.Body?.destroy();
      throw Error("Invalid range response");
    }
    return r.Body;
  }
  async download(k) {
    return (await this.client.send(new GetObjectCommand(this.args(k)))).Body;
  }
  delete(k) {
    return this.client.send(new DeleteObjectCommand(this.args(k)));
  }
  async *entries() {
    let ContinuationToken;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: "clipnest/",
          ContinuationToken,
        }),
      );
      for (const entry of page.Contents || [])
        yield { key: entry.Key, modified: entry.LastModified };
      ContinuationToken = page.NextContinuationToken;
    } while (ContinuationToken);
  }
  getSignedUrl(k, expiresIn, name) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        ...this.args(k),
        ResponseContentDisposition: 'attachment; filename="' + name + '"',
      }),
      { expiresIn },
    );
  }
}
export class R2StorageProvider extends S3StorageProvider {
  constructor(env) {
    if (
      !env.R2_ACCESS_KEY_ID ||
      !env.R2_SECRET_ACCESS_KEY ||
      (!env.R2_ENDPOINT && !env.R2_ACCOUNT_ID)
    )
      throw Error("Incomplete R2 configuration");
    super(env.R2_BUCKET_NAME, {
      region: "auto",
      endpoint:
        env.R2_ENDPOINT ||
        "https://" + env.R2_ACCOUNT_ID + ".r2.cloudflarestorage.com",
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      },
    });
  }
}
export function createStore(env) {
  const bucket = env.S3_BUCKET || env.AWS_S3_BUCKET;
  switch (env.STORAGE_PROVIDER || (bucket ? "s3" : "local")) {
    case "local":
      return new LocalStorageProvider(env.TEMP_STORAGE_PATH);
    case "s3":
      if (!env.AWS_REGION) throw Error("AWS_REGION required");
      return new S3StorageProvider(bucket, {
        region: env.AWS_REGION,
        endpoint: env.S3_ENDPOINT || undefined,
      });
    case "r2":
      return new R2StorageProvider(env);
    default:
      throw Error("Unknown storage provider");
  }
}
let instance;
const store = () => (instance ??= createStore(process.env));
export async function inputPart(id, part) {
  const k = key(id, part);
  const { size } = await store().getMetadata(k);
  if (!Number.isSafeInteger(size) || size < 1 || size > limit)
    throw Error("Invalid input size");
  return { size, open: () => store().download(k) };
}
export async function upload(id, part, body, size) {
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > (part === "out" ? Math.max(limit, maxBytes) : limit)
  )
    throw Error("Invalid size");
  return store().upload(key(id, part), body, size);
}
export async function storage(id, part, data) {
  const k = key(id, part);
  if (data === null) return store().delete(k);
  if (data) return upload(id, part, Readable.from([data]), data.length);
  const stream = await store().download(k);
  const chunks = [];
  let total = 0;
  for await (const chunk of stream) {
    total += chunk.length;
    if (total > limit) throw Error("Object too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, total);
}
export async function available(job) {
  const k = key(job.id, "out");
  if (job.status !== "ready" || job.expires <= new Date()) return false;
  try {
    return (await store().getMetadata(k)).size === job.bytes;
  } catch (e) {
    if (e.code === "ENOENT" || e.$metadata?.httpStatusCode === 404)
      return false;
    throw e;
  }
}
export async function sweepOrphans(db, queue, provider = store()) {
  let count = 0;
  for await (const { key: k, modified } of provider.entries()) {
    const match =
      /^clipnest\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:a|b|out)(?:\.[a-f0-9-]{36}\.part)?$/.exec(
        k,
      );
    if (!match || !(+modified < Date.now() - 48 * 3600000)) continue;
    const id = match[1];
    if (
      await db.downloadJob.findUnique({ where: { id }, select: { id: true } })
    )
      continue;
    if (await queue.getJob(id)) continue;
    await provider.delete(k);
    if (++count >= 100) break;
  }
  return count;
}
export async function serveObject(req, job, name, inline) {
  if (!(await available(job))) return new Response(null, { status: 410 });
  const k = key(job.id, "out");
  const seconds = Math.min(60, Math.floor((+job.expires - Date.now()) / 1000));
  if (
    !inline &&
    seconds > 0 &&
    process.env.CLOUD_REDIRECT === "1" &&
    req.method === "GET" &&
    !req.headers.has("range") &&
    /^[\w-]+\.[a-z0-9]+$/.test(name)
  ) {
    const url = await store().getSignedUrl(k, seconds, name);
    if (url)
      return new Response(null, {
        status: 307,
        headers: {
          Location: url,
          "Cache-Control": "private,no-store",
          "Referrer-Policy": "no-referrer",
        },
      });
  }
  return deliver(req, name, job.bytes, inline, (a, b, signal) =>
    store().getRange(k, a, b, signal),
  );
}
