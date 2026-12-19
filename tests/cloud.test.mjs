import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createStore } from "../lib/objects.mjs";
import { validate } from "../lib/config.mjs";
import { permitted } from "../lib/permission.mjs";
import { remoteMedia } from "../lib/direct.mjs";

test("local SDK contract with mocked S3 requests, ranged GET and offline signing", async () => {
  const store = createStore({
    STORAGE_PROVIDER: "r2",
    R2_ENDPOINT: "https://objects.invalid",
    R2_BUCKET_NAME: "fixture",
    R2_SECRET_ACCESS_KEY: "fixture",
    R2_ACCESS_KEY_ID: "fixture",
  });
  let size = 0;
  store.client.send = async (command) => {
    const input = command.input;
    assert.equal(input.Bucket, "fixture");
    switch (command.constructor.name) {
      case "PutObjectCommand":
        assert.equal(input.ACL, undefined);
        for await (const chunk of input.Body) size += chunk.length;
        return {};
      case "HeadObjectCommand":
        return { ContentLength: size };
      case "GetObjectCommand":
        assert.equal(input.Range, "bytes=1-2");
        return {
          ContentLength: 2,
          ContentRange: "bytes 1-2/4",
          Body: Readable.from(["bc"]),
        };
      case "DeleteObjectCommand":
        size = 0;
        return {};
      default:
        assert.fail();
    }
  };
  const k = "clipnest/fixture";
  await store.upload(k, Readable.from(["abcd"]), 4);
  assert.equal((await store.getMetadata(k)).size, 4);
  const stream = await store.getRange(k, 1, 2);
  assert.deepEqual(await stream.toArray(), ["bc"]);
  const url = new URL(await store.getSignedUrl(k, 30, "clip.mp4"));
  assert.equal(url.hostname, "objects.invalid");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "30");
  assert.ok(url.searchParams.has("X-Amz-Signature"));
  await store.delete(k);
  assert.equal(size, 0);
});
test("allowlist scopes and invalid settings fail closed", async () => {
  const env = { AUTHORIZED_MEDIA_IDS: "YouTube:abcdefghijk" };
  assert.equal(permitted("YouTube", "abcdefghijk", env), true);
  assert.equal(permitted("Instagram", "abcdefghijk", env), false);
  assert.equal(permitted("YouTube", "12345678901", env), false);
  assert.throws(() => validate({ PROCESSOR_ONLY: "1" }));
  assert.throws(() => validate({ HMAC_SECRET: "bad" }));
  for (const raw of [
    "https://127.0.0.1/a.mp4",
    "http://localhost/a.mp4",
    "https://foo.invalid/a.mp4",
    "https://evil.invalid@foo.invalid/a.mp4",
  ])
    await assert.rejects(remoteMedia(raw));
});
