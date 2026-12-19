import assert from "node:assert/strict";
import test from "node:test";
import { mediaLink, formatArgs } from "../lib/media-link.mjs";
test("single links strip tracking and playlists", () => {
  for (const url of [
    "https://youtu.be/LC2yoSCQpZI?si=x",
    "https://www.youtube.com/watch?v=LC2yoSCQpZI&list=RD",
    "https://youtube.com/shorts/LC2yoSCQpZI",
  ])
    assert.equal(
      mediaLink(url).url,
      "https://www.youtube.com/watch?v=LC2yoSCQpZI",
    );
  assert.equal(
    mediaLink("https://instagram.com/reels/abcd123/?igsh=x").url,
    "https://www.instagram.com/reel/abcd123/",
  );
  assert.equal(
    mediaLink("https://m.facebook.com/watch/?v=12345678").site,
    "Facebook",
  );
  assert.equal(
    mediaLink("https://www.facebook.com/share/r/Abcde/").short,
    true,
  );
  assert.equal(
    mediaLink("https://www.tiktok.com/@creator/video/12345678").id,
    "12345678",
  );
  assert.equal(mediaLink("https://vm.tiktok.com/ABCDe/").site, "TikTok");
});
test("reject unsupported origins and non-video inputs", () => {
  for (const s of [
    "http://youtu.be/LC2yoSCQpZI",
    "https://youtu.be:8080/LC2yoSCQpZI",
    "https://test@youtu.be/LC2yoSCQpZI",
    "https://instagram.com.evil.example/p/validid",
    "https://youtube.com/playlist?list=sample",
    "https://127.0.0.1/watch?v=LC2yoSCQpZI",
    "https://instagram.com/username",
    null,
  ])
    assert.equal(mediaLink(s), null);
});
test("quality selectors never substitute 720p for 4K", () => {
  for (const m of ["1080", "2160"])
    for (const merge of [true, false])
      assert.ok(formatArgs(m, merge)[1].includes("[height=" + m + "]"));
  assert.ok(formatArgs("mp3", true).includes("192K"));
  assert.throws(() => formatArgs("--exec", true));
});
