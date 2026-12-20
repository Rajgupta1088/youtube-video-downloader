import { DownloadPanel } from "../download-panel";
import { label, guides } from "../../lib/guides";
import { notFound } from "next/navigation";
import {
  ArrowUpRight,
  ArrowRight,
  FileVideo,
  Music2,
  Minimize2,
  Scissors,
  Images,
  ImageIcon,
  FileAudio,
  Clapperboard,
  ShieldCheck,
  Zap,
  MonitorSmartphone,
  ChevronDown,
  Layers3,
} from "lucide-react";
import {
  siYoutube,
  siFacebook,
  siInstagram,
  siTiktok,
  siSnapchat,
  siX,
  siVimeo,
  siReddit,
} from "simple-icons";
import { tools, pages, aliases, videoPages } from "../../lib/catalog.mjs";
import { locales, base, legal } from "../../lib/copy";
import { services } from "../../lib/system.mjs";
import { Header, Studio, Admin, Report, Sponsor } from "../client";
type Props = { params: Promise<{ path?: string[] }> };
const keys = Object.keys(tools);
const icons = [
  FileVideo,
  Music2,
  Minimize2,
  Scissors,
  Clapperboard,
  ImageIcon,
  Layers3,
  FileAudio,
];
const order = [
  ...keys.slice(0, 6),
  "audio-converter",
  "image-converter",
  ...keys
    .slice(6)
    .filter((x) => !["audio-converter", "image-converter"].includes(x)),
];
const support = [
  "YouTube",
  "Facebook",
  "Instagram",
  "TikTok",
  "Snapchat",
  "Twitter",
  "Vimeo",
  "Reddit",
];
const brands = [
  siYoutube,
  siFacebook,
  siInstagram,
  siTiktok,
  siSnapchat,
  siX,
  siVimeo,
  siReddit,
];
const downloadable = (name:string)=>/^(YouTube|Facebook|Instagram|TikTok)/.test(name);
function info(path: string[] = []) {
  const parts = [...path];
  const lang = Object.hasOwn(locales, parts[0]) ? parts.shift()! : "en";
  const t = locales[lang],
    slug = parts.join("/"),
    root = "/" + lang + "/";
  const tool = Object.hasOwn(aliases, slug)
    ? aliases[slug as keyof typeof aliases]
    : slug;
  const spec = keys.includes(tool)
    ? tools[tool as keyof typeof tools]
    : undefined;
  const platform = Object.hasOwn(pages, slug) ? pages[slug] : null;
  const policy = Object.hasOwn(legal, slug) ? legal[slug] : null;
  const dedicated = Object.hasOwn(videoPages, slug);
  const title =
    (dedicated && platform + " Video Downloader") ||
    (spec && label(lang, tool)) ||
    (platform && platform + (downloadable(platform)?" downloader":" link checker")) ||
    policy?.[0] ||
    (
      {
        tools: t[9],
        files: t[10],
        admin: "Operations",
        platforms: "Platform availability",
      } as Record<string, string>
    )[slug];
  if (slug && typeof title !== "string") notFound();
  const desc = dedicated ? videoPages[slug as keyof typeof videoPages] : spec
    ? (lang === "en" ? spec[1] : title + " ? " + spec[2].toUpperCase()) +
      " " +
      t[12]
    : platform
      ? downloadable(platform) ? "Save authorized public videos as MP4 or MP3 when the source allows access." : "Check " +
        platform +
        " link recognition and learn how to process an authorized export."
      : policy?.[1] || t[3];
  return { lang, t, slug, root, tool, spec, platform, policy, title, desc };
}
export const revalidate = 300;
export function generateStaticParams() {
  return [
    [],
    ...["en", ...Object.keys(locales).slice(1)].map((l) => [l]),
    ...Object.keys(videoPages).map((slug) => [slug]),
    ...keys.map((k) => ["en", k]),
    ["en", "tools"],
  ].map((path) => ({ path }));
}
export async function generateMetadata({ params }: Props) {
  const { lang, root, slug, title, desc, t, platform, tool } = info(
    (await params).path,
  );
  const override =
    lang === "en" &&
    keys.includes(slug) &&
    process.env.DATABASE_URL &&
    process.env.NEXT_PHASE !== "phase-production-build"
      ? await services().db.sEOPage.findUnique({ where: { slug } })
      : null;
  const description = override?.description || desc;
  const name = (override?.title || title || t[1] + " " + t[2]) + " | Clipnest";
  const dedicated = Object.hasOwn(videoPages, slug);
  const url = base + (dedicated && lang === "en" ? "/" : root) + tool;
  return {
    title: name,
    description,
    alternates: {
      canonical: url,
      languages: Object.fromEntries(
        Object.keys(locales).map((l) => [l, base + "/" + l + "/" + tool]),
      ),
    },
    openGraph: {
      title: name,
      description,
      url,
      siteName: "Clipnest",
      locale: lang,
    },
    twitter: { card: "summary", title: name, description },
    robots: {
      index:
        (!platform || dedicated) &&
        tool === slug &&
        !["admin", "files"].includes(slug) &&
        (!slug || lang === "en"),
      follow: slug !== "admin",
    },
  };
}
function Waves() {
  return (
    <svg
      className="waves"
      viewBox="0 0 1440 475"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="fade">
          <stop stopColor="#8e77ff" />
          <stop offset=".32" stopColor="#b7a6ff" stopOpacity="0" />
          <stop offset=".68" stopColor="#98caff" stopOpacity="0" />
          <stop offset="1" stopColor="#6ca7ff" />
        </linearGradient>
      </defs>
      {Array.from({ length: 32 }, (_, i) => (
        <path
          key={i}
          d={
            "M-50 " +
            (174 + i * 7) +
            " C170 " +
            (142 + i * 2) +
            " 186 " +
            (478 - i * 4) +
            " 490 " +
            (384 + i * 2) +
            " S970 245 1080 " +
            (358 - i * 2) +
            " S1350 " +
            (70 + i * 9) +
            " 1500 " +
            (178 + i * 4)
          }
          stroke="url(#fade)"
          opacity=".32"
          fill="none"
        />
      ))}
    </svg>
  );
}
export default async function Page({ params }: Props) {
  const { lang, t, root, slug, tool, spec, policy, platform, title, desc } =
    info((await params).path);
  const home = !slug;
  const faq = spec
    ? [
        guides[tool],
        [
          "How do I use " + spec[0] + "?",
          spec[1] +
            " " +
            t[12] +
            " Output choices: " +
            spec[2].toUpperCase() +
            ".",
        ],
        [
          "Which limits apply?",
          spec[3] === "merge"
            ? "Choose two compatible files totaling at most 32 MiB."
            : "Inputs and results must each fit within 32 MiB. Video and audio can run up to 30 minutes.",
        ],
      ]
    : platform
      ? [
          [
            "Can I download from " + platform + " here?",
            downloadable(platform)?"Use a public link to a single video. If the platform requires login or verification, export your own copy there.":"Upload a copy you have permission to use to the converter.",
          ],
        ]
      : [
          [
            "Which links can I download?",
            "Use a public YouTube, Instagram, Facebook or TikTok video link. Some sources require verification or restrict downloads. Only save media you have permission to use.",
          ],
          [
            "Can I extract audio without downloading a video again?",
            "Select MP3 for audio only. The video must have an accessible audio track.",
          ],
          [
            "How long do my files stay available?",
            "Link downloads are sent straight to your browser. Temporary server files are removed after transfer.",
          ],
          [
            "Will conversion improve my video quality?",
            "Conversion changes the file format. It cannot recover detail lost during recording or compression.",
          ],
        ];
  const schema = {
    "@context": "https://schema.org",
    "@graph": home
      ? [
          { "@type": "WebSite", name: "Clipnest", url: base },
          { "@type": "Organization", name: "Clipnest", url: base },
        ]
      : [
          {
            "@type": "BreadcrumbList",
            itemListElement: ["Clipnest", title].map((name, i) => ({
              "@type": "ListItem",
              name,
              position: i + 1,
              item: base + root + (i ? slug : ""),
            })),
          },
          ...(spec
            ? [
                {
                  "@type": "SoftwareApplication",
                  name: title,
                  applicationCategory: "MultimediaApplication",
                  operatingSystem: "Web",
                  description: desc,
                },
              ]
            : []),
        ],
  };
  return (
    <div dir={["ar", "ur"].includes(lang) ? "rtl" : "ltr"} lang={lang}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(schema).replace(/</g, "\\u003c"),
        }}
      />
      <Header lang={lang} slug={slug} />
      <main>
        {home ? (
          <section className="hero release">
            <Waves />
            <div className="heroInner">
              <div className="sourcebar">{brands.slice(0,4).map((b,i)=><a key={b.title} href={(lang === "en" && i < 3 ? "/" : root)+Object.keys(pages).find(k=>pages[k]===support[i])}><svg viewBox="0 0 24 24" width="18" height="18" fill={i===3?"currentColor":"#"+b.hex}><path d={b.path}/></svg>{support[i]}</a>)}</div>
              <h1>{lang==="en"?"Video":t[1]} <em>{t[2]}</em></h1>
              <p className="tagline">{lang==="en"?"Paste a public link. Choose MP4 or MP3. Save to your device.":t[3]}</p>
              <DownloadPanel lang={lang}/>
              <details className="advancedMedia"><summary>{t[7]} / {lang==="hi"?t[15]:"Direct file links"}</summary><Studio lang={lang}/></details>
            </div>
          </section>
        ) : (
          <section className="wrap inner">
            <div className="crumb">
              <a href={root}>Clipnest</a> / {title}
            </div>
            <h1>{title}</h1>
            {spec ? (
              <>
                <p>{desc}</p>
                <Studio lang={lang} slug={tool} />
              </>
            ) : platform ? (
              <>
                <p>{desc}</p>
                {platform.startsWith("YouTube") && (
                  <p>
                    <a href="https://support.google.com/youtube/answer/56100?hl=en">
                      Export your uploads with YouTube Studio
                    </a>
                  </p>
                )}
                {downloadable(platform)?<DownloadPanel lang={lang} platform={Object.hasOwn(videoPages,slug) ? platform : undefined}/>:<Studio lang={lang}/>}
              </>
            ) : policy ? (
              <>
                <p>{desc}</p>
                {["contact", "copyright", "dmca"].includes(slug) && (
                  <Report type={slug} />
                )}
              </>
            ) : slug === "admin" ? (
              <Admin />
            ) : slug === "files" ? (
              <Studio lang={lang} history />
            ) : slug === "platforms" ? (
              <>
                <p>
                  Access depends on the source platform and the available media formats.
                </p>
                <div className="gridcards">
                  {Object.entries(pages).map(([k, v]) => (
                    <a key={k} href={root + k}>
                      {v} / {downloadable(v)?"Public links":"Recognition only"}
                    </a>
                  ))}
                </div>
              </>
            ) : null}
          </section>
        )}
        {(home || spec || platform || slug === "tools") && (
          <section className="wrap popular">
            <div className="sectionhead">
              <h2>
                {home
                  ? t[8]
                  : slug === "tools"
                    ? "Video, audio, images & captions"
                    : "Related tools"}
              </h2>
              {slug !== "tools" && (
                <a href={root + "tools"}>
                  {t[9]} <ArrowRight size={17} />
                </a>
              )}
            </div>
            <div className="gridcards">
              {order
                .filter((k) => k !== tool)
                .slice(0, home ? 8 : slug === "tools" ? 20 : 4)
                .map((key, i) => {
                  const Icon = icons[i % 8],
                    s = tools[key as keyof typeof tools];
                  return (
                    <a
                      key={key}
                      className={"card c" + (i % 8)}
                      href={root + key}
                    >
                      <span className="tile">
                        <Icon size={23} />
                      </span>
                      <div>
                        <h3>{label(lang, key)}</h3>
                        <p>{lang === "en" ? s[1] : s[2].toUpperCase()}</p>
                      </div>
                      <ArrowUpRight className="corner" size={17} />
                    </a>
                  );
                })}
            </div>
          </section>
        )}
        {home && (
          <section className="guide" id="guide">
            <div className="wrap">
              <h2>{t[14]}</h2>
              <div className="steps">
                {[
                  [
                    ShieldCheck,
                    "Choose your media",
                    "Paste the link to a public recording you have permission to download.",
                  ],
                  [
                    Zap,
                    "Pick a format",
                    "Select a video resolution or choose MP3 to save only the audio.",
                  ],
                  [
                    MonitorSmartphone,
                    "Save your file",
                    "Keep the page open until your browser starts the download.",
                  ],
                ].map(([Icon, a, b]: any) => (
                  <div key={a}>
                    <Icon />
                    <h3>{a}</h3>
                    <p>{b}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}
        {(home || spec || platform) && (
          <section className="wrap faq" id="faq">
            <h2>FAQ</h2>
            {home && lang==="en" && <>
              <details><summary>Can I download any YouTube video?<ChevronDown size={18}/></summary>
                <p>Clipnest accepts authorized exports and specifically approved sources. For your own uploads, use YouTube Studio or import a Google Takeout archive under Direct file links.</p>
              </details>
              <details><summary>Who can use my temporary download link?<ChevronDown size={18}/></summary>
                <p>Anyone with the link can download until expiry. Keep it private. Open <a href="/en/files">My files</a> to replace a Studio link or delete its file. An existing download may still finish.</p>
              </details>
            </>}
            {faq.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <ChevronDown size={18} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </section>
        )}
      </main>
      <footer>
        <Sponsor />
        <div className="wrap">
          <strong>© Clipnest</strong>
          <a href="/en/library">Library</a>
          {Object.entries(legal).map(([k, v]) => (
            <a href={root + k} key={k}>
              {v[0]}
            </a>
          ))}
        </div>
      </footer>
    </div>
  );
}
