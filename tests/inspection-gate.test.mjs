import test from "node:test";
import assert from "node:assert/strict";
import { createInspectionGate } from "../lib/inspection-gate.mjs";

test("remote formats are reusable for 90 seconds, including background job support", async () => {
  let time = 0;
  const gate = createInspectionGate(() => time);
  const signal = new AbortController().signal;
  const data = { rows: [{ mode: "720" }], listed: [] };
  const run = () => Response.json(data, { headers: {
    "X-Media-Processor": "render", "X-Background-Jobs": "1",
  } });
  await gate("a", run, signal, true);
  const hit = await gate("a", assert.fail, signal, true);
  assert.deepEqual(await hit.json(), data);
  assert.equal(hit.headers.get("X-Background-Jobs"), "1");
  time = 6000;
  assert.equal(await (await gate("a", () => new Response("diagnostics"), signal)).text(), "diagnostics");
  time = 90000;
  assert.equal(await (await gate("a", () => new Response("fresh"), signal, true)).text(), "fresh");
});

test("a short processor throttle does not become a minute-long lockout", async () => {
  let time = 0;
  const gate = createInspectionGate(() => time);
  const signal = new AbortController().signal;
  const first = await gate("a", () => new Response("Busy", {
    status: 429, headers: { "Retry-After": "5" },
  }), signal);
  assert.equal(first.headers.get("retry-after"), "5");
  time = 2000;
  assert.equal((await gate("b", assert.fail, signal)).headers.get("retry-after"), "3");
  time = 5000;
  assert.equal((await gate("a", () => Response.json({ rows: [1] }), signal)).status, 200);
});

test("concurrent and rapid inspections never start another provider", async () => {
  let time = 0;
  const gate = createInspectionGate(() => time);
  const signal = new AbortController().signal;
  const ok = () => Response.json({ rows: [1] });
  const first = gate("a", ok, signal);
  assert.equal((await gate("a", assert.fail, signal)).status, 429);
  assert.equal((await first).status, 200);
  assert.equal((await gate("b", assert.fail, signal)).headers.get("retry-after"), "5");
  time = 5000;
  assert.equal((await gate("b", ok, signal)).status, 200);
});

for (const [reason, seconds] of [["VERIFICATION", 15], ["RATE_LIMITED", 60]]) {
  test("replays " + reason + " until expiry", async () => {
    let time = 0;
    const gate = createInspectionGate(() => time);
    const signal = new AbortController().signal;
    const data = { notice: "unavailable", failures: { provider: reason } };
    const first = await gate("a", () => Response.json(data), signal);
    assert.deepEqual(await first.json(), data);
    time = 6000;
    const repeat = await gate("a", assert.fail, signal);
    assert.deepEqual(await repeat.json(), data);
    assert.equal(+repeat.headers.get("retry-after"), seconds - 6);
    if (seconds === 60) assert.equal((await gate("b", assert.fail, signal)).status, 429);
    time = seconds * 1000;
    assert.equal((await gate("a", () => Response.json({}), signal)).status, 200);
  });
}
