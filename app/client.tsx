"use client";
import { isHosted } from "../lib/site-origins.mjs";
import { useEffect, useState, useRef } from "react";
import {
  Clipboard,
  Link2,
  ArrowDownToLine,
  UploadCloud,
  FolderOpen,
  Globe2,
  Sun,
  Moon,
  ChevronDown,
  X,
  Archive,
  LoaderCircle,
  Trash2,
  QrCode,
  ArrowRight,
} from "lucide-react";
import { motion } from "framer-motion";
import { Ops } from "./ops";
import { locales } from "../lib/copy";
import { tools, detect } from "../lib/catalog.mjs";
async function api(path: string, data?: FormData) {
  const r = await fetch(
    "/api/" + path,
    data
      ? { method: "POST", headers: { "X-Clip": "1" }, body: data }
      : { cache: "no-store" },
  );
  const body = await r.json();
  if (!r.ok) throw Error(body.error || "Request failed");
  return body;
}
let session: Promise<any> | undefined;
function init() {
  return (session ??= api("session", new FormData()).catch((e) => {
    session = undefined;
    throw e;
  }));
}
export function Header({ lang, slug }: { lang: string; slug: string }) {
  const t = locales[lang],
    root = "/" + lang + "/";
  const [dark, setDark] = useState(false),
    [hidden, hide] = useState<string[]>([]);
  useEffect(() => {
    document.documentElement.lang = lang;
    setDark(localStorage.theme === "dark");
    document.documentElement.dataset.theme = localStorage.theme || "light";
    init()
      .then((s) => hide(s.hidden))
      .catch(() => {});
  }, [lang]);
  return (
    <header>
      <nav className="wrap">
        <a className="brand" href={root}>
          <span>
            <ArrowDownToLine size={24} strokeWidth={3} />
          </span>
          Clipnest
        </a>
        <div className="navlinks">
          <a href={root + "tools"}>
            {t[9]} <ChevronDown size={15} />
          </a>
          <a href={root + "#guide"}>{t[14]}</a>
          <a href={root + "#faq"}>FAQ</a>
        </div>
        <div className="actions">
          <label className="language">
            <Globe2 size={18} />
            {lang.toUpperCase()}
            <ChevronDown size={14} />
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) =>
                (location.href = "/" + e.target.value + "/" + slug)
              }
            >
              {Object.entries(locales)
                .filter(([k]) => !hidden.includes(k) || lang === k)
                .map(([l, v]) => (
                  <option value={l} key={l}>
                    {v[0]}
                  </option>
                ))}
            </select>
          </label>
          <button
            aria-label="Toggle theme"
            onClick={() => {
              localStorage.theme = dark ? "light" : "dark";
              document.documentElement.dataset.theme = localStorage.theme;
              setDark(!dark);
            }}
          >
            {dark ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <a className="files" href={root + "files"} aria-label={t[10]}>
            <FolderOpen size={18} />
            <span>{t[10]}</span>
          </a>
        </div>
      </nav>
    </header>
  );
}
function TemporaryLink({id}:{id:string}){
  const [ticket,setTicket]=useState<{path:string;expires:number}|null>(null);
  const [notice,setNotice]=useState("");
  const [pending,setPending]=useState(false);
  async function change(remove:boolean){
    setPending(true);
    try{
      const data=await api((remove?"unlink":"link")+"?id="+id,new FormData());
      setTicket(remove?null:data);
      setNotice(remove?"Link revoked.":"Anyone with this link can download the file until it expires.");
    }catch{setNotice("Could not update this link. Check the file and try again.")}
    finally{setPending(false)}
  }
  return <div className="jobLink">
    <button type="button" disabled={pending} onClick={()=>change(false)}>{ticket?"Replace link":"Get download link"}</button>
    {ticket&&<>
      <input readOnly aria-label="Temporary download URL" value={new URL(ticket.path,location.origin).href} onFocus={e=>e.target.select()}/>
      <button type="button" onClick={async()=>{try{await navigator.clipboard.writeText(new URL(ticket.path,location.origin).href);setNotice("Link copied.")}catch{setNotice("Select the URL and copy it manually.")}}}>Copy link</button>
      <button type="button" disabled={pending} onClick={()=>change(true)}>Revoke link</button>
      <small>Link expires {new Date(ticket.expires).toLocaleString()}</small>
    </>}
    <small role="status">{notice}</small>
  </div>
}
function human(n: number) {
  return n > 1048576
    ? (n / 1048576).toFixed(1) + " MiB"
    : Math.ceil(n / 1024) + " KiB";
}
export function Studio({
  lang,
  slug = "",
  history = false,
}: {
  lang: string;
  slug?: string;
  history?: boolean;
}) {
  const t = locales[lang],
    tool = slug || "original",
    spec = tools[slug as keyof typeof tools],
    kind = spec?.[3];
  const [url, setUrl] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [jobs, setJobs] = useState<any[]>([]),
    [selected, setSelected] = useState<string[]>([]),
    [current, setCurrent] = useState(""),
    [upload, setUpload] = useState(!!slug),
    [source, setSource] = useState(""),
    [name, setName] = useState(""),
    [hosts, setHosts] = useState<string[]>([]),
    [text, setText] = useState(""),
    [qr, setQr] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [takeout, setTakeout] = useState(false);
  const [entries, setEntries] = useState<import("jszip").JSZipObject[]>([]);
  const generation = useRef(0);
  async function openArchive(file?: File) {
    const version = ++generation.current;
    setEntries([]);
    setError("");
    if (!file) return;
    try {
      if (file.size > 256 * 1024 * 1024)
        throw Error(
          "For archives over 256 MiB, unzip locally and upload one video.",
        );
      const Zip = (await import("jszip")).default;
      const zip = await Zip.loadAsync(await file.arrayBuffer());
      const videos = Object.values(zip.files).filter(
        (e) => !e.dir && /\.(mp4|mov|webm)$/i.test(e.name),
      );
      if (!videos.length) throw Error("No MP4, MOV or WebM videos found.");
      if (version === generation.current) setEntries(videos);
    } catch (e) {
      if (version === generation.current)
        setError(e instanceof Error ? e.message : "Invalid archive");
    }
  }
  let found = "";
  let watch = "";
  try {
    const link = new URL(url.trim().replaceAll("\\&", "&"));
    found = detect(link);
    if (found.startsWith("YouTube") && link.protocol === "https:") {
      const id =
        link.hostname === "youtu.be"
          ? link.pathname.slice(1)
          : link.pathname === "/watch"
            ? link.searchParams.get("v")
            : link.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/)?.[1];
      if (id && /^[\w-]{11}$/.test(id))
        watch = "https://www.youtube.com/watch?v=" + id;
    }
  } catch {}
  const restricted = !upload && !!found && found !== "Direct";
  const video = watch.slice(-11);
  const [localVideo, setLocalVideo] = useState("");
  const [failedVideo, setFailedVideo] = useState("");
  useEffect(() => {
    if (location.origin !== "http://127.0.0.1:3200") return;
    const id = new URLSearchParams(location.hash.slice(1)).get("video");
    if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
      setUrl("https://www.youtube.com/watch?v=" + id);
      setLocalVideo(id);
    }
  }, []);
  const [panel, setPanel] = useState<any>(null);
  const preview = panel?.video === video ? panel : null;
  useEffect(() => {
    setPanel(null);
    if (!watch || upload) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        await init();
        const f = new FormData();
        f.set("video", video);
        const data = await api("youtube", f);
        if (active) setPanel({ ...data, video });
      } catch {
        if (active) setPanel({ video, failed: true });
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [video, watch, upload]);
  async function refresh() {
    setJobs(await api("history"));
  }
  const pending = jobs.some((j) => ["queued", "processing","uploading"].includes(j.status));
  useEffect(() => {
    setSource(new URLSearchParams(location.search).get("source") || "");
    init()
      .then((s) => {
        setHosts(s.hosts);
        if (history) return refresh();
      })
      .catch((e) => setError(e.message));
  }, [history]);
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(
      () => refresh().catch((e) => setError(e.message)),
      1600,
    );
    return () => clearInterval(id);
  }, [pending]);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (restricted && !watch) return;
    setBusy(true);
    setError("");
    try {
      const f = new FormData(e.currentTarget);
      if (restricted && watch) {
        setFailedVideo("");
        const res = await fetch("/api/youtube-mp4", {
          method: "POST", headers: {"Content-Type":"text/plain"}, body: video
        });
        if (!res.ok) {
          if (isHosted(location.origin) &&
              [422, 503, 504].includes(res.status)) setFailedVideo(video);
          throw Error(await res.text());
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(await res.blob());
        a.download = video + ".mp4";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        return;
      }
      if (takeout) {
        const entry = entries[Number(f.get("entry"))];
        if (!entry) throw Error("Select a video first.");
        const video = await new Promise<Blob>((resolve, reject) => {
          let size = 0;
          const parts: BlobPart[] = [];
          const stream = (
            entry as typeof entry & {
              internalStream(
                type: "uint8array",
              ): import("jszip").JSZipStreamHelper<Uint8Array>;
            }
          ).internalStream("uint8array");
          stream
            .on("data", (chunk) => {
              size += chunk.length;
              if (size > 32 * 1024 * 1024) {
                stream.pause();
                reject(Error("Selected video exceeds 32 MiB."));
                return;
              }
              parts.push(new Uint8Array(chunk));
            })
            .on("error", reject)
            .on("end", () => resolve(new Blob(parts)))
            .resume();
        });
        f.set("a", video, "export.video");
        f.set("import", "youtube-export");
      }
      await init();
      if (source) f.set("source", source);
      if (!upload) f.set("url", url);
      if (kind === "text") f.set("a", new Blob([text]), "captions.srt");
      f.set("tool", tool);
      const result = await api("jobs", f);
      setCurrent(result.id);
      await refresh();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const shown = history
    ? jobs
    : restricted
      ? []
      : jobs.filter((j) => j.id === current);
  return (
    <div className="studio">
      {!history && (
        <form onSubmit={submit}>
          {!upload ? (
            <div className="search">
              <Link2 className="chain" size={24} />
              <input
                type="url"
                ref={input}
                required
                aria-label={t[4]}
                placeholder={t[4]}
                value={url}
                onChange={(e) => {
                  setError("");
                  setQr("");
                  setUrl(e.target.value);
                }}
              />
              <button
                type="button"
                className="paste"
                aria-label={url ? "Clear" : t[5]}
                onClick={async () => {
                  setError("");
                  if (url) setUrl("");
                  else
                    try {
                      setUrl((await navigator.clipboard.readText()).trim());
                    } catch {
                      input.current?.focus();
                      setError("Paste with Ctrl+V or your device menu.");
                    }
                }}
              >
                {url ? (
                  <X size={18} />
                ) : (
                  <>
                    <Clipboard size={17} />
                    <span>{t[5]}</span>
                  </>
                )}
              </button>
              {watch ? (
                <button className="primary" type="submit" disabled={busy}>
                  {busy ? "Downloading..." : "Download MP4"}
                </button>
              ) : (
                <button className="primary" disabled={busy || restricted}>
                  {busy ? (
                    <LoaderCircle className="animate-spin" />
                  ) : (
                    <ArrowDownToLine size={21} />
                  )}
                  {t[6]}
                </button>
              )}
            </div>
          ) : (
            <div className="editor">
              {takeout ? (
                <>
                  <label>
                    Google Takeout ZIP · 256 MiB max
                    <input
                      type="file"
                      accept=".zip"
                      required
                      disabled={busy}
                      onChange={(e) => openArchive(e.target.files?.[0])}
                    />
                  </label>
                  <label>
                    Video
                    <select name="entry" required defaultValue="">
                      <option value="">Choose a video</option>
                      {entries.map((v, i) => (
                        <option key={v.name} value={i}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <small>
                    Only the selected video is uploaded.{" "}
                    <a
                      href="https://takeout.google.com/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <u>Export my YouTube uploads</u>
                    </a>
                  </small>
                </>
              ) : source ? (
                <button type="button" onClick={() => setSource("")}>
                  Using a saved file · Change
                </button>
              ) : (
                <>
                  <label>
                    {t[7]}
                    <input
                      name="a"
                      type="file"
                      required={kind !== "text"}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file && kind === "text" && file.size < 500000)
                          setText(await file.text());
                      }}
                    />
                  </label>
                  {kind === "merge" && (
                    <label>
                      Second file
                      <input required name="b" type="file" />
                    </label>
                  )}
                </>
              )}
              {kind === "text" && (
                <textarea
                  required
                  placeholder="SRT / WebVTT"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              )}
              {spec && (
                <label>
                  Format
                  <select name="ext">
                    {spec[2].split(" ").map((x) => (
                      <option value={x} key={x}>
                        {x.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {(kind === "start" || kind === "range") && (
                <label>
                  Start (s)
                  <input
                    type="number"
                    name="start"
                    min="0"
                    defaultValue="0"
                    step="0.01"
                  />
                </label>
              )}
              {kind === "range" && (
                <label>
                  End (s)
                  <input
                    required
                    type="number"
                    name="end"
                    min="0.01"
                    step="0.01"
                  />
                </label>
              )}
              {["width", "speed", "volume"].includes(kind) && (
                <label>
                  {kind}
                  <input
                    type="number"
                    name={kind}
                    min={kind === "width" ? 16 : kind === "speed" ? 0.5 : 0.1}
                    max={kind === "width" ? 8192 : kind === "speed" ? 2 : 4}
                    step="any"
                    defaultValue={kind === "width" ? 720 : 1.5}
                  />
                </label>
              )}
              <button disabled={busy} className="primary">
                {busy ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <ArrowRight />
                )}
                {t[13]}
              </button>
            </div>
          )}
          {upload && watch && (
            <label>
              <input type="checkbox" name="video" value={video} /> Link this
              export to my video ({video}) for future downloads
            </label>
          )}
          {(upload || url) && !restricted && (
            <div className="consent">
              <label>
                <input type="checkbox" required name="rights" value="yes" />{" "}
                {t[11]}
              </label>{" "}
              · 32 MiB max
            </div>
          )}
          {restricted && watch && localVideo === video && (
            <p className="notice" role="status">Link received. Check the preview and click Download MP4 to save an authorized video on this computer.</p>
          )}
          {restricted && watch && error && failedVideo === video && (
            <section className="notice" role="alert">
              <p>{error}</p>
              <p>Already running Clipnest on this computer? Open the link locally, review it and click Download MP4.</p>
              <a className="primary" target="_blank" rel="noopener noreferrer"
                 href={"http://127.0.0.1:3200/en#video=" + video}>
                Open local downloader
              </a>
              <p>For your own uploads, you can also download from <a href="https://studio.youtube.com/" target="_blank" rel="noopener noreferrer"><u>YouTube Studio</u></a>.</p>
            </section>
          )}
          {restricted && watch && (
            <section className="notice ytcard" aria-live="polite">
              <a
                className="ytcover"
                href={watch}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  src={"https://i.ytimg.com/vi/" + video + "/hqdefault.jpg"}
                  alt="YouTube preview"
                  referrerPolicy="no-referrer"
                />
                <strong>{preview?.title || found}</strong>
                <small>{preview?.author}</small>
              </a>
              <div>
                <h3>
                  <ArrowDownToLine size={20} />{" "}
                  {lang === "hi" ? "डाउनलोड विकल्प" : "Download options"}
                </h3>
                {!preview ? (
                  <p>Checking your saved exports…</p>
                ) : preview.failed ? (
                  <p>Couldn’t check your files. Please retry.</p>
                ) : preview.files.length ? (
                  <>
                    <small>Your linked exports</small>
                    {preview.files.map((j: any) => (
                      <div className="ytrow" key={j.id}>
                        <b>{j.formats.ext.toUpperCase()}</b>
                        <span>
                          {j.formats.width && j.formats.height
                            ? j.formats.width + " × " + j.formats.height
                            : "Original"}
                        </span>
                        <span>{human(j.bytes)}</span>
                        <a className="primary" href={"/api/file?id=" + j.id}>
                          <ArrowDownToLine size={17} />
                          {t[6]}
                        </a>
                      </div>
                    ))}
                  </>
                ) : (
                  <>
                    <p>Download only videos you own or have permission to save.</p>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        setUpload(true);
                        setCurrent("");
                        setError("");
                        setSource("");
                      }}
                    >
                      <UploadCloud size={17} />{" "}
                      {lang === "hi" ? "अपनी वीडियो जोड़ें" : "Add my video"}
                    </button>
                  </>
                )}
              </div>
            </section>
          )}
          {restricted && !watch && (
            <p className="notice" role="status">
              {found} detected. Link downloads unavailable. Use an authorized
              export.
            </p>
          )}
          {!slug && (watch || upload) && (
            <button
              type="button"
              className="qr"
              disabled={busy}
              onClick={() => {
                generation.current++;
                setEntries([]);
                setUpload(true);
                setTakeout(!takeout);
                setSource("");
                setError("");
                setCurrent("");
              }}
            >
              {takeout ? "Use a single file" : "Import my YouTube Takeout ZIP"}
            </button>
          )}
          {!slug && (
            <div className="subline">
              <button
                type="button"
                onClick={() => {
                  setUpload(!upload);
                  generation.current++;
                  setTakeout(false);
                  setEntries([]);
                  setError("");
                  setSource("");
                  setQr("");
                }}
              >
                {upload ? <Link2 size={17} /> : <UploadCloud size={18} />}{" "}
                {upload ? "Use link" : t[7]}
              </button>
              <i />
              MP4, MOV, WebM <i />
              <details>
                <summary>Approved hosts</summary>
                <div>
                  {hosts.join(", ") ||
                    "No remote hosts enabled. Upload your own video."}
                </div>
              </details>
            </div>
          )}
        </form>
      )}
      {!history &&
        !slug &&
        !upload &&
        !url &&
        hosts.includes("interactive-examples.mdn.mozilla.net") && (
          <button
            className="qr"
            onClick={() =>
              setUrl(
                "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
              )
            }
          >
            Try a sample video <ArrowRight size={15} />
          </button>
        )}
      {error && !(restricted && watch && failedVideo === video) && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {history && <Account refresh={refresh} />}
      {history && !jobs.length && (
        <p>
          Temporary exports appear here after submission.{" "}
          <a href={"/" + lang + "/tools"}>{t[9]}</a>
        </p>
      )}
      {history && selected.length > 0 && (
        <a
          className="primary"
          href={"/api/zip?" + selected.map((x) => "id=" + x).join("&")}
        >
          <Archive />
          ZIP ({selected.length})
        </a>
      )}
      {shown.map((j) => {
        const m = j.formats;
        return (
          <motion.article
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="result"
            key={j.id}
          >
            <div className="row">
              {history && j.status === "ready" && (
                <input
                  aria-label="Select for ZIP"
                  type="checkbox"
                  checked={selected.includes(j.id)}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...selected, j.id]
                        : selected.filter((x) => x !== j.id),
                    )
                  }
                />
              )}
              <strong>
                {m?.title || j.tool} · {j.platform}
              </strong>
              <span role="status">{j.status}</span>
              {["processing","uploading"].includes(j.status)&&<progress aria-label={j.status}/>}
              <button
                aria-label="Cancel or delete"
                onClick={async () => {
                  try {
                    await api("cancel?id=" + j.id, new FormData());
                    setSelected(selected.filter((x) => x !== j.id));
                    await refresh();
                  } catch (e: any) {
                    setError(e.message);
                  }
                }}
              >
                <Trash2 size={18} />
              </button>
            </div>
            {j.error && <p>{j.error}</p>}
            {m && j.status === "ready" && (
              <>
                {!history &&
                  m.video &&
                  ["mp4", "webm", "mov"].includes(m.ext) && (
                    <video
                      controls
                      preload="metadata"
                      src={"/api/preview?id=" + j.id}
                    />
                  )}
                <p>
                  {[
                    m.creator,
                    m.ext.toUpperCase(),
                    m.width && m.width + " × " + m.height,
                    m.duration && m.duration.toFixed(1) + " s",
                    m.fps && m.fps.toFixed(2) + " fps",
                    human(j.bytes),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <div className="row">
                  {!history && (
                    <input
                      placeholder="Filename"
                      aria-label="Filename"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  )}
                  <a
                    className="primary"
                    href={
                      "/api/file?id=" +
                      j.id +
                      "&name=" +
                      encodeURIComponent(name)
                    }
                  >
                    <ArrowDownToLine size={18} />
                    {t[6]}
                  </a>
                  {m.video && (
                    <>
                      <a href={"/" + lang + "/video-converter?source=" + j.id}>
                        Convert
                      </a>
                      {m.audio && (
                        <a href={"/" + lang + "/video-to-mp3?source=" + j.id}>
                          MP3
                        </a>
                      )}
                      <a href={"/" + lang + "/video-cutter?source=" + j.id}>
                        Trim
                      </a>
                    </>
                  )}
                </div>
                <TemporaryLink id={j.id}/>
                <small>Expires {new Date(j.expires).toLocaleString()}</small>
              </>
            )}
          </motion.article>
        );
      })}
      {!history && url && found === "Direct" && url.startsWith("https://") && (
        <button
          className="qr"
          onClick={async () => {
            try {
              setQr(await (await import("qrcode")).toDataURL(url));
            } catch {
              setError("Link too long");
            }
          }}
        >
          <QrCode size={16} />
          Share source link
        </button>
      )}
      {qr && url && (
        <button onClick={() => setQr("")}>
          <img alt="Source QR" src={qr} />
        </button>
      )}
    </div>
  );
}
export function Report({ type }: { type: string }) {
  const [msg, set] = useState("");
  return (
    <form
      className="editor"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        try {
          await init();
          await api("report", new FormData(form));
          form.reset();
          set("Received for review.");
        } catch (e: any) {
          set(e.message);
        }
      }}
    >
      <input
        type="hidden"
        name="type"
        value={type === "dmca" ? "copyright" : type}
      />
      <textarea required maxLength={2000} name="message" aria-label="Message" />
      <button className="primary">Submit</button>
      {msg}
    </form>
  );
}
export function Sponsor() {
  const [ad, set] = useState("");
  useEffect(() => {
    init()
      .then((s) => set(s.sponsor))
      .catch(() => {});
  }, []);
  return ad ? <aside className="wrap">Sponsored ? {ad}</aside> : null;
}
function Account({ refresh }: { refresh: () => Promise<void> }) {
  const [user, set] = useState<any>({}),
    [msg, notice] = useState("");
  async function account(f?: FormData) {
    try {
      await init();
      if (f) {
        await api("account", f);
        location.reload();
        return;
      }
      set(await api("account"));
    } catch (e: any) {
      notice(e.message);
    }
  }
  useEffect(() => {
    account();
  }, []);
  return (
    <>
      <details>
        <summary>Member access {user.email}</summary>
        <form
          className="editor"
          onSubmit={(e) => {
            e.preventDefault();
            account(new FormData(e.currentTarget));
          }}
        >
          {user.email ? (
            <>
              {user.plan} ? {user.credits} credits
              <input type="hidden" name="logout" value="yes" />
            </>
          ) : (
            <input
              name="token"
              required
              type="password"
              placeholder="Member key"
            />
          )}
          <button className="primary">
            {user.email ? "Sign out" : "Sign in"}
          </button>
        </form>
      </details>
      <details>
        <summary>Batch download ? up to five approved links</summary>
        <form
          className="editor"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const urls = Array.from(
              new Set(String(f.get("links")).trim().split(/\s+/)),
            );
            if (urls.length > 5) {
              notice("Up to five links per batch.");
              return;
            }
            const results: string[] = [];
            for (const url of urls) {
              const job = new FormData();
              job.set("url", url);
              job.set("tool", "original");
              job.set("rights", "yes");
              try {
                await api("jobs", job);
                results.push("Queued");
              } catch (e: any) {
                results.push(e.message);
              }
              notice(results.join(" / "));
            }
            await refresh();
          }}
        >
          <textarea
            name="links"
            placeholder="One HTTPS link per line"
            required
          />
          <label>
            <input type="checkbox" required /> I have permission for all files.
          </label>
          <button className="primary">Queue batch</button>
        </form>
      </details>
      <p role="status">{msg}</p>
    </>
  );
}
export function Admin() {
  const [data, set] = useState<any>(),
    [error, err] = useState(""),
    [page, paginate] = useState(0);
  async function load(form?: FormData, n = page) {
    try {
      err("");
      await init();
      if (form) {
        const response = await api(form.has("token") ? "login" : "admin", form);
        err(response.token ? "Copy this key now: " + response.token : "Saved");
      }
      set(await api("admin?page=" + n));
      paginate(n);
    } catch (e: any) {
      err(e.message);
      if (e.message.includes("Sign in")) set(null);
    }
  }
  useEffect(() => {
    load();
  }, []);
  function act(key: string, value: string) {
    const f = new FormData();
    f.set("key", key);
    f.set("value", value);
    load(f);
  }
  return (
    <section className="admin">
      {error && <p>{error}</p>}
      {!data ? (
        <form
          className="editor"
          onSubmit={(e) => {
            e.preventDefault();
            load(new FormData(e.currentTarget));
          }}
        >
          <input
            required
            type="password"
            name="token"
            placeholder="Admin token"
          />
          <button className="primary">Sign in</button>
        </form>
      ) : (
        <>
          <div className="row">
            <button onClick={() => load()}>Refresh</button>
            <button onClick={() => act("logout", "")}>Sign out</button>
          </div>
          <Ops d={data} send={load} />
          <div className="row">
            <button disabled={!page} onClick={() => load(undefined, page - 1)}>
              Previous
            </button>
            {page + 1}
            <button
              disabled={data.recent.length < 20}
              onClick={() => load(undefined, page + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </section>
  );
}
