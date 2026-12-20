import { validOrigin, site } from "../../../lib/origin";
import { dashboard, update } from "../../../lib/operations";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import {
  services,
  hash,
  retention,
  storage,
  purge,
} from "../../../lib/system.mjs";
import { providers, parse } from "../../../lib/providers.mjs";
import { serveObject, available } from "../../../lib/objects.mjs";
import { tools, limit } from "../../../lib/catalog.mjs";
import JSZip from "jszip";
import { issue } from "../../../lib/job-links";
import { mediaLink,choices } from "../../../lib/media-link.mjs";
import { isVariant } from "../../../lib/describe-media.mjs";
import { downloadAllowed } from "../../../lib/permission.mjs";

const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status });
const cookie = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: site?.startsWith("https:"),
  path: "/",
};
const json = (data: unknown) =>
  NextResponse.json(data, { headers: { "Cache-Control": "private,no-store" } });
const file = (bytes: Buffer, name: string, preview = false) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Disposition":
        (preview ? "inline" : "attachment") + '; filename="' + name + '"',
      "Cache-Control": "private,no-store",
      "Content-Type": preview
        ? name.endsWith(".webm")
          ? "video/webm"
          : "video/mp4"
        : "application/octet-stream",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
async function handle(req: NextRequest) {
  const action = req.nextUrl.pathname.split("/").pop();
  const post = req.method === "POST";
  if (
    post &&
    (!validOrigin(req) || req.headers.get("x-clip") !== "1")
  )
    return fail("Invalid origin", 403);
  if (process.env.RENDER_FREE_MODE === "1" || !process.env.REDIS_URL || !process.env.DATABASE_URL) {
    if (action === "session") return json({ hosts: [], hidden: [] });
    if (action === "youtube") return json({ files: [] });
    return fail("This installation supports YouTube MP4 downloads only.", 503);
  }
  const { db, queue, redis } = services();
  const session = req.cookies.get("clip")?.value || "";
  const identity = hash(session);
  const adminKey = "admin:" + hash(req.cookies.get("staff")?.value || "");
  const memberId = session ? await redis.get("member:" + identity) : null;
  const member = memberId
    ? await db.user.findUnique({
        where: { id: memberId },
        include: { subscriptions: { take: 1, orderBy: { created: "desc" } } },
      })
    : null;
  if (member?.blocked) await redis.del("member:" + identity);
  const owner =
    member && !member.blocked ? hash("member:" + member.id) : identity;
  const ip =
    process.env.TRUST_PROXY === "1"
      ? req.headers.get("x-real-ip") || "unknown"
      : "local";
  const key =
    "rate:" +
    hash(ip) +
    ":" +
    (action === "login" ? "login" : post ? "post" : "read");
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60);
  if (count > (action === "login" ? 8 : post ? 60 : 600))
    return fail("Too many requests. Wait one minute.", 429);
  if (action === "session" && post) {
    const token = /^[a-f0-9-]{36}$/.test(session) ? session : randomUUID();
    const visitor = hash(token);
    await db.analytics.upsert({
      where: { visitor },
      create: { visitor },
      update: { lastSeen: new Date() },
    });
    const sponsor = await db.systemSetting.findUnique({
      where: { key: "sponsor" },
    });
    const hidden = await db.language.findMany({ where: { enabled: false } });
    const res = json({
      hidden: hidden.map((l: any) => l.code),
      sponsor:
        member?.subscriptions[0]?.plan === "premium" ? "" : sponsor?.value,
      hosts: process.env.MEDIA_HOSTS?.split(",").filter(Boolean) || [],
    });
    res.cookies.set("clip", token, { ...cookie, maxAge: 86400 });
    return res;
  }
  if (!session) return fail("Refresh to start a session.", 401);
  const query = req.nextUrl.searchParams;
  const where = { owner, expires: { gt: new Date() } };
  const id = query.get("id") || "";
  if (!post) {
    if(action==="job"){
      const job=await db.downloadJob.findFirst({where:{...where,id}});
      if(!job)return fail("Job not found",404);
      const task=await queue.getJob(id);
      return json({id,status:job.status,progress:null,tool:job.tool,format:job.formats?.ext||task?.data.mode||task?.data.ext,
        size:job.bytes||null,expires:job.expires,error:job.error,
        path:job.status==="ready"&&await available(job)?"/api/file?id="+id:null});
    }
    if (action === "account")
      return json(
        member && !member.blocked
          ? {
              email: member.email,
              plan: member.subscriptions[0]?.plan || "free",
              credits: member.subscriptions[0]?.credits || 0,
            }
          : {},
      );
    if (action === "history")
      return json(
        await db.downloadJob.findMany({
          where,
          orderBy: { created: "desc" },
          take: 30,
        }),
      );
    if (action === "file" || action === "preview") {
      const job = await db.downloadJob.findFirst({
        where: { ...where, id, status: "ready" },
      });
      if (!job) return fail("File unavailable", 404);
      const meta = job.formats;
      if (job.platform === "Direct" && !meta.video) return fail("Invalid video",422);
      if (action === "preview" && !["mp4", "webm", "mov"].includes(meta.ext))
        return fail("No preview");
      if (action === "file")
        await db.downloadHistory.create({
          data: { job: id, bytes: job.bytes },
        });
      return serveObject(
        req, job,
        (query
          .get("name")
          ?.replace(/[^a-zA-Z0-9_-]/g, "")
          .slice(0, 70) || "clipnest") +
          "." +
          meta.ext,
        action === "preview",
      );
    }
    if (action === "zip") {
      const jobs = await db.downloadJob.findMany({
        where: {
          ...where,
          status: "ready",
          id: { in: query.getAll("id").slice(0, 10) },
        },
      });
      if (
        !jobs.length ||
        jobs.reduce((n: number, j: any) => n + j.bytes, 0) > limit * 2
      )
        return fail("Select up to 64 MiB.");
      const zip = new JSZip();
      for (const j of jobs)
        zip.file(
          j.tool + "-" + j.id.slice(0, 8) + "." + j.formats.ext,
          await storage(j.id, "out"),
        );
      return file(
        await zip.generateAsync({ type: "nodebuffer" }),
        "clipnest.zip",
      );
    }
    if (action === "admin") {
      const role = await redis.get(adminKey);
      if (!role) return fail("Sign in required.", 401);
      const skip = Math.min(
        10000,
        Math.max(0, Number(query.get("page")) || 0) * 20,
      );
      return json(await dashboard(role, skip));
    }
    return fail("Unknown route", 404);
  }
  const length = Number(req.headers.get("content-length"));
  if (!length || length > (action === "jobs" ? limit + 65536 : 16384))
    return fail("Request too large or missing size.", 413);
  const f = await req.formData();
  if(action==="link"||action==="unlink"){
    const job=await db.downloadJob.findFirst({where:{...where,id,status:"ready"}});
    if(!job)return fail("File unavailable",404);
    if(action==="unlink"){await redis.del("link:"+id);return json({ok:true})}
    const ticket=await issue(job);
    return ticket?json(ticket):fail("File unavailable",410);
  }
  const value = (k: string) => String(f.get(k) || "").trim();
  if (action === "youtube") {
    const video = value("video");
    if (!/^[\w-]{11}$/.test(video)) return fail("Invalid video ID");
    const ids = await redis.smembers("exports:" + owner + ":" + video);
    const files = ids.length
      ? await db.downloadJob.findMany({
          where: { ...where, id: { in: ids }, status: "ready" },
          select: { id: true, bytes: true, formats: true },
          orderBy: { created: "desc" },
          take: 10,
        })
      : [];
    let preview = await redis.get("preview:" + video);
    if (!preview) {
      try {
        const r = await fetch(
          "https://www.youtube.com/oembed?format=json&url=" +
            encodeURIComponent("https://www.youtube.com/watch?v=" + video),
          {
            redirect: "error",
            signal: AbortSignal.timeout(4500),
            cache: "no-store",
          },
        );
        if (r.ok) {
          const data = await r.json();
          preview = JSON.stringify({
            title: String(data.title || "").slice(0, 200),
            author: String(data.author_name || "").slice(0, 120),
          });
          await redis.set("preview:" + video, preview, "EX", 1800);
        }
      } catch {
        console.warn("YouTube preview unavailable");
      }
    }
    return json({ files, ...(preview ? JSON.parse(preview) : {}) });
  }
  if (action === "account") {
    if (value("logout")) {
      await redis.del("member:" + identity);
      return json({ ok: true });
    }
    const entry = await db.systemSetting.findFirst({
      where: { key: { startsWith: "member:" }, value: hash(value("token")) },
    });
    if (!entry) return fail("Invalid member key.", 403);
    const user = await db.user.findFirst({
      where: { id: entry.key.slice(7), blocked: false },
    });
    if (!user) return fail("Account unavailable.", 403);
    const fresh = randomUUID();
    await redis.set("member:" + hash(fresh), user.id, "EX", 86400);
    const res = json({ ok: true });
    res.cookies.set("clip", fresh, { ...cookie, maxAge: 86400 });
    return res;
  }
  if (action === "login") {
    const secret = process.env.ADMIN_TOKEN;
    const tokenHash = hash(value("token"));
    const role =
      secret &&
      secret.length >= 24 &&
      timingSafeEqual(Buffer.from(hash(secret)), Buffer.from(tokenHash))
        ? "owner"
        : (
            await db.admin.findUnique({
              where: { tokenHash },
              include: { role: true },
            })
          )?.role.name;
    if (!role) return fail("Invalid access token", 403);
    const admin = randomUUID();
    await redis.set("admin:" + hash(admin), role, "EX", 1800);
    const res = json({ ok: true });
    res.cookies.set("staff", admin, { ...cookie, maxAge: 86400 });
    return res;
  }
  if (action === "report") {
    const message = value("message");
    if (!message || message.length > 2000)
      return fail("Please enter up to 2,000 characters.");
    const model =
      value("type") === "copyright" ? db.copyrightRequest : db.abuseReport;
    await model.create({ data: { message } });
    return json({ ok: true });
  }
  if (action === "admin") {
    const role = await redis.get(adminKey);
    if (!role) return fail("Sign in required.", 401);
    if (value("key") === "logout") {
      await redis.del(adminKey);
      return json({ ok: true });
    }
    const result = await update(role, f);
    return result
      ? json(result)
      : fail("Invalid values or insufficient permissions.", 403);
  }
  if (action === "cancel") {
    const result = await db.downloadJob.updateMany({
      where: { id, owner },
      data: { status: "cancelled", expires: new Date() },
    });
    if (result.count) {
      const job = await queue.getJob(id);
      if (!job || !(await job.isActive())) {
        if(job) await job.remove();
        await purge(id);
      }
    }
    return json({ ok: true });
  }
  if (action !== "jobs") return fail("Unknown action");
  if (
    (await db.systemSetting.findUnique({ where: { key: "maintenance" } }))
      ?.value === "on"
  )
    return fail("Maintenance in progress.", 503);
  if (value("rights") !== "yes") return fail("Please confirm permission.");
  if(value("tool")==="approved-source"){
    const source=mediaLink(value("url")),mode=value("mode");
    if(process.env.QUEUE_SOURCE_JOBS!=="1"||source?.site!=="YouTube"||
       !downloadAllowed(source.site,source.id)) return fail("Source not authorized.",403);
    if(!choices.includes(mode)&&!isVariant(mode))return fail("Unsupported format.",422);
    if(await redis.exists("source:YouTube:cooldown"))
      return fail("Source rate limited. Wait before submitting another job.",429);
    if(!await redis.get(queue.name==="clipnest"?"worker":"worker:"+queue.name))return fail("Worker offline.",503);
    const key="source-job:"+hash(JSON.stringify([owner,source.site,source.id,mode]));
    const existing=await redis.get(key);
    if(existing){
      const prior=await db.downloadJob.findFirst({where:{...where,id:existing}});
      if(prior && (["queued","processing","uploading"].includes(prior.status)||await available(prior)))
        return json({id:prior.id,reused:true});
    }
    if(await queue.count()>50||await db.downloadJob.count({where:{...where,status:{in:["queued","processing","uploading"]}}})>=5)
      return fail("Queue busy.",429);
    const jid=randomUUID(),expires=retention();
    const lock=key+":lock";
    if(!await redis.set(lock,jid,"NX","EX",30))return fail("Submission in progress.",409);
    try{
      if(await redis.get(key)!==existing)return fail("Submission changed. Check My files.",409);
      await db.downloadJob.create({data:{id:jid,owner,tool:"approved-source",platform:source.site,status:"queued",expires}});
      await redis.set(key,jid,"PXAT",+expires);
      await queue.add("approved-source",{url:source.url,mode},{jobId:jid});
      return json({id:jid});
    }catch(error){
      await db.downloadJob.deleteMany({where:{id:jid,status:"queued"}});
      throw error;
    }finally{
      await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",1,lock,jid);
    }
  }
  const tool = value("tool"),
    ext = value("ext");
  const config = tools[tool as keyof typeof tools];
  if (
    tool !== "original" &&
    (!Array.isArray(config) || !config[2].split(" ").includes(ext))
  )
    return fail("Unsupported format.");
  const fields: Record<string, string> = {
    tool,
    ext: tool === "original" ? "mp4" : ext,
  };
  for (const k of ["start", "end", "speed", "volume", "width"])
    if (value(k)) fields[k] = String(Number(value(k)));
  const merge = config?.[3] === "merge";
  if (merge) fields.merge = "1";
  let a: Buffer,
    b: Buffer | undefined,
    platform = "Upload";
  if (value("import") === "youtube-export") {
    if (tool !== "original" || value("url") || value("source"))
      return fail("Choose one exported video.");
    platform = "YouTube export (upload)";
  }
  if (value("url")) {
    if (tool !== "original") return fail("Inspect the link first.");
    let url;
    try {
      url = parse(value("url"));
    } catch {
      return fail("Use a complete HTTPS media URL.");
    }
    const p = providers.find((p) => p.canHandle(url))!;
    platform = p.name;
    if (platform !== "Direct")
      return fail(
        platform +
          " detected. Direct downloads are unavailable. Upload your authorized export instead.",
        422,
      );
    const enabled = !(await db.platform.findFirst({
      where: { name: "Direct", enabled: false },
    }));
    if (!p.checkAvailability(url, enabled))
      return fail(
        "This host is not enabled. Choose an approved MP4, MOV or WebM link, or upload a file.",
      );
    try {
      a = await p.getMetadata(url, enabled, (data: Buffer) => data);
    } catch {
      return fail(
        "Unable to retrieve this file. Check the link, access and size.",
        422,
      );
    }
  } else if (value("source")) {
    const src = await db.downloadJob.findFirst({
      where: { ...where, id: value("source"), status: "ready" },
    });
    if (!src) return fail("Source expired.");
    if(src.bytes>limit)return fail("Maximum input is 32 MiB.",413);
    a = await storage(src.id, "out");
  } else {
    const first = f.get("a");
    if (!(first instanceof File) || !first.size) return fail("Choose a file.");
    a = Buffer.from(await first.arrayBuffer());
  }
  if (merge) {
    const second = f.get("b");
    if (!(second instanceof File)) return fail("Choose two files.");
    b = Buffer.from(await second.arrayBuffer());
  }
  const inputBytes = a.length + (b?.length || 0);
  if (!a.length || inputBytes > limit) return fail("Maximum input is 32 MiB.");
  if (!(await redis.get(queue.name==="clipnest"?"worker":"worker:"+queue.name)))
    return fail("Media worker offline. Try again later.", 503);
  if (
    (await queue.count()) > 50 ||
    (await db.downloadJob.count({
      where: { ...where, status: { in: ["queued", "processing","uploading"] } },
    })) >= 5
  )
    return fail("Queue busy. Please retry later.", 429);
  const dup = "dup:v2:"+owner+":"+hash(JSON.stringify([
    platform,value("video"),hash(a),hash(b || ""),fields
  ]));
  const jid = randomUUID();
  const seconds=Math.ceil((retention().getTime()-Date.now())/1000);
  if (!(await redis.set(dup, jid, "EX", 30, "NX"))) {
    const cached=await redis.get(dup);
    const prior=cached && await db.downloadJob.findFirst({where:{...where,id:cached}});
    if(prior && (["queued","processing","uploading"].includes(prior.status)||await available(prior)))
      return json({id:prior.id,reused:true});
    if(!cached || (!prior && await redis.ttl(dup)<=30)) return fail("Submission in progress.",409);
    const claimed=await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('set',KEYS[1],ARGV[2],'EX',30) end",1,dup,cached,jid);
    if(!claimed)return fail("Submission in progress.",409);
  }
  try {
    await db.downloadJob.create({
      data: {
        id: jid,
        owner,
        tool,
        platform,
        status: "queued",
        inputBytes,
        expires: retention(),
      },
    });
    await storage(jid, "a", a);
    if (b) await storage(jid, "b", b);
    if (
      tool === "original" &&
      f.get("a") instanceof File &&
      !value("url") &&
      !value("source") &&
      /^[\w-]{11}$/.test(value("video"))
    ) {
      const key = "exports:" + owner + ":" + value("video");
      await redis
        .multi()
        .sadd(key, jid)
        .expire(key, Math.ceil((retention().getTime() - Date.now()) / 1000))
        .exec();
    }
    await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('expire',KEYS[1],ARGV[2]) end",1,dup,jid,seconds);
    await queue.add(tool, fields, { jobId: jid });
    console.info(JSON.stringify({event:"job_created",id:jid,platform,tool}));
    return json({ id: jid });
  } catch (e) {
    await redis.eval("if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) end",1,dup,jid);
    await purge(jid);
    await db.downloadJob.deleteMany({ where: { id: jid } });
    throw e;
  }
}
async function route(req: NextRequest) {
  try {
    return await handle(req);
  } catch (e) {
    console.error("Request failed", e instanceof Error ? e.name : "unknown");
    return fail("Service unavailable. Please retry.", 503);
  }
}
export { route as GET, route as HEAD, route as POST };
