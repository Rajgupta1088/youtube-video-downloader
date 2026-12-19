# Security boundaries

Only process media the user owns or is expressly permitted to save. Provider approval and user confirmation are separate. An operator may register individual licensed items using AUTHORIZED_MEDIA_IDS with comma-separated exact Site:ID pairs. This is permission to make the item available to every visitor. Never register private items. Leave it empty for exports and approved direct sources only. The YouTube Data API does not supply general MP4 links. ALLOW_SOURCE_REDIRECT requires separate documented permission to disclose the delivery URL. No bypass of authentication, DRM, paywalls, verification or throttling is implemented.

MEDIA_HOSTS must contain exact, controlled public video hosts. DIRECT_DELIVERY_HOSTS is an additional subset for authorized public direct links. Do not include shared upload domains. Direct requests pin a public IPv4 address, require HTTPS and reject redirects. Restrict processor egress at the network layer too. Third-party extractor internals cannot be treated as a network sandbox.

Use independent random secrets, minimum 32 characters. Keep private keys and .env out of images. Strip client-sent X-Real-IP before enabling TRUST_PROXY. Set TLS, proxy limits, request timeouts and access logs without query strings. Use perimeter throttling across replicas in addition to in-process delivery controls. Do not log request bodies, cookies, authorization headers or issued links. Isolate Redis and database traffic. The processing service must have no external network. Keep ffmpeg, ffprobe and the downloader runtime patched.

Treat every share URL as a bearer credential. Send the URL only to intended recipients. A job owner can revoke the share or cancel the file. Keep the desktop revoke proof private. An ongoing transfer cannot be recalled. Never rely on filenames, client paths or progress values to authorize a request.

Report suspected disclosure privately. Disable sharing, invalidate affected links, rotate relevant secrets and check redacted access logs. Review storage ownership and perform restore tests before resuming service.
