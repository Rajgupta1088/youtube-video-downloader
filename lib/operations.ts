import { randomBytes } from "node:crypto";
import { services, hash } from "./system.mjs";
import { tools } from "./catalog.mjs";
import { locales } from "./copy";
import { revalidatePath } from "next/cache";
import { cpus, freemem, totalmem, uptime } from "node:os";
export async function dashboard(role: string, skip: number) {
  const { db, queue, redis } = services();
  const owner = role === "owner";
  const editor = owner || role === "editor";
  const rows = { orderBy: { created: "desc" }, take: 20, skip };
  const [
    visitors,
    jobs,
    downloads,
    worker,
    counts,
    providers,
    settings,
    recent,
    storage,
  ] = await Promise.all([
    db.analytics.count(),
    db.downloadJob.groupBy({
      by: ["platform", "status"],
      _count: true,
      _sum: { bytes: true },
    }),
    db.downloadHistory.aggregate({ _count: true, _sum: { bytes: true } }),
    redis.get("worker"),
    queue.getJobCounts(),
    db.providerStatus.findMany({ orderBy: { name: "asc" } }),
    db.systemSetting.findMany({
      where: { key: { in: ["maintenance", "sponsor"] } },
    }),
    db.downloadJob.findMany({ ...rows, omit: { owner: true, formats: true } }),
    db.downloadJob.aggregate({
      _sum: { inputBytes: true, bytes: true },
      where: { status: { in: ["processing", "queued", "failed"] } },
    }),
  ]);
  const controls = owner
    ? {
        direct: !(await db.platform.findFirst({
          where: { name: "Direct", enabled: false },
        })),
        users: await db.user.findMany({
          ...rows,
          include: { subscriptions: { take: 1, orderBy: { created: "desc" } } },
        }),
        admins: await db.admin.findMany({
          ...rows,
          select: { id: true, role: { select: { name: true } } },
        }),
        reports: await db.abuseReport.findMany({
          ...rows,
          where: { closed: false },
        }),
        copyright: await db.copyrightRequest.findMany({
          ...rows,
          where: { closed: false },
        }),
        config: {
          mediaHosts: process.env.MEDIA_HOSTS || "",
          storage: process.env.S3_BUCKET ? "S3" : "local",
          retention: process.env.RETENTION_MINUTES || 60,
          api: process.env.MEDIA_URL ? "Configured" : "Local",
        },
      }
    : {};
  const content = editor
    ? {
        posts: await db.blogPost.findMany(rows),
        seo: await db.sEOPage.findMany(rows),
        languages: await db.language.findMany(),
      }
    : {};
  return {
    role,
    visitors,
    jobs,
    downloads,
    worker: !!worker,
    queue: counts,
    providers,
    settings,
    recent,
    storage: storage._sum.inputBytes || 0,
    system: {
      cpu: cpus().length,
      free: freemem(),
      total: totalmem(),
      uptime: Math.round(uptime()),
    },
    ...controls,
    ...content,
  };
}
export async function update(role: string, f: FormData) {
  const { db } = services();
  const v = (name: string) => String(f.get(name) || "").trim();
  const key = v("key"),
    value = v("value"),
    slug = v("slug"),
    title = v("title"),
    body = v("body");
  const owner = role === "owner";
  if (!owner && role !== "editor") return false;
  if (
    key === "post" &&
    /^(blog|page)-[a-z0-9-]{2,60}$/.test(slug) &&
    title &&
    title.length <= 100 &&
    body &&
    body.length <= 10000
  ) {
    const data = { title, body, published: v("publish") === "on" };
    await db.blogPost.upsert({
      where: { slug },
      create: { slug, ...data },
      update: data,
    });
    revalidatePath("/en/library/" + slug);
    revalidatePath("/en/library");
  } else if (
    key === "seo" &&
    Object.hasOwn(tools, slug) &&
    title &&
    title.length <= 100 &&
    body &&
    body.length <= 250
  ) {
    const data = { title, description: body };
    await db.sEOPage.upsert({
      where: { slug },
      create: { slug, ...data },
      update: data,
    });
    revalidatePath("/en/" + slug);
  } else if (
    key === "language" &&
    Object.hasOwn(locales, slug) &&
    slug !== "en"
  ) {
    const enabled = value === "on";
    await db.language.upsert({
      where: { code: slug },
      create: { code: slug, enabled },
      update: { enabled },
    });
  } else if (!owner) return false;
  else if (key === "direct")
    await db.platform.upsert({
      where: { name: "Direct" },
      create: { name: "Direct", enabled: value === "on" },
      update: { enabled: value === "on" },
    });
  else if (key === "maintenance" || (key === "sponsor" && value.length <= 140))
    await db.systemSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });
  else if (["copyright", "reports"].includes(key))
    await (
      key === "copyright" ? db.copyrightRequest : db.abuseReport
    ).updateMany({ where: { id: value }, data: { closed: true } });
  else if (key === "invite" && ["editor", "viewer"].includes(value)) {
    const token = randomBytes(32).toString("hex");
    await db.admin.create({
      data: {
        tokenHash: hash(token),
        role: {
          connectOrCreate: { create: { name: value }, where: { name: value } },
        },
      },
    });
    return { token };
  } else if (key === "revoke")
    await db.admin.deleteMany({ where: { id: value } });
  else if (
    key === "member" &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value) &&
    value.length < 254
  ) {
    const email = value.toLowerCase();
    const token = randomBytes(32).toString("hex");
    await db.$transaction(async (tx: any) => {
      const user = await tx.user.upsert({
        where: { email },
        create: { email },
        update: {},
      });
      await tx.systemSetting.upsert({
        where: { key: "member:" + user.id },
        create: { key: "member:" + user.id, value: hash(token) },
        update: { value: hash(token) },
      });
    });
    return { token };
  } else if (key === "block")
    await db.user.update({
      where: { id: slug },
      data: { blocked: value === "on" },
    });
  else if (
    key === "plan" &&
    ["free", "premium", "api", "bulk"].includes(value) &&
    /^\d{1,6}$/.test(v("credits"))
  ) {
    await db.subscription.create({
      data: { userId: slug, plan: value, credits: Number(v("credits")) },
    });
  } else return false;
  return { ok: true };
}
