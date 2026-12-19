import test from "node:test";
import assert from "node:assert/strict";
import { nodeFormats, providerFailure, playerSummary } from "../lib/node-youtube.mjs";
test("player diagnostics count formats without leaking upstream fields", () => {
  assert.deepEqual(playerSummary({
    playabilityStatus: {status:"LOGIN_REQUIRED", reason:"private"},
    streamingData: {formats:[{url:"private"}], adaptiveFormats:[{},{}]},
  }), {playabilityStatus:"LOGIN_REQUIRED", streamingData:true, formats:1, adaptiveFormats:2});
  assert.deepEqual(playerSummary({playabilityStatus:{status:"unexpected detail"}}),
    {playabilityStatus:"UNKNOWN", streamingData:false, formats:0, adaptiveFormats:0});
});
test("provider errors expose only known codes", () => {
  for (const code of ["BOT_CHECK", "RATE_LIMITED", "EACCES"])
    assert.equal(providerFailure({ code }), code);
  assert.equal(providerFailure({code:"sensitive detail"}), "FAILED");
  assert.equal(providerFailure({name:"TimeoutError"}), "TIMEOUT");
});

const data = { duration: 204, formats: [
  { itag: 136, height: 720, bytes: 100, video: true },
  { itag: 140, bytes: 50, audio: true },
] };
test("separate YouTube tracks require a muxer and include audio size", () => {
  assert.equal(nodeFormats(data, false), null);
  const [row] = nodeFormats(data, true).rows;
  assert.equal(row.mode, "v:136+140");
  assert.equal(row.bytes, 150);
});
test("reject live, overlong and missing duration", () => {
  for (const change of [{is_live:true}, {duration:3601}, {duration:null}])
    assert.equal(nodeFormats({...data,...change}, true), null);
});
