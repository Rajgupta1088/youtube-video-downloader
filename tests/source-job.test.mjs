import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { sourceJob, verifyFile } from "../lib/source-job.mjs";
import { storage } from "../lib/objects.mjs";
test("authorized processor fixture, FFprobe, upload and cooldown", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "source-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  Object.assign(process.env, {
    QUEUE_SOURCE_JOBS: "1",
    AUTHORIZED_MEDIA_IDS: "YouTube:abcdefghijk",
    TEMP_STORAGE_PATH: root,
    STORAGE_PROVIDER: "local",
  });
  const dir = join(root, "sample.mp4");
  const binary =
    process.env.FFMPEG_PATH ||
    (process.platform === "win32" ? ".tools/ffmpeg.exe" : "ffmpeg");
  execFileSync(
    binary,
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=160x90:rate=10",
      "-t",
      "1",
      "-c:v",
      "mpeg4",
      dir,
    ],
    { windowsHide: true },
  );
  const data = await readFile(dir);
  await assert.rejects(verifyFile(dir, "mp3"));
  const job = {
    id: randomUUID(),
    data: { mode: "720", url: "https://youtu.be/abcdefghijk" },
  };
  const values = new Map();
  const redis = {
    exists: (k) => values.has(k),
    set: (k, v) => values.set(k, v),
    eval: (_, n, k) => values.delete(k),
  };
  const db = { downloadJob: { updateMany: () => ({ count: 1 }) } };
  const signal = AbortSignal.timeout(10000);
  const result = await sourceJob(
    job,
    { redis, db },
    signal,
    async () =>
      new Response(data, {
        headers: { "Content-Length": String(data.length) },
      }),
  );
  assert.equal(result.meta.width, 160);
  assert.deepEqual(await storage(job.id, "out"), data);
  await assert.rejects(
    sourceJob(
      job,
      { redis, db },
      signal,
      async () =>
        new Response(null, { status: 429, headers: { "Retry-After": "90" } }),
    ),
    /SOURCE_RATE_LIMITED/,
  );
  await assert.rejects(
    sourceJob(job, { redis, db }, signal, assert.fail),
    /SOURCE_RATE_LIMITED/,
  );
});
