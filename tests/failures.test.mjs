import test from "node:test";
import assert from "node:assert/strict";
import { classify, retrySeconds } from "../lib/failures.mjs";
test("distinguish provider limits from permission and runtime failures", () => {
  for (const [input, code] of [
    ["HTTP Error 429", "SOURCE_RATE_LIMITED"],
    ["HTTP Error 403", "SOURCE_UNAUTHORIZED"],
    ["timed out", "NETWORK_TIMEOUT"],
    ["ffmpeg", "FFMPEG_FAILED"],
    ["ENOSPC", "STORAGE_FAILED"],
    ["unknown", "INTERNAL_ERROR"],
  ])
    assert.equal(classify(input).code, code);
  assert.equal(retrySeconds("120"), 120);
  assert.equal(retrySeconds(new Date(80000).toUTCString(), 10000), 70);
});
