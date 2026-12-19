export function validDownloadPath(path) {
  return typeof path === "string" &&
    /^\/api\/download\?request=[a-f0-9]{48}(&expire_ts=\d{10}&title=[\w-]{1,60}\.(mp4|mp3)&sign=[a-f0-9]{64})?$/.test(path);
}
