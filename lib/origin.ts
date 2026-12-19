import { matchesSite, production } from "./site-origins.mjs";
export const site = process.env.SITE_URL?.replace(/\/+$/, "") || production;

export function validOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  return matchesSite(origin, host, site);
}
