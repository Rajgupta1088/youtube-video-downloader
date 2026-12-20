import { open, unlink } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

import { mediaLink } from "../lib/media-link.mjs";

async function check(input, output = "download-" + Date.now() + ".mp4") {
  if (!/^https?:\/\//i.test(input ?? "")) {
    throw Error('Usage: node scripts/check-download.mjs "DIRECT_URL" [output.mp4]');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300000);
  let file;
  try {
    const link = mediaLink(input);
    if (link?.site === "YouTube") {
      const origin = new URL(process.env.SITE_URL || "http://127.0.0.1:3000").origin;
      const response = await fetch(origin + "/api/youtube-mp4", {
        method: "POST",
        headers: { Origin: origin, "Content-Type": "application/json" },
        body: JSON.stringify({ url: link.url, mode: "progressive", delivery: "link" }),
        signal: controller.signal,
      });
      if (!response.ok) throw Error("Backend HTTP " + response.status + " " + (await response.text()).slice(0, 200));
      const ticket = await response.json();
      if (!ticket.path?.startsWith("/api/download?") || !ticket.path.includes("&sign="))
        throw Error("Missing signed download path");
      input = origin + ticket.path;
      console.log("Expires", new Date(ticket.expires).toISOString(), input);
    }
    const res = await fetch(input, { signal: controller.signal });
    console.log("HTTP", res.status, new URL(res.url).host, res.headers.get("content-type"));
    if (res.status !== 200) throw Error("Expected HTTP 200 for a full download");
    if (/^text\/html/i.test(res.headers.get("content-type") || ""))
      throw Error("Received an HTML page. Supply a direct MP4 download URL.");
    file = await open(output, "wx");
    let bytes = 0;
    let header = Buffer.alloc(0);
    await pipeline(res.body, async function* (chunks) {
      for await (const chunk of chunks) {
        bytes += chunk.length;
        if (header.length < 12) {
          header = Buffer.concat([header, chunk.subarray(0, 12 - header.length)]);
          if (header.length >= 12 && header.toString("ascii", 4, 8) !== "ftyp")
            throw Error("Missing MP4 ftyp header");
        }
        yield chunk;
      }
    }, file.createWriteStream());
    if (bytes <= 12 || header.readUInt32BE() > bytes) throw Error("Incomplete MP4 header");
    await file.close();
    console.log("PASS", bytes, "bytes saved to", output);
  } catch (error) {
    if (file) {
      await file.close();
      await unlink(output);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

check(process.argv[2] || process.env.DOWNLOAD_URL, process.argv[3]).catch(error => {
  console.error("FAIL", error.code || error.cause?.code || error.message);
  process.exitCode = 1;
});
