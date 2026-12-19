export default {
  ...(process.env.CLIP_TEST_BUILD==="1" ? {distDir:".next-test"} : {}),
  outputFileTracingIncludes: {
    "/api/youtube-mp4": [
      "./download-tools/**/*",
      "./node_modules/@ffmpeg-installer/linux-x64/ffmpeg",
    ],
  },
  serverExternalPackages: [
    "youtubei.js",
    "bullmq",
    "ioredis",
    "@prisma/client",
    "@aws-sdk/client-s3",
  ],
  poweredByHeader: false,
  experimental: { cpus: 3 },
  async headers() {
    // Next.js webpack development bundles evaluate modules at runtime.
    const devEval = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
    return [
      {
        source: "/:path*",
        headers: Object.entries({
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy":
            "default-src 'self'; connect-src 'self' http://127.0.0.1:3200/api/youtube-mp4; script-src 'self' 'unsafe-inline'" + devEval + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://i.ytimg.com; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
          "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
        }).map(([key, value]) => ({ key, value })),
      },
    ];
  },
};
