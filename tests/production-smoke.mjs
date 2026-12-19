import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
const origin="http://127.0.0.1:3311";
if([process.env.REDIS_URL,process.env.DATABASE_URL].some(s=>new URL(s).hostname!=="127.0.0.1"))throw Error("Local dependencies only");
const env={...process.env,SITE_URL:origin,CLIP_TEST_BUILD:"1",AUTHORIZED_MEDIA_IDS:""};
const launch=(...args)=>spawn(process.execPath,args,{env,windowsHide:true,stdio:"inherit"});
const server=launch("node_modules/next/dist/bin/next","start","-H","127.0.0.1","-p","3311");
try{
 let ready=false;
 for(let i=0;i<30&&!ready;i++){
  await wait(500);
  assert.equal(server.exitCode,null);
  ready=await fetch(origin+"/api/health").then(r=>r.ok).catch(()=>false);
 }
 assert.ok(ready);
 const result=await fetch(origin+"/api/youtube-mp4",{method:"POST",headers:{origin,"Content-Type":"application/json"},body:JSON.stringify({url:"https://www.instagram.com/p/abcdefghijk/",action:"inspect"})});
 assert.equal(result.status,403);
 assert.equal(result.headers.get("x-error-code"),"SOURCE_UNAUTHORIZED");
 const session=await fetch(origin+"/api/session",{method:"POST",body:new FormData(),headers:{origin,"x-clip":"1"}});
 const cookie=session.headers.get("set-cookie").split(";")[0];
 for(const [url,status] of [["http://127.0.0.1/x.mp4",400],["https://example.invalid/movie.mp4",403]]){
  const r=await fetch(origin+"/api/media/inspect",{method:"POST",headers:{cookie,origin,"x-clip":"1","Content-Type":"application/json"},body:JSON.stringify({url,rights:true})});
  assert.equal(r.status,status);
 }
 for(const script of ["tests/integration.mjs","tests/e2e.mjs"]){
  const [code]=await once(launch(script),"exit");
  assert.equal(code,0);
 }
}finally{server.kill()}
