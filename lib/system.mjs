import { PrismaClient } from "@prisma/client";
import { Queue } from "bullmq";
import Redis from "ioredis";
import { storage } from "./objects.mjs";
export { storage };
import { createHash } from "node:crypto";
export const hash = (s) => createHash("sha256").update(s).digest("hex");
export function services() {
  if (!globalThis.clipServices) {
    const redis = new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 3500,
      commandTimeout: 6000,
    });
    const queue = new Queue(process.env.QUEUE_NAME || "clipnest", {
      connection: redis,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: true,
        removeOnFail: 50,
      },
    });
    globalThis.clipServices = { redis, queue, db: new PrismaClient() };
  }
  return globalThis.clipServices;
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
