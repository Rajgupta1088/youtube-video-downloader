export const production = "https://youtubevideodownload.store";
const desktopOrigins = new Set(["http://127.0.0.1:3200", "http://localhost:3200"]);
const origins = new Set([production, "https://www.youtubevideodownload.store"]);

export function isHosted(origin) {
  return origins.has(origin);
}

export function matchesSite(origin, host, configured) {
  if (!origin || !host) return false;
  const local = desktopOrigins.has(configured) && desktopOrigins.has(origin);
  if (!local && !isHosted(origin) && origin !== configured) return false;
  return new URL(origin).host === host;
}
