export async function backgroundLink(
  url: string,
  mode: string,
  signal: AbortSignal,
  progress: (state: string) => void,
) {
  const post = (
    path: string,
    values: Record<string, string> = {},
    abort?: AbortSignal,
  ) => {
    const body = new FormData();
    for (const [key, value] of Object.entries(values)) body.set(key, value);
    return fetch("/api/" + path, {
      method: "POST",
      body,
      signal: abort,
      headers: { "X-Clip": "1" },
      redirect: "error",
    });
  };
  const created = await post("jobs", {
    tool: "approved-source",
    url,
    mode,
    rights: "yes",
  });
  if (!created.ok) return created;
  const { id, reused } = await created.json();
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Invalid job response.");
  const cancel = () => {
    if (!reused)
      void post("cancel?id=" + id)
        .then((r) => {
          if (!r.ok) throw Error();
        })
        .catch(() => progress("Check My files for the latest state."));
  };
  if (signal.aborted) cancel();
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const deadline = Date.now() + 12 * 60 * 1000;
    while (Date.now() < deadline) {
      signal.throwIfAborted();
      const res = await fetch("/api/job?id=" + id, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) return res;
      const job = await res.json();
      if (job.status === "ready" && job.path)
        return post("link?id=" + id, {}, signal);
      if (job.status === "failed")
        throw Error(job.error || "Processing failed.");
      if (job.status === "cancelled") throw Error("Job cancelled.");
      progress(job.status);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    throw Error("Still pending. Check My files for the result.");
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
