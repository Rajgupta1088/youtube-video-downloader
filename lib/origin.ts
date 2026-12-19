const production = "https://nimble-brown-spider-64.hostingersite.com";
export const site = process.env.SITE_URL?.replace(/\/+$/, "") || production;

export function validOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (host === new URL(production).host) return origin === production;
  return origin === site && new URL(site).host === host;
}
