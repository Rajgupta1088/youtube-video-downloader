import { createHash } from "node:crypto";
import { mkdir, writeFile, copyFile, chmod } from "node:fs/promises";

if (process.platform === "linux") {
  if (process.arch !== "x64") throw Error("Downloader requires Linux x64");
  const response = await fetch(
    "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_linux",
    { signal: AbortSignal.timeout(90000) },
  );
  if (!response.ok)
    throw Error("Download tool installation failed: " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (
    createHash("sha256").update(bytes).digest("hex") !==
    "57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a"
  )
    throw Error("Invalid downloader checksum");
  await mkdir(".next/server/download-tools", { recursive: true });
  await writeFile(".next/server/download-tools/yt-dlp", bytes);
  await copyFile(
    "node_modules/@ffmpeg-installer/linux-x64/ffmpeg",
    ".next/server/download-tools/ffmpeg",
  );
  for (const name of ["yt-dlp", "ffmpeg"])
    await chmod(".next/server/download-tools/" + name, 0o755);
}
