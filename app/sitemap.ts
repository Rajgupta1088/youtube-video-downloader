import { base, locales, legal } from "../lib/copy";
import { tools } from "../lib/catalog.mjs";
export default function sitemap() {
  return [
    ...Object.keys(locales).map((l) => ({ url: base + "/" + l + "/" })),
    ...["tools", "platforms", ...Object.keys(legal), ...Object.keys(tools)].map(
      (k) => ({ url: base + "/en/" + k }),
    ),
  ];
}
