import { services } from "./system.mjs";
export async function health(workerOnly: boolean) {
  const headers = { "Cache-Control": "no-store" };
  if (process.env.RENDER_FREE_MODE === "1")
    return Response.json({ ok: !workerOnly, mode: "free", worker: "disabled", queue: false,
      processor: "http-unprobed", persistent: false, sleepPossible: true },
      { status: workerOnly ? 503 : 200, headers });
  try {
    if (!process.env.REDIS_URL || !process.env.DATABASE_URL) throw Error();
    const { db, redis, queue } = services();
    const [heartbeat, counts, providers] = await Promise.all([
      redis.ttl(queue.name === "clipnest" ? "worker" : "worker:" + queue.name),
      queue.getJobCounts("waiting", "active", "failed", "delayed"),
      db.providerStatus.findMany({
        select: { name: true, state: true, checked: true },
      }),
    ]);
    const ok = heartbeat > 0;
    return Response.json(
      {
        ok,
        worker: ok ? "online" : "stale",
        counts,
        ...(!workerOnly && { providers }),
      },
      { status: ok ? 200 : 503, headers },
    );
  } catch {
    return Response.json(
      { ok: false, worker: "unknown", code: "DEPENDENCY_UNAVAILABLE" },
      { status: 503, headers },
    );
  }
}
