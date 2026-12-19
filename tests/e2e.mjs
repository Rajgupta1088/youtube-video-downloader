import { chromium } from "playwright-core";
import JSZip from "jszip";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const base = process.env.SITE_URL;
if(!base?.startsWith("http://127.0.0.1:"))throw Error("Local fixture only");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
    acceptDownloads: true,
  });
  page.setDefaultTimeout(30000);
  await page.route("https://i.ytimg.com/**",r=>r.abort());
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  page.on("response", (r) => {
    if (r.url().includes("/api/"))
      console.log(r.status(), r.url().split("/api/")[1].split("?")[0]);
  });
  const goto = async (url) => {
    await page.goto(base + url, { waitUntil: "networkidle" });
    if(url==="/")await page.locator(".advancedMedia > summary").click();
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
    await page.locator(".ytcover").getAttribute("href"),
    "https://www.youtube.com/watch?v=YykjpeuMNEk",
  );
  assert.equal(await page.locator(".notice").count(), 1);
  await page.locator(".search input").fill("");
  await page.locator(".subline button").first().click();
  await page.locator("input[type=file]").setInputFiles(".local/sample.mp4");
  await page.locator("input[name=rights]").check();
  await page.locator(".editor .primary").click();
  await page.locator("article a.primary").waitFor({ timeout: 30000 });
  const link = await page.locator("article a.primary").getAttribute("href");
  const stranger = await browser.newContext();
  assert.equal((await stranger.request.get(base + link)).status(), 401);
  const article=page.locator("article").first();
  await article.getByRole("button",{name:"Get download link"}).click();
  const signed=await article.getByLabel("Temporary download URL").inputValue();
  const partial=await stranger.request.get(signed,{headers:{Range:"bytes=10-19"}});
  assert.equal(partial.status(),206);
  assert.equal((await partial.body()).length,10);
  assert.equal((await stranger.request.head(signed.replace("/download?","/play?"))).status(),200);
  assert.equal((await stranger.request.get(signed+"0")).status(),410);
  assert.equal((await stranger.request.get(signed,{headers:{Range:"bytes=99999999-"}})).status(),416);
  const played=await page.evaluate(async url=>{
    const v=document.createElement("video");
    v.muted=true;
    v.src=url;
    await v.play();
    await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("Seek timeout")),6000);
      v.onseeked=()=>{clearTimeout(timer);resolve()};
      v.currentTime=1;
    });
    v.pause();
    return v.videoWidth>0&&v.currentTime>=1;
  },signed.replace("/download?","/play?"));
  assert.ok(played);
  await article.getByRole("button",{name:"Revoke link"}).click();
  await article.getByText("Link revoked.").waitFor();
  assert.equal((await stranger.request.get(signed)).status(),410);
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
