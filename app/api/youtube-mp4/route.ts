export async function POST(req: Request) {
  const host = req.headers.get("host");
  if (!host || !/^(localhost|127[.]0[.]0[.]1):3200$/.test(host) ||
      req.headers.get("origin") !== "http://" + host)
    return new Response("Use the local downloader on port 3200.", {status:403});
  const id = await req.text();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(id))
    return new Response("Invalid YouTube video ID.", {status:400});
  try {
    const result = await fetch("http://127.0.0.1:8787/save", {
      method:"POST", headers:{"X-Clip":"1"},
      body:new URLSearchParams({url:"https://www.youtube.com/watch?v="+id, mode:"720"}),
      signal:req.signal
    });
    if (!result.ok) return new Response("Cannot download this video. Check that it is public and available.", {status:422});
    return new Response(result.body, {headers:{
      "Content-Type":"video/mp4", "Cache-Control":"no-store",
      "Content-Disposition":'attachment; filename="'+id+'.mp4"'
    }});
  } catch {
    return new Response("Downloader offline. Restart scripts/local.ps1.", {status:503});
  }
}
