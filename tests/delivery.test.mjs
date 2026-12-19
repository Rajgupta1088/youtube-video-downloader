import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { deliver, rangeOf, setting } from "../lib/delivery.mjs";
const run = (range, method = "GET") =>
  deliver(
    new Request("https://example.org", {
      method,
      headers: range === null ? {} : { range },
    }),
    "movie.mp4",
    6,
    true,
    (a, b) =>
      Readable.from([Buffer.from("abcdef".slice(a, b + 1))], {
        objectMode: false,
      }),
  );
test("stream, seek, resume, suffix and HEAD", async () => {
  for (const [range, body] of [
    [null, "abcdef"],
    ["bytes=2-4", "cde"],
    ["bytes=-2", "ef"],
    ["bytes=3-", "def"],
    ["bytes=0-100", "abcdef"],
  ]) {
    const r = await run(range);
    assert.equal(r.status, range ? 206 : 200);
    assert.equal(r.headers.get("content-length"), String(body.length));
    assert.equal(await r.text(), body);
  }
  const h = await run("bytes=2-4", "HEAD");
  assert.equal(h.headers.get("content-range"), "bytes 2-4/6");
  assert.equal(h.body, null);
});
test("reject malformed ranges, config and traversal", async () => {
  for (const range of [
    "bytes=6-",
    "bytes=3-2",
    "bytes=-0",
    "bytes=-",
    "bytes=1-2,4-5",
    "",
  ]) {
    assert.equal(rangeOf(range, 6), null);
    const r = await run(range);
    assert.equal(r.status, 416);
    assert.equal(r.headers.get("content-range"), "bytes */6");
  }
  assert.throws(() => setting("INVALID_TEST_SETTING", 0, 10));
  assert.equal(
    (await deliver(null, "../x.mp4", 2, false, assert.fail)).status,
    410,
  );
});
test("a cancelled reader closes its source", async () => {
  const stream = new Readable({ read() {} });
  const res = await deliver(
    new Request("https://example.org"),
    "x.mp4",
    6,
    true,
    () => stream,
  );
  await res.body.cancel();
  assert.ok(stream.destroyed);
});
