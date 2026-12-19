export default async function config(phase) {
  if (phase === "phase-production-build" && process.platform === "linux") {
    const { installTools } = await import("./scripts/install-downloader.mjs");
    await installTools("download-tools");
  }
  return {
    outputFileTracingIncludes: {
      "/api/youtube-mp4": [
        "./download-tools/*",
        "./node_modules/@ffmpeg-installer/linux-x64/ffmpeg",
      ],
    },
    serverExternalPackages: [
      "bullmq",
      "ioredis",
      "@prisma/client",
      "@aws-sdk/client-s3",
    ],
    poweredByHeader: false,
    experimental: { cpus: 3 },
    async headers() {
      return [
        {
          source: "/:path*",
          headers: Object.entries({
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy":
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://i.ytimg.com; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
          }).map(([key, value]) => ({ key, value })),
        },
      ];
    },
  };
}
