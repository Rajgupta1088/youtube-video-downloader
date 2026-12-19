/** @type {Array<[RegExp,string,number]>} */
const rules = [
  [/HTTP (?:Error )?429\b|too many requests/i, "SOURCE_RATE_LIMITED", 429],
  [
    /HTTP (?:Error )?40[13]\b|verification|\bbot\b|login required|sign.in/i,
    "SOURCE_UNAUTHORIZED",
    403,
  ],
  [/timeout|timed out|ETIMEDOUT|AbortError/i, "NETWORK_TIMEOUT", 504],
  [
    /unsupported format|format is not available|no video formats/i,
    "UNSUPPORTED_FORMAT",
    422,
  ],
  [/too large|file size|filesize/i, "FILE_TOO_LARGE", 413],
  [/invalid url/i, "INVALID_URL", 400],
  [/expired/i, "LINK_EXPIRED", 410],
  [/ffmpeg|postprocess/i, "FFMPEG_FAILED", 422],
  [/storage|ENOSPC/i, "STORAGE_FAILED", 507],
  [/unavailable|ENOTFOUND|ECONNRESET/i, "SOURCE_UNAVAILABLE", 503],
  [/processing/i, "PROCESSING_FAILED", 422],
];
export function classify(message) {
  const [, code, status] = rules.find(([pattern]) => pattern.test(message)) || [
    null,
    "INTERNAL_ERROR",
    500,
  ];
  return { code, status };
}
export function retrySeconds(value, now = Date.now()) {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const until = Date.parse(value);
  return Number.isFinite(until)
    ? Math.max(0, Math.ceil((until - now) / 1000))
    : 0;
}
