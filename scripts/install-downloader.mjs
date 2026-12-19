import JSZip from "jszip";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { mkdir, writeFile, copyFile, chmod } from "node:fs/promises";

export async function installTools(directory) {
  if (process.arch !== "x64") throw Error("Downloader requires Linux x64");
  const response = await fetch(
    "https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_linux.zip",
    { signal: AbortSignal.timeout(90000) },
  );
  if (!response.ok)
    throw Error("Download tool installation failed: " + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (
    createHash("sha256").update(bytes).digest("hex") !==
    "37490532c844b62736f0625b355ef7af7f9006ffc7a7fcb51a4a0edd07294367"
  )
    throw Error("Invalid downloader checksum");
  await mkdir(directory, { recursive: true });
  const archive = await JSZip.loadAsync(bytes);
  for (const entry of Object.values(archive.files)) {
    if (entry.dir) continue;
    if (entry.name !== "yt-dlp_linux" && !entry.name.startsWith("_internal/"))
      throw Error("Unexpected runtime asset");
    const file = join(
      directory,
      entry.name === "yt-dlp_linux" ? "yt-dlp" : entry.name,
    );
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, await entry.async("nodebuffer"));
  }
  await chmod(directory + "/yt-dlp", 0o755);
  await copyFile(
    "node_modules/@ffmpeg-installer/linux-x64/ffmpeg",
    directory + "/ffmpeg",
  )
    .then(() => chmod(directory + "/ffmpeg", 0o755))
    .catch(() => console.warn("Only pre-merged MP4 formats available"));
}
