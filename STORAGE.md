# Private storage

Studio and approved-source workers use lib/objects.mjs. Both web and worker must use the same configuration and time source. Objects use the existing clipnest/<job UUID>a, b and out naming scheme. Input and output size checks run before issue. Local uploads use a staging file and rename. The standalone legacy publisher uses a separate temporary directory on the issuing node and a 512 MiB quota check.

* local uses TEMP_STORAGE_PATH (default .local). Share the volume across the web and worker. Keep it outside public. A machine-local disk does not support routing downloads across arbitrary replicas.
* s3 uses AWS_REGION, AWS_S3_BUCKET or S3_BUCKET, optional HTTPS S3_ENDPOINT and the SDK credential chain.
* r2 uses R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_ACCOUNT_ID or R2_ENDPOINT. Region is auto.

Keep public access off. Restrict GetObject, PutObject and DeleteObject to one installation's prefix. Use a dedicated bucket. Grant ListBucket on that prefix only if enabling SWEEP_ORPHANS. Never point two unrelated databases at a shared prefix. Configure incomplete multipart cleanup and a lifecycle fallback longer than the maximum retention and recovery period. Test with a disposable private bucket before rollout.

The default application path verifies the link for every range. CLOUD_REDIRECT=1 allows ordinary full downloads to redirect to a provider URL for at most 60 seconds or the job lifetime remaining. That provider capability remains usable until its own expiry after revocation. Leave redirects off for immediate revocation. Playback and ranges stay on the application path. Never log redirect query strings.

Redis holds a digest, expiry and generated name for one active link per job. DOWNLOAD_LINK_TTL_SECONDS defaults to 3600 and cannot exceed 86400. Studio expiry is capped by job retention. HMAC_SECRET signs Studio links with domain separation and falls back to MEDIA_SECRET for upgrade compatibility. Rotation invalidates outstanding Studio links. Legacy ticket folders have a private per-file random key and a distinct revoke capability.

Real R2/S3 write, ACL, range, lifecycle and redirect verification is BLOCKED without a private test bucket and credentials. Offline SDK tests exercise command construction and signing only.
