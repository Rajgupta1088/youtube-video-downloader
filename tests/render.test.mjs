import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { validate } from "../lib/config.mjs";
import { relayMedia } from "../lib/processor.mjs";
import { downloadAllowed } from "../lib/permission.mjs";
import { createStore } from "../lib/objects.mjs";
const env = {
  RENDER_FREE_MODE: "1",
  PROCESSOR_URL: "https://fixture.onrender.com",
  PROCESSOR_SECRET: "x".repeat(40),
};
const url = "https://site.example/api/download?request=" + "a".repeat(48);
const post = (send, config = env) =>
  relayMedia(
    new Request(url, { method: "POST" }),
    '{"delivery":"link","mode":"720"}',
    config,
    send,
  );
test("free mode rejects queue, missing auth and arbitrary origins", async () => {
  validate(env);
  for (const override of [
    {
      REDIS_URL: "redis://localhost",
      DATABASE_URL: "postgres://localhost",
      MEDIA_SECRET: "x".repeat(32),
    },
    { QUEUE_SOURCE_JOBS: "1" },
    { PROCESSOR_SECRET: "" },
    { PROCESSOR_URL: "https://169.254.169.254" },
    { PROCESSOR_URL: "https://fixture.onrender.com@localhost" },
  ])
    assert.throws(() => validate({ ...env, ...override }));
  assert.equal(downloadAllowed("YouTube", "abcdefghijk", env), true);
  assert.equal(downloadAllowed("YouTube", "abcdefghijx", env), true);
  assert.equal(downloadAllowed("YouTube", "bad", env), false);
  assert.equal(downloadAllowed("Instagram", "abcdefghijk", env), true);
  assert.equal(downloadAllowed("Facebook", "12345678", env), true);
  assert.equal(downloadAllowed("Facebook", "invalid", env), false);
  assert.equal(downloadAllowed("Instagram", "../path", env), false);
  assert.equal(downloadAllowed("TikTok", "12345678", env), false);
  assert.equal(
    (
      await post(async () => {
        throw Error("offline");
      })
    ).status,
    503,
  );
  assert.equal(
    (
      await post(async () => {
        throw new DOMException("slow", "TimeoutError");
      })
    ).status,
    504,
  );
  assert.equal(
    (
      await post(async () => new Response("bad"), {
        ...env,
        PROCESSOR_URL: "http://127.0.0.1:1234",
      })
    ).status,
    503,
  );
});
test("authenticated relay validates ticket and removes unknown fields", async () => {
  const ticket = {
    path: new URL(url).pathname + new URL(url).search,
    name: "clip.mp4",
    size: 123,
    expires: Date.now() + 60000,
    revoke: "b".repeat(64),
  };
  function send(value) {
    return async (_, options) => {
      assert.equal(
        options.headers.get("authorization"),
        "Bearer " + env.PROCESSOR_SECRET,
      );
      const text = JSON.stringify(value);
      return new Response(text, {
        headers: {
          "Content-Type": "application/json",
          "Content-Length": String(text.length),
        },
      });
    };
  }
  assert.deepEqual(
    await (await post(send({ ...ticket, secret: "hidden" }))).json(),
    ticket,
  );
  for (const path of ["../file", "https://internal", null])
    assert.equal((await post(send({ ...ticket, path }))).status, 502);
});
test("only transient reads retry once", async () => {
  for (const status of [401, 403, 429, 503]) {
    let count = 0;
    const send = async () => {
      count++;
      return new Response("sensitive", { status });
    };
    const result = await relayMedia(new Request(url), undefined, env, send);
    assert.equal(count, status === 503 ? 2 : 1);
    assert.doesNotMatch(await result.text(), /sensitive/);
    await post(send);
    assert.equal(count, status === 503 ? 3 : 2);
  }
});
test("failed storage upload rejects", async () => {
  const storage = createStore({
    STORAGE_PROVIDER: "s3",
    AWS_REGION: "us-east-1",
    S3_BUCKET: "fixture",
  });
  storage.client.send = async () => {
    throw Error("upload failed");
  };
  await assert.rejects(
    storage.upload("clipnest/fixture", Readable.from(["abcd"]), 4),
    /upload failed/,
  );
});

test("Instagram inspection keeps silent formats with unknown duration", async () => {
  const body = JSON.stringify({
    title: "Sample", author: "Creator", duration: null,
    rows: [{mode: "v:dash-111v", height: 840, silent: true, bytes: null}],
  });
  const inspect = (source) => relayMedia(
    new Request(url, {method:"POST"}),
    JSON.stringify({action:"inspect", url:source}), env,
    async () => new Response(body, {headers:{
      "Content-Type":"application/json", "Content-Length":String(body.length),
    }}),
  );
  const result = await inspect("https://www.instagram.com/reel/abcde/");
  assert.equal((await result.json()).rows[0].silent, true);
  assert.equal((await inspect("https://www.youtube.com/watch?v=abcdefghijk")).status, 502);
});
