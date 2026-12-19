import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
test("signed file, invalid signature, metadata tampering, revocation and expiration", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ticket-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.TMPDIR = process.env.TEMP = process.env.TMP = dir;
  process.env.DOWNLOAD_LINK_TTL_SECONDS = "1";
  const { publish, serve, revoke } = await import("../lib/downloads.ts");
  const path = join(dir, "fixture");
  const make = async () => {
    await writeFile(path, "fixture");
    return (await publish(path, "fixture.mp4")).json();
  };
  const get = (p) => serve(new Request("https://example.test" + p));
  await assert.rejects(publish(path, "../bad.mp4"));
  const ticket = await make();
  assert.equal(await (await get(ticket.path)).text(), "fixture");
  assert.equal(
    (await get(ticket.path.replace("fixture", "other"))).status,
    410,
  );
  assert.equal((await get(ticket.path + "a")).status, 410);
  const id = new URL(ticket.path, "https://example.test").searchParams.get(
    "request",
  );
  assert.equal(await revoke(id, "0".repeat(64)), false);
  assert.equal(await revoke(id, ticket.revoke), true);
  assert.equal((await get(ticket.path)).status, 410);
  const next = await make();
  await new Promise((resolve) => setTimeout(resolve, 1100));
  assert.equal((await get(next.path)).status, 410);
});
