import { chromium } from "playwright-core";
import JSZip from "jszip";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const base = process.env.SITE_URL;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    acceptDownloads: true,
  });
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/"))
      console.log(r.status(), r.url().split("/api/")[1].split("?")[0]);
  });
  const goto = async (url) => {
    await page.goto(base + url, { waitUntil: "networkidle" });
  };
  await goto("/");
  await page.screenshot({ path: ".local/home.png" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.screenshot({ path: ".local/mobile" + width + ".png" });
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  await page
    .locator("input[type=url]")
    .fill(
      "https://www.youtube.com/watch?v=YykjpeuMNEk&list=RDkTJczUoc26U&index=4",
    );
  await page.locator(".notice").waitFor();
  assert.equal(
    await page.locator(".search a.primary").getAttribute("href"),
    "https://www.youtube.com/watch?v=YykjpeuMNEk",
  );
  assert.equal(await page.locator(".notice").count(), 1);
  await page
    .locator("input[type=url]")
    .fill(
      "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    );
  await page.locator("input[name=rights]").check();
  await page.locator(".search .primary").click();
  await page.locator("article a.primary").waitFor({ timeout: 30000 });
  const link = await page.locator("article a.primary").getAttribute("href");
  const stranger = await browser.newContext();
  assert.equal((await stranger.request.get(base + link)).status(), 401);
  await stranger.close();
  await goto("/en/video-to-mp3");
  await page.locator("input[type=file]").setInputFiles(".local/sample.mp4");
  await page.locator("input[type=checkbox]").check();
  await page.locator(".editor .primary").click();
  await page.locator("article a.primary").waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("article a.primary").click(),
  ]);
  assert((await readFile(await download.path())).length > 1000);
  assert(download.suggestedFilename().endsWith(".mp3"));
  await goto("/en/files");
  assert((await page.locator("article").count()) >= 2);
  await page.locator("article input[type=checkbox]").first().check();
  await page.locator("article input[type=checkbox]").nth(1).check();
  const [zip] = await Promise.all([
    page.waitForEvent("download"),
    page.getByText("ZIP (2)").click(),
  ]);
  assert.equal(
    (await readFile(await zip.path())).subarray(0, 2).toString(),
    "PK",
  );
  await goto("/");
  await page.locator("input[type=url]").fill("https://youtu.be/YykjpeuMNEk");
  await page.getByText("Import my YouTube Takeout ZIP").click();
  const archive = new JSZip();
  const clip = await readFile(".local/sample.mp4");
  archive.file("Takeout/YouTube/videos/first.mp4", Buffer.from("invalid"));
  archive.file("Takeout/YouTube/videos/second.mp4", clip);
  archive.file("private.txt", "not media");
  await page.locator("input[type=file]").setInputFiles({
    name: "sample.zip",
    mimeType: "application/zip",
    buffer: await archive.generateAsync({
      type: "nodebuffer",
      compression: "DEFLATE",
    }),
  });
  await page.locator("select[name=entry]").selectOption("1");
  await page.locator("input[name=video]").check();
  await page.locator("input[name=rights]").check();
  await page.locator(".editor .primary").click();
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    page.locator("article a.primary").click(),
  ]);
  assert(clip.equals(await readFile(await saved.path())));
  await goto("/");
  await page.locator("input[type=url]").fill("https://youtu.be/YykjpeuMNEk");
  await page.locator(".ytrow a").waitFor();
  await page
    .locator("input[type=url]")
    .fill("https://youtube.com/shorts/srYfjvvwGx4?si=wn2CbTqf9L6-3dj7");
  await page.locator(".ytcard button").waitFor();
  console.log(await page.locator(".ytcover").innerText());
  assert.equal(await page.locator(".ytrow").count(), 0);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await goto("/en/admin");
  await page.locator("[type=password]").fill(process.env.ADMIN_TOKEN);
  await page.locator(".editor button").click();
  await page.getByText("Sign out").waitFor();
  await page.getByText("Sign out").click();
  await page.locator("[type=password]").waitFor();
  await goto("/hi");
  assert((await page.title()).includes("वीडियो"));
  assert.equal(
    (await page.request.get(base + "/invalid-test-path")).status(),
    404,
  );
  console.log("Browser checks passed");
} finally {
  await browser.close();
}
