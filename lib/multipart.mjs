import { randomBytes } from "node:crypto";
import { inputPart } from "./objects.mjs";
import { limit } from "./catalog.mjs";

// Waitress enforces a known request length. Stream binary parts without forming Blobs.
export async function mediaBody(id, fields) {
  const boundary = "clip-" + randomBytes(24).toString("hex");
  const entries = [];
  let total = 0;
  for (const [key, value] of Object.entries(fields)) {
    if (
      !/^[a-z]+$/.test(key) ||
      typeof value !== "string" ||
      value.length > 80 ||
      /[\r\n]/.test(value)
    )
      throw Error("Invalid processing option");
    entries.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  for (const name of fields.merge ? ["a", "b"] : ["a"]) {
    const part = await inputPart(id, name);
    total += part.size;
    if (total > limit) throw Error("File too large");
    entries.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      part,
      Buffer.from("\r\n"),
    );
  }
  entries.push(Buffer.from("--" + boundary + "--\r\n"));
  async function* stream() {
    for (const entry of entries) {
      if (Buffer.isBuffer(entry)) yield entry;
      else yield* await entry.open();
    }
  }
  return {
    headers: {
      "Content-Type": "multipart/form-data; boundary=" + boundary,
      "Content-Length": String(
        entries.reduce((n, e) => n + (e.size ?? e.length), 0),
      ),
    },
    body: stream(),
  };
}
