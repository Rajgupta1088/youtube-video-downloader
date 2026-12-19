import { PrismaClient } from "@prisma/client";
import { Queue } from "bullmq";
import Redis from "ioredis";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { createHash } from "node:crypto";
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export function services() {
  if (!globalThis.clipServices) {
    const redis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3500,
      commandTimeout: 6000,
    });
    const queue = new Queue("clipnest", {
      connection: redis,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "fixed", delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 50,
      },
    });
    globalThis.clipServices = { redis, queue, db: new PrismaClient() };
  }
  return globalThis.clipServices;
}
const Bucket = process.env.S3_BUCKET;
const s3 =
  Bucket &&
  new S3Client({ endpoint: process.env.S3_ENDPOINT, forcePathStyle: true });
export async function storage(id, part, data) {
  if (!/^[a-f0-9-]{36}$/.test(id) || !["a", "b", "out"].includes(part))
    throw Error("Invalid object");
  const Key = "clipnest/" + id + part;
  if (s3) {
    const args = { Bucket, Key };
    if (data === null) return s3.send(new DeleteObjectCommand(args));
    if (data) return s3.send(new PutObjectCommand({ ...args, Body: data }));
    return Buffer.from(
      await (
        await s3.send(new GetObjectCommand(args))
      ).Body.transformToByteArray(),
    );
  }
  await mkdir(".local/clipnest", { recursive: true, mode: 0o700 });
  const path = ".local/" + Key;
  if (data === null) return rm(path, { force: true });
  return data ? writeFile(path, data, { mode: 0o600 }) : readFile(path);
}
export async function purge(id) {
  await Promise.all(["a", "b", "out"].map((p) => storage(id, p, null)));
}
export const retention = () =>
  new Date(
    Date.now() +
      Math.min(
        1440,
        Math.max(10, Number(process.env.RETENTION_MINUTES || 60)),
      ) *
        60000,
  );
