# Worker operations

Use Node 24, Redis with noeviction and persistence, the existing PostgreSQL migrations, and a private media service. Run npm run worker. The default queue is clipnest. Web and worker must agree on QUEUE_NAME. Use one database and storage namespace per installation.

Jobs move from queued to processing, uploading and ready. Failed and cancelled are terminal. Expired records are purged. The worker accepts a recovered processing or uploading job and uses the same object key. A conditional database update prevents a cancelled job becoming ready. Clients display states rather than fabricated percentages.

WORKER_CONCURRENCY defaults to 2, maximum 8. JOB_TIMEOUT_SECONDS defaults to 110 for the media request. FFmpeg has its own timeout. BullMQ uses two attempts with exponential delay for ordinary failures. Rejected inputs and rate limits stop immediately. A per-provider Redis lease serializes optional remote conversions. A cooldown conservatively honors a provider's Retry-After. Inspect 429 responses independently of network timeouts or authorization errors.

The worker streams multipart requests to Python. Python inspects with PyAV and streams verified results. Optional approved-source jobs use an authenticated persistent processor, a limited temporary file, and FFprobe before upload. They require QUEUE_SOURCE_JOBS=1, PROCESSOR_URL, PROCESSOR_SECRET and explicit approvals on both systems. Keep the processor private. The synchronous compatibility endpoint still requires long-lived compute.

The heartbeat and expired-job sweep run every 45 seconds. A missing heartbeat after 100 seconds makes health unavailable. Optional hourly orphan cleanup examines only application object names older than 48 hours, skips anything known to PostgreSQL or BullMQ and handles at most 100 deletions per run. Enable only on an isolated installation. SIGINT and SIGTERM close BullMQ before Redis and Prisma. Give the orchestrator a grace period longer than your job deadline.

If jobs stall, check /api/health/workers, queue name, worker logs, media connection, storage credentials, queue persistence and available disk. Check the job by owner before submitting again. Avoid deleting queue data during recovery.
