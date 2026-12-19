export const production = "https://youtubevideodownload.store";
const origins = new Set([production, "https://www.youtubevideodownload.store"]);

export function isHosted(origin) {
  return origins.has(origin);
}

export function matchesSite(origin, host, configured) {
  if (!origin || !host || (!isHosted(origin) && origin !== configured)) return false;
  return new URL(origin).host === host;
}
