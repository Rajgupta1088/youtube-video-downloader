import { installTools } from "./install-downloader.mjs";
if (process.env.RENDER_FREE_MODE !== "1" && process.platform === "linux") {
  await installTools("download-tools").catch((error) =>
    console.warn("Build-time downloader setup failed", error.message),
  );
}
