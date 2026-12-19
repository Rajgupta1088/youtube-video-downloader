"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  Check,
  Clipboard,
  Link2,
  Music2,
  LoaderCircle,
  X,
  ExternalLink,
  Film,
  ShieldCheck,
} from "lucide-react";
import { mediaLink, choices } from "../lib/media-link.mjs";
import { locales } from "../lib/copy";

export function DownloadPanel({ lang }: { lang: string }) {
  const [url, update] = useState("");
  const [mode, choose] = useState("720");
  const [busy, loading] = useState(false);
  const [error, fail] = useState("");
  const [handoff, offer] = useState(false);
  const [success, done] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const current = useRef<AbortController | null>(null);
  const link = mediaLink(url);
  const t = locales[lang];
  const audio = mode === "mp3";
  const hi = lang === "hi";
  function reset() {
    fail("");
    offer(false);
    done("");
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
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    reset();
    if (!link) {
      fail(
        "Paste an HTTPS link to a YouTube video, Instagram post or reel, Facebook video or TikTok.",
      );
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    loading(true);
    try {
      const response = await fetch("/api/youtube-mp4", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link.url, mode }),
        signal: controller.signal,
      });
      if (!response.ok) {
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
      const blob = await response.blob();
      if (
        !blob.size ||
        !blob.type.startsWith(audio ? "audio/mpeg" : "video/mp4")
      )
        throw Error("No media received. Try another public link.");
      const a = document.createElement("a");
      a.download = link.id + (audio ? ".mp3" : ".mp4");
      a.href = URL.createObjectURL(blob);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      done(
        "Sent to your browser · " +
          a.download +
          " · " +
          (blob.size / 1048576).toFixed(1) +
          " MiB",
      );
    } catch (err) {
      fail(
        controller.signal.aborted
          ? "Download cancelled."
          : err instanceof Error
            ? err.message
            : "Could not start the download.",
      );
    } finally {
      loading(false);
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
      <div className="deckrow">
        <div role="group" aria-label="Output format" className="formats">
          {choices.map((m, i) => (
            <button
              type="button"
              disabled={busy}
              key={m}
              aria-pressed={mode === m}
              onClick={() => {
                choose(m);
                reset();
              }}
            >
              {m === "mp3" ? (
                <Music2 size={17} />
              ) : i === 0 ? (
                <Film size={17} />
              ) : null}
              {["720p", "1080p", "4K", "MP3"][i]}
            </button>
          ))}
        </div>
        <button className="saveclip" type="submit" disabled={busy}>
          {busy ? (
            <>
              <LoaderCircle className="animate-spin" size={19} />
              Preparing…
            </>
          ) : (
            <>
              <ArrowDownToLine size={20} />
              {t[6]} {audio ? "MP3" : "MP4"}
            </>
          )}
        </button>
      </div>
      <div className="deckmeta">
        <span>
          {audio
            ? "MP3 · 192 kbps"
            : mode === "720"
              ? "MP4 · Up to 720p"
              : "MP4 · " + mode + "p when available"}
        </span>
        <span>30 min max · 128 MiB</span>
      </div>
      {busy && (
        <div role="status" className="deckstatus">
          Processing {link?.site} media{" "}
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
      {success && (
        <div className="deckstatus" role="status">
          <Check size={16} />
          {success}
        </div>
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
