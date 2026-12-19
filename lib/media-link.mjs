import { isVariant } from "./describe-media.mjs";
export const choices = ["720", "1080", "2160", "mp3"];

export function mediaLink(raw) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  let u;
  try {
    u = new URL(raw.trim().replaceAll("\\&", "&"));
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password || u.port)
    return null;
  const h = u.hostname.replace(/^(www|m)\./, "");
  const p = u.pathname.replace(/\/$/, "");
  const result = (site, id, url) => ({ site, id, url });
  if (["youtube.com", "music.youtube.com", "youtu.be"].includes(h)) {
    const id =
      h === "youtu.be"
        ? p.slice(1)
        : p === "/watch"
          ? u.searchParams.get("v")
          : p.match(/^\/(?:shorts|embed|live)\/([\w-]+)$/)?.[1];
    if (id && /^[\w-]{11}$/.test(id))
      return result("YouTube", id, "https://www.youtube.com/watch?v=" + id);
  }
  if (h === "instagram.com") {
    const m = p.match(/^\/(?:[\w.]+\/)?(reels?|p|tv)\/([\w-]{4,40})$/);
    if (m)
      return result(
        "Instagram",
        m[2],
        "https://www.instagram.com/" +
          (m[1] === "reels" ? "reel" : m[1]) +
          "/" +
          m[2] +
          "/",
      );
  }
  if (h === "facebook.com" || h === "fb.watch") {
    const id =
      p === "/watch" || p === "/video.php"
        ? u.searchParams.get("v")
        : p.match(/^\/(?:reel|[\w.-]+\/videos)\/(\d+)$/)?.[1];
    if (id && /^\d{5,25}$/.test(id))
      return result(
        "Facebook",
        id,
        p.startsWith("/reel/")
          ? "https://www.facebook.com/reel/" + id
          : "https://www.facebook.com/watch/?v=" + id,
      );
    const short =
      h === "fb.watch"
        ? p.match(/^\/([\w-]{5,40})$/)
        : p.match(/^\/share\/[rv]\/([\w-]{5,40})$/);
    if (short)
      return {
        ...result(
          "Facebook",
          short[1],
          "https://" + (h === "fb.watch" ? h : "www.facebook.com") + p + "/",
        ),
        short: true,
      };
  }
  if (h === "tiktok.com") {
    const m = p.match(/^\/@[\w.]{1,40}\/video\/(\d{5,25})$/);
    if (m) return result("TikTok", m[1], "https://www.tiktok.com" + p);
  }
  if (["vm.tiktok.com", "vt.tiktok.com", "tiktok.com"].includes(h)) {
    const m =
      h === "tiktok.com"
        ? p.match(/^\/t\/([\w-]{5,40})$/)
        : p.match(/^\/([\w-]{5,40})$/);
    if (m) return result("TikTok", m[1], "https://" + h + p + "/");
  }
  return null;
}
export function formatArgs(mode, merge) {
  if (isVariant(mode))
    return [
      "-f",
      mode.slice(2),
      "--merge-output-format",
      "mp4",
      "--remux-video",
      "mp4",
    ];
  if (!choices.includes(mode)) throw Error("Unsupported format");
  if (mode === "mp3") return ["-f", "ba/b"];
  const cap = mode === "720" ? "[height<=?720]" : "[height=" + mode + "]";
  const mux = "b[ext=mp4]" + cap;
  return [
    "-f",
    merge
      ? "bv[ext=mp4]" +
        cap +
        "+ba[ext=m4a]/" +
        mux +
        "/bv" +
        cap +
        "+ba/b" +
        cap +
        "/bv[ext=mp4]" +
        cap
      : mux,
    "--merge-output-format",
    "mp4",
    "--remux-video",
    "mp4",
  ];
}

export function audioArgs() {
  return [
    "-nostdin",
    "-loglevel",
    "error",
    "-threads",
    "1",
    "-protocol_whitelist",
    "file",
    "-i",
    "source.media",
    "-map",
    "0:a:0",
    "-vn",
    "-t",
    "1800",
    "-map_metadata",
    "-1",
    "-c:a",
    "libmp3lame",
    "-threads",
    "1",
    "-b:a",
    "192K",
    "clip.mp3",
  ];
}
