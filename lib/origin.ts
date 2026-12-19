import { matchesSite, production } from "./site-origins.mjs";
export const site = process.env.SITE_URL?.replace(/\/+$/, "") || production;

export function validOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (process.env.NODE_ENV === "development" &&
      (host === "127.0.0.1:3000" || host === "localhost:3000") &&
      origin === "http://" + host) return true;
  return matchesSite(origin, host, site);
}
