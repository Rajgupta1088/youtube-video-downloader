import { Worker, UnrecoverableError } from "bullmq";
import Redis from "ioredis";
import { storage, purge, services } from "./lib/system.mjs";
import { providers } from "./lib/providers.mjs";
import { upload, sweepOrphans } from "./lib/objects.mjs";
import { validate } from "./lib/config.mjs";
import { setting } from "./lib/delivery.mjs";
import { Readable } from "node:stream";
import { mediaBody } from "./lib/multipart.mjs";
import { sourceJob } from "./lib/source-job.mjs";
if (
  !process.env.MEDIA_SECRET ||
  process.env.MEDIA_SECRET.length < 24 ||
  !process.env.REDIS_URL ||
  !process.env.DATABASE_URL
)
  throw Error(
    "Worker requires DATABASE_URL, REDIS_URL and a strong MEDIA_SECRET",
  );
validate();
const timeout = setting("JOB_TIMEOUT_SECONDS", 110, 600) * 1000;
const { db, redis, queue } = services();
const connection = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null,
});
const log = (event, details = {}) =>
  console.log(JSON.stringify({ event, ...details }));
const worker = new Worker(
  queue.name,
  async (job) => {
    const { id } = job;
    const active = await db.downloadJob.updateMany({
      where: {
        id,
        status: { in: ["queued", "processing", "uploading"] },
        expires: { gt: new Date() },
      },
      data: { status: "processing" },
    });
    if (!active.count) return;
    const started = Date.now();
    const cancel = new AbortController();
    const signal = AbortSignal.any([
      cancel.signal,
      AbortSignal.timeout(timeout),
    ]);
    const check = setInterval(async () => {
      try {
        const live = await db.downloadJob.findFirst({
          where: {
            id,
            status: { in: ["processing", "uploading"] },
            expires: { gt: new Date() },
          },
          select: { id: true },
        });
        if (!live) cancel.abort();
      } catch {
        log("cancellation_check_failed", { id });
      }
    }, 2500);
    try {
      let meta, bytes;
      if (job.name === "approved-source") {
        const result = await sourceJob(job, { redis, db }, signal);
        if (!result) return;
        ({ meta, bytes } = result);
      } else {
        const form = await mediaBody(id, job.data);
        const res = await fetch(
          (process.env.MEDIA_URL || "http://127.0.0.1:8791") + "/process",
          {
            method: "POST",
            headers: { ...form.headers, "X-Key": process.env.MEDIA_SECRET },
            body: form.body,
            duplex: "half",
            signal,
            redirect: "error",
          },
        );
        if (res.status >= 400 && res.status < 500) {
          await res.body?.cancel();
          throw new UnrecoverableError(
            res.status === 429 ? "SOURCE_RATE_LIMITED" : "PROCESSING_FAILED",
          );
        }
        if (!res.ok) {
          await res.body?.cancel();
          throw Error("Media service unavailable");
        }
        meta = JSON.parse(res.headers.get("X-Meta"));
        bytes = Number(res.headers.get("content-length"));
        if (
          !meta ||
          !/^[a-z0-9]{2,6}$/.test(meta.ext) ||
          !res.body ||
          !Number.isSafeInteger(bytes) ||
          bytes < 1 ||
          bytes > 33554432
        ) {
          await res.body?.cancel();
          throw new UnrecoverableError("PROCESSING_FAILED");
        }
        const sending = await db.downloadJob.updateMany({
          where: { id, status: "processing", expires: { gt: new Date() } },
          data: { status: "uploading" },
        });
        if (!sending.count) {
          await res.body.cancel();
          return;
        }
        await upload(id, "out", Readable.fromWeb(res.body), bytes);
      }
      const done = await db.downloadJob.updateMany({
        where: { id, status: "uploading", expires: { gt: new Date() } },
        data: { status: "ready", formats: meta, bytes },
      });
      if (!done.count) await purge(id);
      else {
        log("job_ready", { id, bytes, ms: Date.now() - started });
        await Promise.all(["a", "b"].map((k) => storage(id, k, null))).catch(
          () => log("input_cleanup_failed", { id }),
        );
      }
    } catch (e) {
      if (cancel.signal.aborted) {
        log("job_cancelled", { id });
        return;
      }
      throw e;
    } finally {
      clearInterval(check);
    }
  },
  {
    connection,
    concurrency: setting("WORKER_CONCURRENCY", 2, 8),
  },
);
worker.on("error", () => log("worker_error"));
worker.on("failed", async (job, e) => {
  log("job_failed", { id: job?.id, attempt: job?.attemptsMade, code: e.name });
  if (job && (e instanceof UnrecoverableError || job.attemptsMade >= 2)) {
    await db.downloadJob
      .updateMany({
        where: { id: job.id, status: { in: ["processing", "uploading"] } },
        data: {
          status: "failed",
          error:
            e instanceof UnrecoverableError
              ? e.message === "SOURCE_RATE_LIMITED"
                ? "Source rate limited. Retry later."
                : "Check the input format, duration and output size."
              : "Processing failed. Please retry.",
        },
      })
      .catch(() => log("failure_state_unavailable"));
  }
});
async function maintain() {
  await redis.set(
    queue.name === "clipnest" ? "worker" : "worker:" + queue.name,
    "ok",
    "EX",
    100,
  );
  const now = new Date();
  for (const { id } of await db.downloadJob.findMany({
    where: { expires: { lte: now } },
    take: 200,
  })) {
    const item = await queue.getJob(id);
    if (item && (await item.isActive())) continue;
    await purge(id);
    await db.downloadJob.deleteMany({ where: { id } });
    log("expired_job_removed", { id });
  }
  const period = new Date(Date.now() - 30 * 86400000);
  await db.analytics.deleteMany({ where: { lastSeen: { lt: period } } });
  await db.downloadHistory.deleteMany({ where: { created: { lt: period } } });
  if (
    process.env.SWEEP_ORPHANS === "1" &&
    (await redis.set("sweep:" + queue.name, "1", "NX", "EX", 3600))
  ) {
    log("orphan_cleanup", { removed: await sweepOrphans(db, queue) });
  }
  const disabled = await db.platform.findFirst({
    where: { name: "Direct", enabled: false },
  });
  for (const p of providers) {
    let state = p.getHealthStatus(!disabled);
    if (
      p.name === "Direct" &&
      !disabled &&
      process.env.PROBE_URL &&
      (await redis.set("host-probe", "1", "EX", 600, "NX"))
    ) {
      try {
        const u = p.validateUrl(process.env.PROBE_URL);
        const size = await p.getMetadata(u, true, (b) => b.length);
        await redis.set(
          "host-status",
          size ? "Sample reachable" : "Empty response",
          "EX",
          650,
        );
      } catch {
        await redis.set("host-status", "Sample unavailable", "EX", 650);
      }
    }
    if (p.name === "Direct" && !disabled && process.env.PROBE_URL)
      state = (await redis.get("host-status")) || state;
    await db.providerStatus.upsert({
      where: { name: p.name },
      create: { name: p.name, state },
      update: { state, checked: now },
    });
  }
}
const timer = setInterval(
  () => maintain().catch(() => log("maintenance_failed")),
  45000,
);
async function shutdown() {
  clearInterval(timer);
  await worker.close();
  await queue.close();
  await db.$disconnect();
  redis.disconnect();
  connection.disconnect();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, shutdown);
await maintain();
