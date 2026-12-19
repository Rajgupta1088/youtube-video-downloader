import test from "node:test";
import assert from "node:assert/strict";
import { describeMedia, isVariant } from "../lib/describe-media.mjs";
import { formatArgs } from "../lib/media-link.mjs";
test("recordings up to one hour are supported", () => {
  for (const duration of [2049, 3600])
    assert.equal(describeMedia({ duration }, true).duration, duration);
  assert.equal(describeMedia({ duration: 3601 }, true), null);
});
const basic = {
  url: "https://media.invalid/private",
  protocol: "https",
  vcodec: "avc",
  acodec: "aac",
  ext: "mp4",
  height: 360,
  filesize: 1000,
  format_id: "18",
};
test("public metadata omits stream URLs and distinguishes exact and estimated bytes", () => {
  const value = describeMedia(
    {
      duration: 10,
      formats: [
        basic,
        { ...basic, height: 720, format_id: "22", acodec: "none" },
        {
          ...basic,
          format_id: "140",
          vcodec: "none",
          ext: "m4a",
          filesize: 100,
        },
      ],
    },
    true,
  );
  assert.deepEqual(
    value.rows.map((f) => [f.mode, f.bytes, f.exact]),
    [
      ["v:22+140", 1100, false],
      ["v:18", 1000, true],
      ["mp3", 240000, false],
    ],
  );
  assert.ok(!JSON.stringify(value).includes("media.invalid"));
  assert.equal(formatArgs(value.rows[0].mode, true)[1], "22+140");
});
test("skip DRM, reject live media, preserve unknown size and silent video", () => {
  assert.equal(describeMedia({ is_live: true }, true), null);
  const rows = describeMedia(
    {
      formats: [
        { ...basic, has_drm: true },
        {
          ...basic,
          format_id: "hd",
          height: null,
          filesize: null,
          acodec: "none",
        },
      ],
    },
    true,
  ).rows;
  assert.equal(rows.length, 1);
  assert.ok(rows[0].silent);
  assert.equal(rows[0].bytes, null);
});
test("no arbitrary format selectors", () => {
  for (const m of ["v:1/2", "v:1,2", "v:12[height=2]", "v:1+2+3", null])
    assert.equal(isVariant(m), false);
});
