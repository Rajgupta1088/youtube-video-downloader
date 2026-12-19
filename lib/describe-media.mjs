const positive = (n) => (Number.isFinite(n) && n > 0 ? n : null);
const text = (s) => (typeof s === "string" ? s.trim().slice(0, 200) : "");
export function describeMedia(data, merge) {
  const info = data?.entries?.[0] ?? data;
  if (!info || info.is_live || info.duration > 3600) return null;
  const formats = (info.formats || []).filter(
    (f) =>
      !f.has_drm &&
      /^[a-zA-Z0-9_-]{1,60}$/.test(f.format_id) &&
      f.url &&
      !f.url.startsWith("data:"),
  );
  const audio = formats.filter(
    (f) => f.vcodec === "none" && f.acodec && f.acodec !== "none",
  );
  const track = audio.filter((f) => f.ext === "m4a").at(-1) || audio.at(-1);
  const byHeight = new Map();
  for (const f of formats) {
    if (f.vcodec === "none" || f.ext !== "mp4") continue;
    const height = positive(f.height);
    const label = height ? height + "p" : text(f.format_id).toUpperCase();
    const extra = f.acodec === "none" && merge ? track : null;
    const silent = f.acodec === "none" && !extra;
    const old = byHeight.get(label);
    if (old && !old.silent && silent) continue;
    const size = positive(f.filesize) || positive(f.filesize_approx);
    const other = extra
      ? positive(extra.filesize) || positive(extra.filesize_approx)
      : 0;
    const bytes = size && other !== null ? Math.round(size + other) : null;
    const mode = "v:" + f.format_id + (extra ? "+" + extra.format_id : "");
    byHeight.set(label, {
      mode,
      label,
      height,
      silent,
      bytes,
      exact: !!(f.filesize && !extra && f.protocol === "https"),
    });
  }
  const rows = [...byHeight.values()]
    .sort((a, b) => (b.height || 0) - (a.height || 0))
    .slice(0, 18);
  const duration = positive(info.duration);
  if (merge && (track || formats.some((f) => f.acodec && f.acodec !== "none")))
    rows.push({
      mode: "mp3",
      label: "192 kbps",
      bytes: duration ? Math.round(duration * 24000) : null,
      exact: false,
      silent: false,
      height: null,
    });
  return {
    title: text(info.title),
    author: text(info.uploader) || text(info.channel),
    duration,
    rows,
  };
}
export const isVariant = (mode) =>
  typeof mode === "string" &&
  /^v:[a-zA-Z0-9_-]{1,60}(?:\+[a-zA-Z0-9_-]{1,60})?$/.test(mode);
