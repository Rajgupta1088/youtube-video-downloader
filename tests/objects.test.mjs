import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  storage,
  serveObject,
  available,
  createStore,
  sweepOrphans,
} from "../lib/objects.mjs";
test("orphan cleanup skips fresh, active, referenced and unknown keys", async () => {
  const [missing, active, referenced, fresh] = Array.from({ length: 4 }, () =>
    randomUUID(),
  );
  const removed = [];
  const provider = {
    async *entries() {
      for (const id of [missing, active, referenced, fresh, "../other"])
        yield {
          key: "clipnest/" + id + "out",
          modified: id === fresh ? new Date() : new Date(0),
        };
    },
    delete: (k) => removed.push(k),
  };
  const db = {
    downloadJob: { findUnique: ({ where }) => where.id === referenced },
  };
  await sweepOrphans(db, { getJob: (id) => id === active }, provider);
  assert.deepEqual(removed, ["clipnest/" + missing + "out"]);
});
test("validated local object round trip, playback, deletion and expiry", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "clip-store-"));
  process.env.TEMP_STORAGE_PATH = root;
  process.env.STORAGE_PROVIDER = "local";
  t.after(() => rm(root, { recursive: true, force: true }));
  const job = {
    id: randomUUID(),
    expires: new Date(Date.now() + 30000),
    bytes: 6,
    status: "ready",
  };
  await assert.rejects(storage("../secret", "out"));
  await storage(job.id, "out", Buffer.from("sample"));
  assert.equal(await available(job), true);
  assert.equal(await available({ ...job, status: "processing" }), false);
  assert.equal(await available({ ...job, expires: new Date(0) }), false);
  const res = await serveObject(
    new Request("https://example.org", { headers: { range: "bytes=2-4" } }),
    job,
    "movie.mp4",
    true,
  );
  assert.equal(res.status, 206);
  assert.equal(await res.text(), "mpl");
  assert.equal(String(await storage(job.id, "out")), "sample");
  await storage(job.id, "out", null);
  assert.equal(await available(job), false);
});
test("fail closed for incomplete cloud config", () => {
  for (const STORAGE_PROVIDER of ["s3", "r2", "unknown"])
    assert.throws(() => createStore({ STORAGE_PROVIDER }));
});
