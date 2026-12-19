import { parse, providers } from "./providers.mjs";
import { mediaLink } from "./media-link.mjs";
import { remoteMedia } from "./direct.mjs";

export function sourceFor(raw: string, enabled: boolean) {
  const url = parse(raw);
  const adapter = providers.find((p) => p.canHandle(url));
  if (!adapter) throw Error("Unsupported source");
  const direct = adapter.checkAvailability(url, enabled);
  const site = mediaLink(raw)?.site || adapter.name;
  return {
    validateUrl: () => adapter.validateUrl(raw),
    getCapabilities: () => ({
      upload: true,
      inspect: direct,
      proxy: direct,
      direct: direct && !url.search,
      exportOnly: !direct,
    }),
    getMetadata: () => ({
      source: site,
      host: url.hostname,
      extension: direct
        ? url.pathname.split(".").pop()?.toLowerCase()
        : undefined,
    }),
    getAvailableFormats: () => (direct ? ["original"] : []),
    getMediaStream: async (options: Parameters<typeof remoteMedia>[1]) => {
      if (!direct) throw Error("Source unavailable");
      return remoteMedia(raw, options);
    },
  };
}
