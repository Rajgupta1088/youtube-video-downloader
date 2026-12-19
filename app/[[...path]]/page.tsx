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
import { tools, pages, aliases } from "../../lib/catalog.mjs";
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
  const title =
    (spec && label(lang, tool)) ||
    (platform && platform + " link checker") ||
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
  const desc = spec
    ? (lang === "en" ? spec[1] : title + " ? " + spec[2].toUpperCase()) +
      " " +
      t[12]
    : platform
      ? "Check " +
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
  const url = base + root + tool;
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
        !platform &&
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
            "No. Upload a copy you have permission to use to the converter.",
          ],
        ]
      : [
          [
            "Which links can I download?",
            "HTTPS links to MP4, MOV and WebM files on approved hosts. Open Approved hosts to check the current list. Social links are recognized only.",
          ],
          [
            "Can I extract audio without downloading a video again?",
            "Yes. Open My files and select MP3 on a saved video that has an audio track.",
          ],
          [
            "How long do my files stay available?",
            "Each result shows its expiry time. Use the trash icon in My files to remove it sooner.",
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
          <section className="hero">
            <Waves />
            <div className="heroInner">
              <a className="badge" href={root + "tools"}>
                <span />
                {lang === "en" ? "20 media tools" : t[9] + " (20)"} <b>·</b>{" "}
                {lang === "hi" ? t[7] : "No sign-up required"}
              </a>
              <h1>
                {t[1]} <em>{t[2]}</em>
              </h1>
              <p className="tagline">{t[3]}</p>
              <Studio lang={lang} />
              <div className="brands">
                <a href={root + "platforms"}>{t[15]}</a>
                {brands.map((b, i) => (
                  <a
                    title={support[i] + " · Recognition only"}
                    aria-label={support[i] + " link availability"}
                    key={b.title}
                    href={
                      root +
                      Object.keys(pages).find((k) => pages[k] === support[i])
                    }
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="22"
                      height="22"
                      fill={
                        i === 3 || i === 5
                          ? "currentColor"
                          : i === 4
                            ? "#ffd600"
                            : "#" + b.hex
                      }
                      stroke={i === 4 ? "#171927" : "none"}
                      strokeWidth=".9"
                    >
                      <path d={b.path} />
                    </svg>
                  </a>
                ))}
                <a className="more" href={root + "platforms"}>
                  +{Object.keys(pages).length - brands.length}
                </a>
              </div>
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
                <p>
                  Link downloads unavailable ·{" "}
                  <a href={root + "video-converter"}>
                    Convert an exported file
                  </a>
                </p>
                <Studio lang={lang} />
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
                  Only permitted direct video links on approved hosts can be
                  processed. These services are recognized for link
                  identification only.
                </p>
                <div className="gridcards">
                  {Object.entries(pages).map(([k, v]) => (
                    <a key={k} href={root + k}>
                      {v} · Unavailable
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
                    "Use an approved link or your own export. Confirm you have permission.",
                  ],
                  [
                    Zap,
                    "Pick a format",
                    "Keep the original or open a tool to convert, trim or extract a frame.",
                  ],
                  [
                    MonitorSmartphone,
                    "Save your file",
                    "Preview the result and download it before the expiry shown in My files.",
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
