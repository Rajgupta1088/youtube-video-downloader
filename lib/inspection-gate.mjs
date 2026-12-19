import { retrySeconds } from "./failures.mjs";
export function createInspectionGate(now = Date.now) {
  const failed = new Map();
  let pending;
  let next = 0;
  let cooldown = 0;
  function replay(entry) {
    return new Response(entry.body, {
      status: entry.status,
      headers: {
        ...(entry.processor && { "X-Media-Processor": entry.processor }),
        "Content-Type": entry.type,
        "Cache-Control": "private,no-store",
        "Retry-After": String(Math.max(1, Math.ceil((entry.until - now()) / 1000))),
      },
    });
  }
  return async function inspect(key, run, signal) {
    const prior = failed.get(key);
    if (prior?.until > now()) return replay(prior);
    failed.delete(key);
    if (cooldown > now()) {
      return replay({
        body: "This server is waiting before checking more videos. Try again after the countdown.",
        type: "text/plain", status: 429, until: cooldown,
      });
    }
    if (pending || next > now()) {
      return replay({
        body: pending === key ? "Already checking this video." : "Please wait before checking formats again.",
        type: "text/plain", status: 429, until: Math.max(next, now() + 1000),
      });
    }
    pending = key;
    next = now() + 5000;
    try {
      const response = await run();
      if (signal.aborted) return response;
      const type = response.headers.get("content-type") || "text/plain";
      const body = await response.clone().text();
      const data = type.includes("application/json") ? JSON.parse(body) : null;
      if (response.ok && !data?.notice) return response;
      const limited = Object.values(data?.failures || {}).includes("RATE_LIMITED");
      const retry = retrySeconds(response.headers.get("retry-after"),now());
      const delay = Number.isFinite(retry) && retry > 0 ? retry * 1000
        : response.status === 429 ? 60000 : 15000;
      const entry = {
        body, type, status: response.status,
        processor: response.headers.get("X-Media-Processor"),
        until: now() + (limited ? Math.max(delay, 60000) : delay),
      };
      if (limited || response.status === 429) cooldown = entry.until;
      if (failed.size >= 80) failed.delete(failed.keys().next().value);
      failed.set(key, entry);
      return replay(entry);
    } finally {
      pending = undefined;
    }
  };
}
