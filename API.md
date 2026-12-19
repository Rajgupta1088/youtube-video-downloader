# Clipnest API

Use the exact SITE_URL. Studio calls use the HttpOnly clip cookie. Send same-origin multipart FormData with X-Clip set to 1 and a Content-Length on every Studio POST. POST /api/session first and retain the cookie. A session for a different owner cannot query another owner's job. Existing paths remain canonical.

| Route | Contract |
| --- | --- |
| POST /api/media/inspect | JSON with url and rights set to true. Requires the session, Origin and X-Clip. For an approved HTTPS host it checks HEAD and returns metadata, original format, capabilities and any permitted delivery paths. Unknown or restricted social URLs require an export. Query strings are excluded here. |
| GET or HEAD /api/media/proxy?id=… | Two-minute session-bound token for range-capable approved hosts. No redirect following. |
| POST /api/jobs | Fields rights=yes, tool, ext, a and optional b or source. Use tool=original for a permitted video upload. Optional approved-source jobs accept mode and url when enabled. Returns id, and reused for an existing job. |
| GET /api/job?id=… | Status, tool, requested or output format, bytes as size, expiry, error, progress and owner file path when available. Progress null means indeterminate. Poll every two seconds while pending. |
| GET /api/history | Last 30 nonexpired jobs for this owner. |
| POST /api/cancel?id=… | Cancel or expire the owner's job. Active uploads may finish before cleanup. |
| GET or HEAD /api/file?id=… and /api/preview?id=… | Owner-only file and video playback. Name is reduced to safe characters. |
| POST /api/link?id=… | Issue or replace the one share link for a ready job. Returns path, name, size and expires in milliseconds. |
| POST /api/unlink?id=… | Remove that job's active share without deleting the file. |
| GET or HEAD /api/download and /api/play | Use the issued query verbatim. Only switch the pathname for inline playback. Full 200, single byte range 206, malformed or unsatisfiable 416, invalid or expired 410, throttled 429. No multipart ranges. |
| DELETE /api/download | Legacy ticket only. Send the full download path and the separate creator-only X-Revoke proof. Returns 204 or 404. |
| GET /api/health and /api/health/workers | Dependency and queue checks. Stale heartbeat or missing services yields 503. No upstream media requests. |

## Compatibility

POST /api/youtube-mp4 accepts the original JSON (url, action=inspect or mode, optional delivery=link) and legacy ID body. Operator approval is mandatory before extraction. The older error contract includes plain text errors and some 200 inspection responses with notice, failures and no rows. Check rows before offering a download. The background client uses the X-Background-Jobs signal on hosted inspections. GET /api/stream/[id] requires explicit permission for provider redirects. /api/share requires the paired signing key and user confirmation.

Use HTTP status and Retry-After where present. New inspection responses use code fields. Existing Studio errors use error. Polling replaces the need for a persistent events connection on the current hosting setup.
