import { GET as download } from "../download/route";

export async function GET(req: Request) {
  const response = await download(req);
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  const disposition = headers.get("Content-Disposition") ?? "attachment";
  headers.set("Content-Disposition", disposition.replace(/^attachment/i, "inline"));
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(response.body, { status: response.status, headers });
}

export const HEAD = GET;
