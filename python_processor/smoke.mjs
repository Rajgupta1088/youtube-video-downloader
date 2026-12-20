import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { resolve } from "node:path";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { relay } from "../lib/processor.mjs";

const remote = process.argv.includes("--remote");
const win = process.platform === "win32";
const ff = process.env.FFMPEG_PATH || (win ? resolve(".tools/ffmpeg.exe") : "ffmpeg");
const env = remote ? process.env : {
  PROCESSOR_URL: "https://processor.invalid", PROCESSOR_SECRET: randomBytes(32).toString("hex"),
};
const origin = "http://127.0.0.1:3291";
const api = "/api/youtube-mp4";
const url = "https://www.youtube.com/watch?v=7Iu4V0MNU8o";
const send = remote ? fetch : (target, init) => fetch(origin + target.pathname + target.search, init);
const server = remote ? null : spawn(win ? ".venv/Scripts/python.exe" : "python",
  ["-m", "uvicorn", "python_processor.main:app", "--port", "3291", "--no-access-log"],
  { stdio: "inherit", env: { ...process.env, ...env, FFMPEG_PATH: ff } });
const post = (data) => relay(new Request(origin + api, {method:"POST"}),
  JSON.stringify({url, ...data}), env, send);
const check = async res => {
  if (!res.ok) throw Error(res.status + " " + (await res.text()).slice(0,150));
  return res.json();
};
try {
  if (server) {
    for (let i=0; i<60; i++) {
      assert.equal(server.exitCode, null);
      if (await fetch(origin + api).then(r=>r.ok).catch(()=>false)) break;
      await sleep(250);
    }
  }
  const base = remote ? new URL(env.PROCESSOR_URL).origin : origin;
  assert.equal((await (await fetch(base + api)).json()).processor, "fastapi");
  assert.equal((await fetch(base + api, {method:"POST"})).status, 401);
  assert.equal((await post({url:"http://localhost/",action:"inspect"})).status,400);
  assert.equal((await post({mode:"v:foo/other"})).status,400);
  const data = await check(await post({action:"inspect"}));
  console.log("formats", data.rows.map(r => r.mode));
  for (const mode of [data.rows.find(r=>r.height===720).mode, "mp3"]) {
    await sleep(5200);
    const ticket = await check(await post({mode,delivery:"link"}));
    const request = (method,headers) => relay(new Request(origin+ticket.path,{method,headers}),undefined,env,send);
    try {
      assert.equal((await request("HEAD")).status,200);
      const part = await request("GET",{Range:"bytes=0-15"});
      assert.equal(part.status,206);
      assert.equal((await part.arrayBuffer()).byteLength,16);
      const file = await request("GET");
      assert.equal(file.status,200);
      const input = Buffer.from(await file.arrayBuffer());
      assert.equal(input.length,ticket.size);
      const dir = mkdtempSync(resolve(tmpdir(),"processor-test-"));
      const path = resolve(dir,mode==="mp3"?"test.mp3":"test.mp4");
      writeFileSync(path,input);
      try {
        execFileSync(ff,["-v","error","-xerror","-i",path,"-map","0:a:0",
          ...(mode==="mp3"?[]:["-map","0:v:0"]),"-f","null","-"],{timeout:180000});
      } finally {
        unlinkSync(path);
        rmdirSync(dir);
      }
      console.log("decoded",ticket.name,input.length);
    } finally {
      assert.equal((await request("DELETE",{"X-Revoke":ticket.revoke})).status,204);
      assert.equal((await request("GET")).status,410);
    }
  }
} finally {
  server?.kill();
}
