"use client";
import { validDownloadPath } from "../lib/download-path.mjs";
import { downloadCandidates } from "../lib/auto-download.mjs";
import {backgroundLink} from "../lib/background-client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  Clipboard,
  Link2,
  LoaderCircle,
  X,
  ExternalLink,
  Film,
  ShieldCheck,
} from "lucide-react";
import { mediaLink, choices } from "../lib/media-link.mjs";
import { locales } from "../lib/copy";
import { isHosted } from "../lib/site-origins.mjs";

const desktop = "http://127.0.0.1:3200";
function requestMedia(local: boolean, body: string, signal: AbortSignal) {
  return fetch((local ? desktop : "") + "/api/youtube-mp4", {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(local ? { "X-Clipnest-Local": "1" } : {}),
    },
    body,
    signal,
  });
}

type Ticket = {
  revoke?: string;
  path: string;
  name: string;
  size: number;
  expires: number;
  height?: number;
};
type Variant = {
  mode: string;
  label: string;
  height: number | null;
  bytes: number | null;
  exact: boolean;
  silent: boolean;
};
type Info = {
  background?: boolean;
  title: string;
  author: string;
  duration?: number;
  rows: Variant[];
  listed: Ticket[];
  notice?: string;
};
function sizeLabel(n: number) {
  return n < 1048576
    ? (n / 1024).toFixed(1) + " KiB"
    : (n / 1048576).toFixed(2) + " MiB";
}
function durationLabel(n: number) {
  const secs = Math.round(n);
  return Math.floor(secs / 60) + ":" + String(secs % 60).padStart(2, "0");
}
export function DownloadPanel({ lang }: { lang: string }) {
  const [url, update] = useState("");
  const [mode, choose] = useState("720");
  const [busy, loading] = useState(false);
  const [authorized,setAuthorized]=useState(false);
  const [error, fail] = useState("");
  const [handoff, offer] = useState(false);
  const [ready, setReady] = useState<Ticket | null>(null);
  const [files, setFiles] = useState<Record<string, Ticket>>({});
  const [info, setInfo] = useState<Info | null>(null);
  const [checking, setChecking] = useState(false);
  const [refresh, scan] = useState(0);
  const [listPublic, setPublic] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [transferError, setTransferError] = useState("");
  const [confirmed, confirmShare] = useState(false);
  const localOnly =
    !!ready &&
    ready.path.startsWith("/") &&
    typeof window !== "undefined" &&
    location.origin === "http://127.0.0.1:3200";
  async function share() {
    if (!ready || !localOnly || !confirmed || sharing) return;
    setSharing(true);
    setTransferError("");
    try {
      const response = await fetch("/api/share", {
        method: "POST",
        headers: {
          "x-share-confirmed": "yes",
          ...(listPublic && link?.site === "YouTube"
            ? { "x-list-youtube": String(ready.height || 0) }
            : {}),
        },
        body: ready.path.includes("&sign=") ? ready.path : ready.path.split("request=")[1],
      });
      if (!response.ok)
        throw Error((await response.text()).slice(0, 140) || "Sharing failed.");
      const shared = await response.json();
      setReady(shared);
      setFiles((prev) => ({ ...prev, [mode]: shared }));
      setCopied(false);
    } catch (e) {
      setTransferError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setSharing(false);
    }
  }
  const [copied, setCopied] = useState(false);
  async function revokeLink(ticket: Ticket) {
    if(!ticket.revoke || !validDownloadPath(ticket.path)) return;
    setTransferError("");
    setSharing(true);
    try {
      const response=await fetch(ticket.path,{method:"DELETE",redirect:"error",headers:{"X-Revoke":ticket.revoke}});
      if(!response.ok) throw Error();
      setFiles(prev=>Object.fromEntries(Object.entries(prev).filter(([,item])=>item.path!==ticket.path)));
      dialog.current?.close();
      setReady(null);
    } catch {
      setTransferError("Could not revoke the link. Check the connection and try again.");
    } finally {setSharing(false)}
  }
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ready) dialog.current?.showModal();
  }, [ready]);
  const input = useRef<HTMLInputElement>(null);
  const current = useRef<AbortController | null>(null);
  const link = mediaLink(url);
  const t = locales[lang];
  const audio = mode === "mp3";
  const hi = lang === "hi";
  function reset() {
    fail("");
    offer(false);
    setReady(null);
    setPublic(false);
    confirmShare(false);
    setTransferError("");
    setCopied(false);
  }
  useEffect(() => {
    if (location.origin === "http://127.0.0.1:3200") {
      const q = new URLSearchParams(location.hash.slice(1));
      const value = mediaLink(
        q.get("url") || "https://youtu.be/" + (q.get("video") || ""),
      );
      if (value) update(value.url);
      const m = q.get("mode");
      if (m && choices.includes(m)) choose(m);
    }
    return () => current.current?.abort();
  }, []);
  const source = link?.url;
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!retry) return;
    const timer = setTimeout(() => setRetry(retry - 1), 1000);
    return () => clearTimeout(timer);
  }, [retry]);
  const [hosted, setHosted] = useState(false);
  const [local, setLocal] = useState(false);
  const explicitOnline = useRef(false);
  useEffect(() => {
    if (!isHosted(location.origin)) return;
    setHosted(true);
    try {
      const saved = localStorage.getItem("clipnest.processor");
      explicitOnline.current = saved === "online";
      setLocal(saved === "desktop");
    } catch { /* Storage may be disabled. */ }
  }, []);
  function changeProcessor(desktopEnabled: boolean) {
    explicitOnline.current = !desktopEnabled;
    reset();
    setFiles({});
    setInfo(null);
    setChecking(!!source);
    setLocal(desktopEnabled);
    try {
      localStorage.setItem("clipnest.processor", desktopEnabled ? "desktop" : "online");
    } catch { /* Keep the selection for this page. */ }
  }
  useEffect(() => {
    setInfo(null);
    setAuthorized(false);
    setChecking(!!source);
    setFiles({});
    reset();
    setRetry(0);
    if (!source) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const body = JSON.stringify({ url: source, action: "inspect" });
        if (!local && !explicitOnline.current && isHosted(location.origin) &&
            mediaLink(source)?.site === "YouTube" && navigator.permissions) {
          const access = await navigator.permissions.query({
            name: "local-network-access" as PermissionName,
          }).catch(() => null);
          if (ctrl.signal.aborted) return;
          if (access?.state === "granted") {
            // Probe the paired app without sending a video or starting an inspection.
            const probe = await fetch(desktop + "/api/youtube-mp4?health=1", {
              method: "POST", credentials: "omit", redirect: "error",
              headers: { "X-Clipnest-Local": "1", "Content-Type": "application/json" },
              body: "{}", signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(2000)]),
            }).catch(() => null);
            if (ctrl.signal.aborted) return;
            // Older paired installations return a CORS-enabled validation error.
            if (probe?.status === 204 || (probe?.status === 400 &&
                (await probe.text()) === "Use a supported public video link and format.")) {
              setLocal(true);
              return;
            }
          }
        }
        const res = await requestMedia(local, body, ctrl.signal);
        if (ctrl.signal.aborted) return;
        setRetry(Number(res.headers.get("Retry-After")) || 0);
        if (!res.ok) {
          if (!local && isHosted(location.origin) && [429, 503, 504].includes(res.status))
            offer(true);
          const message = await res.text();
          throw Error(
            message.includes("<")
              ? "Could not read this video."
              : message.slice(0, 200),
          );
        }
        const data: Info = await res.json();
        data.background=!local&&res.headers.get("X-Background-Jobs")==="1";
        if (ctrl.signal.aborted) return;
        setInfo(data);
        if (!data.rows.length && !data.listed.length) {
          if (!local && isHosted(location.origin) && data.notice) {
            fail(data.notice + " If Clipnest is running on this PC, select Use this computer.");
            offer(true);
            return;
          }
          fail(data.notice || "No compatible media formats were found.");
          offer(location.protocol === "https:");
        }
      } catch (err) {
        if (!ctrl.signal.aborted) {
          fail(
            local && err instanceof TypeError
              ? "Start the updated Clipnest app on this computer and allow local network access, or open the local downloader below."
              : err instanceof Error ? err.message : "Could not inspect this link.",
          );
          offer(location.protocol === "https:");
        }
      } finally {
        if (!ctrl.signal.aborted) setChecking(false);
      }
    }, 650);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [source, refresh, local]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (checking || busy || retry) return;
    if (info?.rows.length || info?.listed.length) return;
    if (link) {
      scan((n) => n + 1);
      return;
    }
    await prepare(mode);
  }
  const [progress, setProgress] = useState("");
  const automatic: Variant[] = downloadCandidates(info?.rows ?? []);
  async function prepare(
    selected: string,
    height?: number | null,
    all = false,
  ) {
    if (busy) return;
    reset();
    if(info?.rows.length && !authorized){
      fail("Confirm permission before requesting a download.");
      return;
    }
    if (!link) {
      fail(
        "Paste an HTTPS link to a YouTube video, Instagram post or reel, Facebook video or TikTok.",
      );
      return;
    }
    const auto = selected === "auto" && !all;
    const jobs = auto ? automatic : all
      ? (info?.rows || []).filter(
          (row) =>
            !(row.exact && row.bytes && row.bytes > 134217728) &&
            !(files[row.mode]?.expires > Date.now()),
        )
      : [{ mode: selected, height }];
    if (!jobs.length) return;
    const controller = new AbortController();
    current.current = controller;
    loading(true);
    const skipped: string[] = [];
    try {
      let nextTime = 0;
      for (const [index, job] of jobs.entries()) {
        const selected = job.mode;
        const height = job.height;
        choose(selected);
        setProgress(auto ? height + "p" : all ? index + 1 + " of " + jobs.length : "");
        if (auto && files[selected]?.expires > Date.now()) {
          setReady(files[selected]);
          break;
        }
        while (Date.now() < nextTime && !controller.signal.aborted)
          await new Promise((r) => setTimeout(r, 200));
        controller.signal.throwIfAborted();
        nextTime = Date.now() + 5400;
        try {
          const response = info?.background ? await backgroundLink(link.url,selected,controller.signal,setProgress) : await requestMedia(local, JSON.stringify({
              url: link.url,
              mode: selected,
              delivery: "link",
            }), controller.signal);
          if (!response.ok) {
            if (auto && response.status === 413 && index + 1 < jobs.length) {
              await response.body?.cancel();
              continue;
            }
            offer(
              location.protocol === "https:" &&
                [422, 503, 504].includes(response.status),
            );
            const message = await response.text();
            throw Error(
              message.length < 250 && !message.includes("<")
                ? message
                : "The server could not finish this download. Try a shorter video.",
            );
          }
          const result = await response.json();
          if (!validDownloadPath(result.path) && !(info?.background && typeof result.path==="string" &&
            /^\/api\/download\?job=[a-f0-9-]{36}&request=[a-f0-9]{48}&expire_ts=\d{10}&title=clipnest\.(mp4|mp3)&sign=[a-f0-9]{64}$/.test(result.path)))
            throw Error("Invalid download link.");
          const ticket = { ...result, path: (local ? desktop : "") + result.path, height: height || 0 };
          setFiles((prev) => ({ ...prev, [selected]: ticket }));

          if (!all) {
            setReady(ticket);
            break;
          }
        } catch (error) {
          if (!all || controller.signal.aborted) throw error;
          skipped.push(
            selected === "mp3" ? "MP3" : height ? height + "p" : "MP4",
          );
          if (
            error instanceof Error &&
            /verification|restricted|busy|storage/.test(error.message)
          )
            throw error;
        }
      }
      if (skipped.length)
        fail(
          "Not available: " +
            skipped.join(", ") +
            ". Try individual formats for details.",
        );
    } catch (err) {
      fail(
        controller.signal.aborted
          ? "Processing cancelled."
          : err instanceof Error
            ? err.message
            : "Could not prepare the download.",
      );
    } finally {
      loading(false);
      setProgress("");
      current.current = null;
    }
  }
  return (
    <form className="deck" onSubmit={submit}>
      <div className="deckhead">
        <span>{hi ? "वीडियो लिंक" : "Video link"}</span>
        <span>{link?.site || "HTTPS"}</span>
      </div>
      <div className="deckfield">
        <Link2 size={21} />
        <input
          ref={input}
          dir="ltr"
          aria-label={t[4]}
          autoComplete="off"
          inputMode="url"
          placeholder={t[4]}
          disabled={busy}
          value={url}
          onChange={(e) => {
            reset();
            update(e.target.value);
          }}
        />
        <button
          type="button"
          disabled={busy}
          aria-label={url ? "Clear" : t[5]}
          onClick={async () => {
            reset();
            if (url) update("");
            else
              try {
                update((await navigator.clipboard.readText()).trim());
              } catch {
                fail("Use Ctrl+V or your device paste menu.");
              }
            input.current?.focus();
          }}
        >
          {url ? (
            <X size={18} />
          ) : (
            <>
              <Clipboard size={16} />
              {t[5]}
            </>
          )}
        </button>
      </div>
      {hosted && (
        <label style={{display:"flex", alignItems:"center", gap:10, marginTop:16, flexWrap:"wrap"}}>
          <input type="checkbox" checked={local} disabled={busy}
            onChange={(e) => changeProcessor(e.target.checked)} />
          <strong>Use this computer</strong>
          <small>{local ? "Processing on this PC" : "Requires Clipnest running on this PC"}</small>
        </label>
      )}
      {checking ? (
        <div className="scanline" role="status">
          <LoaderCircle className="animate-spin" size={19} />
          {local ? "Checking formats on this computer..." : "Checking video and available formats..."}
        </div>
      ) : null}
      {info && link && (
        <section className="mediaInfo">
          <div className="mediaTitle">
            {link.site === "YouTube" && (
              <img
                alt=""
                src={"https://i.ytimg.com/vi/" + link.id + "/hqdefault.jpg"}
                referrerPolicy="no-referrer"
              />
            )}
            <div>
              <h3>{info.title || link.site}</h3>
              <small>
                {[
                  info.author,
                  info.duration ? durationLabel(info.duration) : null,
                ]
                  .filter(Boolean)
                  .join(" / ")}
              </small>
            </div>
          </div>
          {!!info.listed.length && <h4>Owner-approved downloads</h4>}
          {info.listed.map((item) => (
            <div className="mediaRow" key={item.path}>
              <strong>
                {item.name.endsWith(".mp3") ? "MP3" : "MP4"}{" "}
                {item.height ? item.height + "p" : ""}
              </strong>
              <span>
                {sizeLabel(item.size)}
                <small>{item.size.toLocaleString()} bytes</small>
              </span>
              <button
                type="button"
                onClick={() => {
                  reset();
                  choose(item.name.endsWith(".mp3") ? "mp3" : "720");
                  setReady(item);
                }}
              >
                View link
              </button>
            </div>
          ))}
          {info.rows.length>0 && <label className="consent">
            <input type="checkbox" disabled={busy} checked={authorized} onChange={e=>setAuthorized(e.target.checked)}/>
            I own this media or have permission to download it.
          </label>}
          {link?.site === "YouTube" && automatic.length > 0 && (
            <button
              type="button"
              className="saveclip"
              disabled={busy}
              onClick={() => void prepare("auto")}
            >
              <ArrowDownToLine size={18} />
              {hi ? "Download link banayein" : "Get download link"} (MP4 · ≤{automatic[0].height}p)
            </button>
          )}
          {info.rows.length > 1 && (
            <div className="allSizes">
              <button
                type="button"
                disabled={
                  busy ||
                  info.rows.every(
                    (r) =>
                      files[r.mode]?.expires > Date.now() ||
                      !!(r.exact && r.bytes && r.bytes > 134217728),
                  )
                }
                onClick={() => void prepare(mode, 0, true)}
              >
                Prepare all links
              </button>
              <small>
                Processes each format for exact sizes. May take several minutes.
                Each link shows its expiry time.
              </small>
            </div>
          )}
          {info.rows.length > 0 && <h4>Available formats</h4>}
          {info.rows.map((row) => {
            const f = files[row.mode];
            const made = f && f.expires > Date.now() ? f : null;
            const bytes = made?.size ?? row.bytes;
            const exact = !!made || row.exact;
            const large = !made && row.exact && !!bytes && bytes > 134217728;
            return (
              <div key={row.mode} className="mediaRow">
                <strong>
                  {row.mode === "mp3" ? "MP3" : "MP4"}{" "}
                  <small>
                    {row.label}
                    {row.silent ? " / silent" : ""}
                  </small>
                </strong>
                <span>
                  {bytes
                    ? (exact ? "" : "~ ") + sizeLabel(bytes)
                    : "Size pending"}
                  <small>
                    {bytes && exact
                      ? bytes.toLocaleString() + " bytes"
                      : bytes
                        ? "Estimated"
                        : "After processing"}
                  </small>
                </span>
                <button
                  type="button"
                  disabled={busy || large}
                  onClick={() => {
                    if (made) {
                      reset();
                      choose(row.mode);
                      setReady(made);
                    } else void prepare(row.mode, row.height);
                  }}
                >
                  {large
                    ? "Over limit"
                    : busy && mode === row.mode
                      ? "Preparing..."
                      : made
                        ? "View link"
                        : t[6]}
                </button>
              </div>
            );
          })}
        </section>
      )}
      {!checking && !info && !error && (
        <button type="submit" className="saveclip scanbutton" disabled={busy}>
          <Film size={18} />
          {hi ? "Formats dekhein" : "Check formats"}
        </button>
      )}
      {link && !checking && (error || info) && (
        <button
          type="button"
          className="rescan"
          disabled={busy || retry > 0}
          onClick={() => scan((n) => n + 1)}
        >
          {retry ? "Retry in " + retry + "s" : "Refresh formats"}
        </button>
      )}
      {local && <div className="deckstatus">
        Downloads and links work only on this computer.{" "}
        <button type="button" disabled={busy} onClick={() => changeProcessor(false)}>Retry online</button>
      </div>}
      <div className="deckmeta">
        <span>MP4 / MP3</span>
        <span>60 min max / 128 MiB</span>
      </div>
      {busy && (
        <div role="status" className="deckstatus">
          Processing {link?.site} media {progress}{" "}
          <button type="button" onClick={() => current.current?.abort()}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <div className="deckstatus" role="alert">
          {error}
          {handoff && link && (
            <div className="handoff">
              {!local && isHosted(location.origin) && (
                <button type="button" className="reopen" disabled={busy}
                  onClick={() => changeProcessor(true)}>
                  Use this computer
                </button>
              )}
              {link.site === "YouTube" && (
                <a
                  href="https://studio.youtube.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  Export your uploads in YouTube Studio{" "}
                  <ExternalLink size={14} />
                </a>
              )}
              <a
                href={
                  "http://127.0.0.1:3200/en#" +
                  new URLSearchParams({ url: link.url, mode })
                }
                target="_blank"
                rel="noreferrer"
              >
                Open local downloader <ExternalLink size={14} />
              </a>
              <small>Requires Clipnest running on this computer.</small>
            </div>
          )}
        </div>
      )}
      {ready && link && (
        <>
          <button
            type="button"
            className="reopen"
            onClick={() => dialog.current?.showModal()}
          >
            View download link
          </button>
          <dialog
            className="readyClip"
            ref={dialog}
            aria-labelledby="readyTitle"
            onCancel={(e) => {
              if (sharing) e.preventDefault();
            }}
          >
            <button
              type="button"
              className="closeClip"
              aria-label="Close"
              disabled={sharing}
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
            <span className="doneClip">
              <Check size={24} />
            </span>
            <h2 id="readyTitle">
              {audio ? "Your audio is ready" : "Your video is ready"}
            </h2>
            <div className="clipDetails">
              {link.site === "YouTube" && (
                <img
                  alt=""
                  src={"https://i.ytimg.com/vi/" + link.id + "/hqdefault.jpg"}
                  referrerPolicy="no-referrer"
                />
              )}
              <div>
                <strong>{ready.name}</strong>
                <p>
                  {link.site} / {ready.height ? ready.height + "p / " : ""}{sizeLabel(ready.size)} /{" "}
                  {ready.size.toLocaleString()} bytes
                </p>
              </div>
            </div>
            <a className="saveclip" href={ready.path} download={ready.name}>
              <ArrowDownToLine size={20} />
              Download Now
            </a>
            {ready.path.startsWith("/api/download?") && (
              <a
                className="copyClip"
                href={ready.path.replace("/api/download?", "/api/play?")}
                target="_blank"
                rel="noreferrer"
              >
                Play in browser
              </a>
            )}
            {localOnly ? (
              <section className="shareBox">
                <label>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    disabled={sharing}
                    onChange={(e) => confirmShare(e.target.checked)}
                  />{" "}
                  I have permission to upload this file to Clipnest and share it
                  until the link expires. Anyone with the link can download it.
                </label>
                {link.site === "YouTube" && (
                  <label className="listingConsent">
                    <input
                      type="checkbox"
                      checked={listPublic}
                      disabled={sharing}
                      onChange={(e) => setPublic(e.target.checked)}
                    />{" "}
                    Also list this file publicly until expiry when visitors
                    paste this YouTube URL.
                  </label>
                )}
                <button
                  type="button"
                  className="copyClip"
                  disabled={!confirmed || sharing}
                  onClick={share}
                >
                  {sharing ? (
                    <>
                      <LoaderCircle size={17} className="animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Link2 size={17} />
                      Create share link
                    </>
                  )}
                </button>
              </section>
            ) : (
              <>
                <input
                  readOnly
                  className="shareUrl"
                  aria-label="Download link"
                  onFocus={(e) => e.target.select()}
                  value={new URL(ready.path, location.origin).href}
                />
                <button
                  type="button"
                  className="copyClip"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(
                        new URL(ready.path, location.origin).href,
                      );
                      setCopied(true);
                    } catch {
                      window.prompt(
                        "Copy download link",
                        new URL(ready.path, location.origin).href,
                      );
                    }
                  }}
                >
                  {copied ? <Check size={17} /> : <Link2 size={17} />}
                  {copied ? "Link copied" : "Copy link"}
                </button>
              </>
            )}
            {ready.revoke && validDownloadPath(ready.path) && (
              <button type="button" className="copyClip" disabled={sharing}
                onClick={()=>void revokeLink(ready)}>Revoke link</button>
            )}
            {transferError && <p role="alert">{transferError}</p>}
            <p>
              {localOnly
                ? "Your file is currently local."
                : "Anyone with the link can download this file."}{" "}
              Expires at {new Date(ready.expires).toLocaleTimeString()}.
            </p>
          </dialog>
        </>
      )}
      <div className="decknote">
        <ShieldCheck size={15} />
        {hi
          ? "केवल अपनी या अनुमति वाली वीडियो डाउनलोड करें।"
          : "Only download media you own or have permission to save."}
      </div>
    </form>
  );
}
