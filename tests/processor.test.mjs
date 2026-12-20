import assert from "node:assert/strict";
import test from "node:test";
import { workerAuthorized, relay, relayMedia } from "../lib/processor.mjs";
import { validate } from "../lib/config.mjs";

const env = { PROCESSOR_URL: "https://processor.example", PROCESSOR_SECRET: "t".repeat(48) };
const api = "https://app.example/api/youtube-mp4";
const post = new Request(api, { method: "POST", headers: { cookie: "private" } });

test("only refused loopback media jobs fall back to local processing", async () => {
  const local = { ...env, PROCESSOR_URL: "http://127.0.0.1:8788" };
  const refused = async () => { throw Error("fetch failed", { cause: { code: "ECONNREFUSED" } }); };
  assert.equal(await relayMedia(post, "{}", local, refused), null);
  assert.equal((await relay(post, "{}", local, refused)).status, 503);
  assert.equal((await relayMedia(post, "{}", env, refused)).status, 503);
  for (const status of [401, 429, 503]) {
    const result = await relayMedia(post, "{}", local, async () => new Response(null, { status }));
    assert.equal(result.status, status === 429 ? 429 : 503);
  }
});

test("HTTP relay is limited to a dedicated loopback port with authentication", async () => {
  const config = { ...env, PROCESSOR_URL: "http://127.0.0.1:8788" };
  assert.doesNotThrow(() => validate(config));
  assert.throws(() => validate({ ...config, PROCESSOR_SECRET: "" }));
  let calls = 0;
  const send = async (url, init) => {
    calls++;
    assert.equal(url.href, config.PROCESSOR_URL + "/api/youtube-mp4");
    assert.equal(workerAuthorized(init, config.PROCESSOR_SECRET), true);
    assert.equal(init.redirect, "error");
    return Response.json({});
  };
  assert.equal((await relay(post, "{}", config, send)).status, 200);
  for (const target of ["127.0.0.1", "127.0.0.1.example:8788", "192.168.1.2:8788", "user@127.0.0.1:8788"]) {
    assert.throws(() => validate({ ...config, PROCESSOR_URL: "http://" + target }));
    assert.equal((await relay(post, "{}", { ...config, PROCESSOR_URL: "http://" + target }, send)).status, 503);
  }
  assert.equal(calls, 1);
});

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
