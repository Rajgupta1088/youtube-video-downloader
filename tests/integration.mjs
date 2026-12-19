import assert from "node:assert/strict";
import { services } from "../lib/system.mjs";
const { db, redis, queue } = services();
const origin = process.env.SITE_URL;
if (!origin?.startsWith("http://127.0.0.1:"))
  throw Error("Local integration test only");
function client() {
  const cookies = new Map();
  return async (path, values, expected = 200) => {
    const headers = {
      Cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
    };
    const init = { headers };
    if (values) {
      init.method = "POST";
      init.body = new FormData();
      for (const [k, v] of Object.entries(values)) init.body.set(k, v);
      headers.Origin = origin;
      headers["X-Clip"] = "1";
    }
    const res = await fetch(origin + "/api/" + path, init);
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(";")[0].split("=");
      cookies.set(k, v);
    }
    assert.equal(res.status, expected, path + ": " + res.status);
    return res.json();
  };
}
const owner = client(),
  reader = client();
const email = "integration-" + Date.now() + "@example.invalid";
let key;
try {
  await owner("session", {});
  await reader("session", {});
  const health=await fetch(origin+"/api/health/workers");
  assert.equal(health.status,200);
  assert.equal((await health.json()).worker,"online");
  await owner("admin", undefined, 401);
  await owner("login", { token: process.env.ADMIN_TOKEN });
  const initial = await owner("admin");
  assert.equal(initial.role, "owner");
  assert.equal(initial.worker, true);
  assert(!JSON.stringify(initial).includes(process.env.ADMIN_TOKEN));
  const { token } = await owner("admin", { key: "invite", value: "viewer" });
  const updated = await owner("admin");
  key = updated.admins.find(
    (a) => !initial.admins.some((b) => b.id === a.id),
  )?.id;
  await reader("login", { token });
  const view = await reader("admin");
  assert.equal(view.role, "viewer");
  assert.equal(view.users, undefined);
  await reader("admin", { key: "maintenance", value: "on" }, 403);
  await owner("admin", { key: "revoke", value: key });
  await reader("admin", { key: "logout" });
  await reader("login", { token }, 403);
  const member = await owner("admin", { key: "member", value: email });
  await reader("account", { token: member.token });
  assert.equal((await reader("account")).email, email);
  const user = await db.user.findUnique({ where: { email } });
  await owner("admin", {
    key: "plan",
    slug: user.id,
    value: "premium",
    credits: "40",
  });
  assert.equal((await reader("account")).credits, 40);
  await owner("admin", { key: "block", slug: user.id, value: "on" });
  assert.equal((await reader("account")).email, undefined);
  const job = await owner("jobs", {
    tool: "original",
    rights: "yes",
    a: new Blob(["invalid"]),
  });
  let status;
  for (let i = 0; i < 30; i++) {
    status = (await owner("history")).find((j) => j.id === job.id)?.status;
    if (status === "failed") break;
    await new Promise((r) => setTimeout(r, 300));
  }
  assert.equal(status, "failed");
  await owner("cancel?id=" + job.id, {});
  assert.equal((await owner("history")).length, 0);
  const html = await (await fetch(origin + "/en/video-converter")).text();
  assert(
    html.includes('rel="canonical"') && html.includes("SoftwareApplication"),
  );
  const map = await (await fetch(origin + "/sitemap.xml")).text();
  assert(
    map.includes("/en/video-converter") &&
      !map.includes("/youtube-video-downloader"),
  );
  console.log("Role, member, Redis, failed job, cancellation, SEO passed");
} finally {
  if (key) await db.admin.deleteMany({ where: { id: key } });
  const user = await db.user.findUnique({ where: { email } });
  if (user) {
    await db.systemSetting.deleteMany({ where: { key: "member:" + user.id } });
    await db.subscription.deleteMany({ where: { userId: user.id } });
    await db.user.delete({ where: { id: user.id } });
  }
  await db.$disconnect();
  await queue.close();
  redis.disconnect();
}
