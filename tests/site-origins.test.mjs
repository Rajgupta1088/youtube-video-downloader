import test from "node:test";
import assert from "node:assert/strict";
import { matchesSite, isHosted, production } from "../lib/site-origins.mjs";

test("production domains and configured local server require matching hosts", () => {
  const local = "http://127.0.0.1:3200";
  for (const origin of [production, "https://www.youtubevideodownload.store", local])
    assert.equal(matchesSite(origin, new URL(origin).host, local), true);
  assert.equal(isHosted(local), false);
  assert.equal(matchesSite(production, "127.0.0.1:3200", local), false);
  for (const origin of [null, "null", "http://youtubevideodownload.store",
    production + ".example.org", "https://www.youtubevideodownload.store"])
    assert.equal(matchesSite(origin, "youtubevideodownload.store", local), false);
});

test("desktop aliases require local configuration and matching host and port", () => {
  const ip = "http://127.0.0.1:3200";
  const name = "http://localhost:3200";
  assert.equal(matchesSite(name, "localhost:3200", ip), true);
  assert.equal(matchesSite(ip, "127.0.0.1:3200", name), true);
  assert.equal(matchesSite(name, "127.0.0.1:3200", ip), false);
  assert.equal(matchesSite(name, "localhost:3200", production), false);
  assert.equal(matchesSite("http://localhost:3000", "localhost:3000", ip), false);
});
