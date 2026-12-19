import { Worker, UnrecoverableError } from "bullmq";
import Redis from "ioredis";
import { storage, purge, services } from "./lib/system.mjs";
import { providers } from "./lib/providers.mjs";
const { db, redis } = services();
const worker = new Worker(
  "clipnest",
  async (job) => {
    const { id } = job;
    const active = await db.downloadJob.updateMany({
      where: {
        id,
        status: { in: ["queued", "processing"] },
        expires: { gt: new Date() },
      },
      data: { status: "processing" },
    });
    if (!active.count) return;
    const form = new FormData();
    for (const [k, v] of Object.entries(job.data)) form.set(k, v);
    for (const k of job.data.merge ? ["a", "b"] : ["a"])
      form.set(k, new Blob([await storage(id, k)]), k);
    const res = await fetch(
      (process.env.MEDIA_URL || "http://127.0.0.1:8791") + "/process",
      {
        method: "POST",
        headers: { "X-Key": process.env.MEDIA_SECRET },
        body: form,
        signal: AbortSignal.timeout(110000),
      },
    );
    if (res.status === 422) throw new UnrecoverableError(await res.text());
    if (!res.ok) throw Error("Media service unavailable");
    const meta = JSON.parse(res.headers.get("X-Meta"));
    const data = Buffer.from(await res.arrayBuffer());
    await storage(id, "out", data);
    const done = await db.downloadJob.updateMany({
      where: { id, status: "processing" },
      data: { status: "ready", formats: meta, bytes: data.length },
    });
    if (!done.count) await purge(id);
    else await Promise.all(["a", "b"].map((k) => storage(id, k, null)));
  },
  {
    connection: new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: null,
    }),
    concurrency: 2,
  },
);
worker.on("error", (e) => console.error(e.message));
worker.on("failed", async (job, e) => {
  console.error(job?.id, e.message);
  if (job && (e instanceof UnrecoverableError || job.attemptsMade >= 2)) {
    await db.downloadJob.updateMany({
      where: { id: job.id, status: "processing" },
      data: {
        status: "failed",
        error:
          e instanceof UnrecoverableError
            ? e.message
            : "Processing failed. Please retry.",
      },
    });
  }
});
async function maintain() {
  await redis.set("worker", "ok", "EX", 100);
  const now = new Date();
  for (const { id } of await db.downloadJob.findMany({
    where: { expires: { lte: now } },
    take: 200,
  })) {
    await purge(id);
    await db.downloadJob.deleteMany({ where: { id } });
  }
  const period = new Date(Date.now() - 30 * 86400000);
  await db.analytics.deleteMany({ where: { lastSeen: { lt: period } } });
  await db.downloadHistory.deleteMany({ where: { created: { lt: period } } });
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
setInterval(() => maintain().catch(console.error), 45000);
await maintain();
