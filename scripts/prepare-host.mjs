import { installTools } from "./install-downloader.mjs";
if (process.platform === "linux") {
  await installTools("download-tools").catch((error) =>
    console.warn("Build-time downloader setup failed", error.message),
  );
}
