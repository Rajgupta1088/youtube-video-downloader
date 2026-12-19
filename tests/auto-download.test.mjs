import test from "node:test";
import assert from "node:assert/strict";
import { downloadCandidates } from "../lib/auto-download.mjs";

test("choose an MP4 with sound that fits and retain smaller alternatives", () => {
  const row = (height, bytes) => ({ height, bytes, mode: "v:" + height });
  const rows = [
    row(360, null), row(720, 166425772), row(480, 111953185),
    row(1080, 1000), { ...row(240, 100), silent: true }, { mode: "mp3" },
  ];
  assert.deepEqual(downloadCandidates(rows), [rows[2], rows[0]]);
  assert.deepEqual(downloadCandidates([row(720, 134217728)]), [row(720, 134217728)]);
});
