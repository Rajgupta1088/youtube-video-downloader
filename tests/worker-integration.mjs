import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import { createServer } from "node:http";
import { NextRequest } from "next/server";
const dbURL = new URL(process.env.DATABASE_URL);
if (
  [dbURL, new URL(process.env.REDIS_URL), new URL(process.env.SITE_URL)].some(
    (u) => u.hostname !== "127.0.0.1",
  )
)
  throw Error("Local tests only");
const namespace = "fixture_" + randomUUID().replaceAll("-", "");
dbURL.searchParams.set("schema", namespace);
const root = await mkdtemp(join(tmpdir(), "clip-work-"));
Object.assign(process.env, {
  DATABASE_URL: dbURL.href,
  QUEUE_NAME: namespace,
  STORAGE_PROVIDER: "local",
  TEMP_STORAGE_PATH: root,
  MEDIA_URL: "http://127.0.0.1:8791",
});
execFileSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  { windowsHide: true, stdio: "pipe" },
);
const { services } = await import("../lib/system.mjs");
const { db, redis, queue } = services();
const { GET, POST } = await import("../app/api/[action]/route.ts");
const { GET: download } = await import("../app/api/download/route.ts");
const origin = process.env.SITE_URL;
const owner = randomUUID();
async function call(path, fields, session = owner) {
  const headers = {
    origin,
    host: new URL(origin).host,
    cookie: "clip=" + session,
    "x-clip": "1",
  };
  const init = { headers };
  if (fields) {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    const encoded = new Response(form);
    init.body = await encoded.arrayBuffer();
    init.method = "POST";
    headers["content-type"] = encoded.headers.get("content-type");
    headers["content-length"] = String(init.body.byteLength);
  }
  const req = new NextRequest(origin + "/api/" + path, init);
  return (fields ? POST : GET)(req);
}
let worker;
let attempts = 0;
const media = createServer(async (req, res) => {
  if (++attempts === 1) {
    req.resume();
    res.writeHead(503).end();
    return;
  }
  const response = await fetch("http://127.0.0.1:8791/process", {
    method: "POST",
    body: req,
    duplex: "half",
    headers: {
      "content-type": req.headers["content-type"],
      "content-length": req.headers["content-length"],
      "X-Key": process.env.MEDIA_SECRET,
    },
  });
  res.writeHead(response.status, Object.fromEntries(response.headers));
  for await (const chunk of response.body) res.write(chunk);
  res.end();
});
media.listen(0, "127.0.0.1");
await once(media, "listening");
process.env.MEDIA_URL = "http://127.0.0.1:" + media.address().port;
async function start() {
  worker = spawn(process.execPath, ["worker.mjs"], {
    windowsHide: true,
    stdio: "inherit",
  });
  for (let i = 0; i < 100; i++) {
    if (await redis.get("worker:" + namespace)) return;
    await sleep(100);
  }
  throw Error("No worker heartbeat");
}
async function stop() {
  if (worker && worker.exitCode === null && !worker.signalCode) {
    const exit = once(worker, "exit");
    worker.kill();
    await exit;
  }
  await redis.del("worker:" + namespace);
}
try {
  await start();
  const fields = {
    tool: "video-to-mp3",
    ext: "mp3",
    rights: "yes",
    a: new Blob([await readFile(".local/sample.mp4")]),
  };
  assert.equal((await call("jobs", { ...fields, rights: "no" })).status, 400);
  await queue.pause();
  const first = await call("jobs", fields);
  assert.equal(first.status, 200);
  const { id } = await first.json();
  assert.ok(id);
  assert.equal((await (await call("jobs", fields)).json()).id, id);
  assert.equal((await call("job?id=" + id, null, randomUUID())).status, 404);
  assert.equal((await call("link?id=" + id, {})).status, 404);
  const second = await (
    await call("jobs", { ...fields, tool: "original" })
  ).json();
  assert.ok(second.id);
  await call("cancel?id=" + second.id, {});
  assert.equal((await call("job?id=" + second.id)).status, 404);
  await stop();
  await start();
  await queue.resume();
  for (let i = 0; i < 100; i++) {
    const state = await (await call("job?id=" + id)).json();
    if (state.status === "ready") break;
    assert.notEqual(state.status, "failed");
    await sleep(150);
  }
  const result = await (await call("job?id=" + id)).json();
  assert.equal(result.status, "ready");
  assert.equal(attempts, 2);
  assert.ok(result.size > 100);
  assert.equal((await (await call("jobs", fields)).json()).id, id);
  const { path } = await (await call("link?id=" + id, {})).json();
  assert.ok(path);
  const res = await download(
    new Request(origin + path, { headers: { Range: "bytes=0-9" } }),
  );
  assert.equal(res.status, 206);
  assert.equal((await res.arrayBuffer()).byteLength, 10);
  await call("unlink?id=" + id, {});
  assert.equal((await download(new Request(origin + path))).status, 410);
  await call("cancel?id=" + id, {});
  console.log(
    "Worker restart, dedup, cancellation, permission, conversion, signed ranges and revocation passed",
  );
} finally {
  media.close();
  await stop();
  await queue.obliterate();
  await queue.close();
  redis.disconnect();
  if (/^fixture_[a-f0-9]{32}$/.test(namespace))
    await db.$executeRawUnsafe('DROP SCHEMA "' + namespace + '" CASCADE');
  await db.$disconnect();
  await rm(root, { recursive: true, force: true });
}
