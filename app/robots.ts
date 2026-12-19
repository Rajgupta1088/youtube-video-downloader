import { base } from "../lib/copy";
export default function robots() {
  return {
    rules: { user: "*", allow: "/", disallow: ["/api/"] },
    sitemap: base + "/sitemap.xml",
  };
}
