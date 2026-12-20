import { setting } from "./delivery.mjs";
import { createStore } from "./objects.mjs";
import { validProcessorBase, renderOrigin } from "./processor.mjs";
export function validate(env = process.env) {
  if (env.RENDER_FREE_MODE === "1") {
    if (
      env.REDIS_URL ||
      env.DATABASE_URL ||
      env.QUEUE_SOURCE_JOBS === "1" ||
      env.PROCESSOR_ONLY === "1"
    )
      throw Error(
        "Free mode requires HTTP only. Disable queue and local processor settings.",
      );
    if (
      !env.PROCESSOR_URL ||
      !renderOrigin(new URL(env.PROCESSOR_URL)) ||
      !env.PROCESSOR_SECRET
    )
      throw Error("Free mode requires processor configuration");
    if (env === process.env)
      console.info(
        "Free HTTP mode: ephemeral downloads, cold starts possible, queue disabled",
      );
  }
  if (
    env.QUEUE_SOURCE_JOBS === "1" &&
    (!env.PROCESSOR_URL || !env.DATABASE_URL)
  )
    throw Error("Queued sources require processor and database");
  if (!!env.DATABASE_URL !== !!env.REDIS_URL)
    throw Error("Set both DATABASE_URL and REDIS_URL");
  if (env.DATABASE_URL) {
    if (
      !/^postgres(ql)?:$/.test(new URL(env.DATABASE_URL).protocol) ||
      !/^rediss?:$/.test(new URL(env.REDIS_URL).protocol)
    )
      throw Error("Invalid service configuration");
    if (!env.MEDIA_SECRET || env.MEDIA_SECRET.length < 32)
      throw Error("MEDIA_SECRET needs 32 or more characters");
  }
  for (const key of ["HMAC_SECRET", "ADMIN_TOKEN", "PROCESSOR_SECRET"])
    if (env[key] && env[key].length < 32) throw Error("Weak " + key);
  if (
    (env.PROCESSOR_ONLY === "1" || env.PROCESSOR_URL) &&
    !env.PROCESSOR_SECRET
  )
    throw Error("Missing processor secret");
  if (env.PROCESSOR_URL && !validProcessorBase(new URL(env.PROCESSOR_URL)))
    throw Error("Use HTTPS or http://127.0.0.1:<port> for processor");
  if (env.QUEUE_NAME && !/^[a-z0-9_-]{1,80}$/i.test(env.QUEUE_NAME))
    throw Error("Invalid queue name");
  if (env === process.env) {
    setting("RETENTION_MINUTES", 60, 1440);
    setting("WORKER_CONCURRENCY", 2, 8);
    setting("JOB_TIMEOUT_SECONDS", 110, 600);
    setting("MAX_VIDEO_DURATION_SECONDS", 3600, 3600);
  }
  createStore(env);
}
