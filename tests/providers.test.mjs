import test from "node:test";
import assert from "node:assert/strict";
import { parse, publicAddress, allowed, providers } from "../lib/providers.mjs";
import { detect, sites, tools } from "../lib/catalog.mjs";
test("Specific paths win over parent platforms", () => {
  for (const [host, expected] of Object.entries({
    "www.youtube.com/shorts/x": "YouTube Shorts",
    "youtu.be/foo": "YouTube",
    "www.facebook.com/reel/a": "Facebook Reels",
    "instagram.com/p/a": "Instagram Posts",
    "instagram.com/reels/1": "Instagram Reels",
    "x.com/a": "Twitter",
    "youtube.com.example.org/x": "Direct",
  }))
    assert.equal(detect(parse("https://" + host)), expected);
});
test("Reject credentials, plain HTTP, IP literals and custom ports", () => {
  for (const url of [
    "http://foo.com/a",
    "https://user@foo.com/a",
    "https://127.0.0.1/a",
    "file:///a",
    "https://foo.com:444/a",
    "https://foo.com\\@other.site/a",
  ])
    assert.throws(() => parse(url));
  for (const addr of [
    "0.0.0.0",
    "127.0.0.1",
    "10.1.1.1",
    "169.254.169.254",
    "192.168.1.1",
    "100.64.0.1",
    "::1",
    "::ffff:127.0.0.1",
  ])
    assert.equal(publicAddress(addr), false);
});
test("Only trusted video hosts and formats", () => {
  process.env.MEDIA_HOSTS = "files.example.com,youtube.com";
  assert.ok(allowed(parse("https://files.example.com/video.mp4?key=1")));
  for (const s of [
    "youtube.com/a.mp4",
    "files.example.com/a.html",
    "files.example.com.other.org/a.mp4",
  ])
    assert.equal(allowed(parse("https://" + s)), false);
});
test("Restricted providers cannot be enabled by configuration", async () => {
  assert.equal(providers.length, Object.keys(sites).length + 1);
  for (const adapter of providers.slice(0, -1)) {
    assert.equal(adapter.checkAvailability(null, true), false);
    assert.deepEqual(
      adapter.getAvailableFormats({ video: true, ext: "mp4" }),
      [],
    );
    await assert.rejects(adapter.processDownload({ video: true }, () => {}));
  }
  assert.equal(Object.keys(tools).length, 20);
});
