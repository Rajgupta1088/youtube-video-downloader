import test from "node:test";
import assert from "node:assert/strict";
import { downloadAllowed, permitted } from "../lib/permission.mjs";

test("YouTube downloads accept valid IDs without granting redirects or other providers", () => {
  const id = "7Iu4V0MNU8o";
  assert.equal(downloadAllowed("YouTube", id, {}), true);
  assert.equal(downloadAllowed("YouTube", "invalid", {}), false);
  assert.equal(downloadAllowed("Instagram", id, {}), false);
  assert.equal(permitted("YouTube", id, {}), false);
});
