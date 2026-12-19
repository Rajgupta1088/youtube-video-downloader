# Same-origin browser API

All paths start with /api/. POST requests use multipart form data with an origin matching SITE_URL, X-Clip set to 1 and a content length. Obtain the HttpOnly clip cookie with POST session before other requests. The browser sends that cookie on subsequent requests. Raw links are not stored as job metadata.

| Method | Path | Input and response |
| --- | --- | --- |
| POST | session | Establish a guest session. Returns approved hosts, menu settings and optional sponsor text. |
| POST | jobs | Send rights=yes, tool, ext and file a. For original video import use tool=original with url or a. For an existing result pass source as its ID. Merge uses b as a second file. Additional numeric controls are start, end, speed, volume or width. Returns a job ID. |
| GET | history | Up to 30 recent jobs from this owner with status, expiry, byte counts and measured output data. |
| GET | file?id=…&name=… | Download a ready result with a sanitized filename. |
| GET | preview?id=… | Inline video response for supported containers. |
| GET | zip?id=…&id=… | Up to ten owned results with a 64 MiB combined cap. |
| POST | cancel?id=… | Invalidate and purge the caller's job. |
| POST | report | Provide message and type. Use copyright for copyright notices. |
| GET, POST | account | Read membership or provide token to sign in, logout=yes to end access. |
| POST | login | Provide staff token. Returns an HttpOnly staff cookie. |
| GET | admin?page=0 | Role-filtered metrics, queue, provider state and optional content and management records. Page size 20. |
| POST | admin | Submit key and relevant fields. See lib/operations.ts for the validated owner and editor action list. Use key=logout to invalidate a staff session. |

Job states are queued, processing, ready, failed and cancelled. Retry of transient worker errors is automatic once. Unsupported sources, bad formats and duplicate submissions are rejected. A failed job has an error field. HTTP errors return JSON with an error field. Common codes include 400 invalid, 401 session missing, 403 forbidden, 409 duplicate, 413 size limit, 422 unavailable media, 429 busy and 503 offline.

The processing service is private. Never publish its /process endpoint. It expects the internal X-Key header. No public developer API credentials or billing are issued.
