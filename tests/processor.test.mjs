import assert from "node:assert/strict";
import test from "node:test";
import { workerAuthorized, relay } from "../lib/processor.mjs";

const env = { PROCESSOR_URL: "https://processor.example", PROCESSOR_SECRET: "t".repeat(48) };
const api = "https://app.example/api/youtube-mp4";
const post = new Request(api, { method: "POST", headers: { cookie: "private" } });

test("processor requires a matching secret and forwards no browser credentials", async () => {
  assert.equal(workerAuthorized(post, env.PROCESSOR_SECRET), false);
  assert.equal(workerAuthorized(post, ""), false);
  const result = await relay(post, "{}", env, async (url, init) => {
    assert.equal(url.href, env.PROCESSOR_URL + "/api/youtube-mp4");
    assert.equal(init.redirect, "error");
    assert.equal(init.headers.has("cookie"), false);
    assert.equal(workerAuthorized(init, env.PROCESSOR_SECRET), true);
    assert.equal(workerAuthorized(init, "s".repeat(48)), false);
    return Response.json({ rows: [] }, { headers: { "Set-Cookie": "hidden", "Retry-After": "15" } });
  });
  assert.equal(result.status, 200);
  assert.equal(result.headers.has("set-cookie"), false);
  assert.equal(result.headers.get("retry-after"), "15");
  assert.deepEqual(await result.json(), { rows: [] });
});

test("only valid ticket IDs reach the processor and byte ranges survive", async () => {
  const path = "/api/download?request=" + "a".repeat(48);
  const req = new Request("https://app.example" + path, { headers: { range: "bytes=0-2" } });
  const result = await relay(req, undefined, env, async (url, init) => {
    assert.equal(url.href, env.PROCESSOR_URL + path);
    assert.equal(init.headers.get("range"), "bytes=0-2");
    return new Response("abc", { status: 206, headers: { "Content-Range": "bytes 0-2/6" } });
  });
  assert.equal(result.status, 206);
  assert.equal(result.headers.get("content-range"), "bytes 0-2/6");
  assert.equal(await result.text(), "abc");
  assert.equal((await relay(new Request(api), undefined, env)).status, 410);
});

test("misconfigured processors fail closed", async () => {
  let calls = 0;
  for (const change of [{PROCESSOR_SECRET: ""}, {PROCESSOR_URL:"http://example.com"}, {PROCESSOR_ONLY:"1"}]) {
    assert.equal((await relay(post, "{}", {...env,...change}, () => calls++)).status, 503);
  }
  assert.equal(calls, 0);
});
