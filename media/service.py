import hmac
import json
import math
import os
import subprocess
import tempfile
from pathlib import Path

import av
import imageio_ffmpeg
from PIL import Image
from flask import Flask, request, Response
from waitress import serve

app = Flask(__name__, static_folder=None)
LIMIT = 32 * 1024**2
app.config["MAX_CONTENT_LENGTH"] = LIMIT + 65536
SECRET = os.environ["MEDIA_SECRET"]
FF = imageio_ffmpeg.get_ffmpeg_exe()
Image.MAX_IMAGE_PIXELS = 25000000


def inspect(path):
    with path.open("rb") as src:
        header = src.read(128)
    if header[4:8] == b"ftyp":
        kind = "mov"
    elif header.startswith(b"\x1aE\xdf\xa3"):
        kind = "matroska"
    elif header.startswith(b"RIFF") and header[8:12] == b"WAVE":
        kind = "wav"
    elif header.startswith((b"ID3", b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")):
        kind = "mp3"
    elif header.startswith(b"fLaC"):
        kind = "flac"
    elif header.startswith(b"OggS"):
        kind = "ogg"
    else:
        raise ValueError()
    with av.open(str(path), format=kind, options={"protocol_whitelist":"file", "enable_drefs":"0"}) as f:
        v = next((s for s in f.streams.video if not s.disposition.attached_pic & s.disposition), None)
        if len(f.streams)>12 or (v and v.width*v.height>34000000):
            raise ValueError()
        duration = f.duration / av.time_base if f.duration else None
        if duration and not 0 < duration <= 1800:
            raise ValueError()
        ext = kind
        if kind == "mov":
            ext = "mov" if header[8:12] == b"qt  " else "mp4"
        if kind == "matroska":
            ext = "webm" if b"webm" in header else "mkv"
        return dict(ext=ext, duration=duration, video=bool(v), audio=bool(f.streams.audio),
                    width=v.width if v else None, height=v.height if v else None,
                    fps=float(v.average_rate) if v and v.average_rate else None,
                    creator=f.metadata.get("artist","")[:120],title=f.metadata.get("title","")[:120],
                    codecs=[s.codec_context.name for s in f.streams if s.codec_context], demux=kind)


def process(folder, tool, ext):
    a, b = folder/"a", folder/"b"
    request.files["a"].save(a)
    out = folder/("result."+ext)
    def number(key, low, high):
        val = float(request.form[key])
        if not math.isfinite(val) or not low <= val <= high:
            raise ValueError()
        return val

    if tool.startswith("image-"):
        if ext not in ("webp","jpg","png"):
            raise ValueError()
        with Image.open(a, formats=["PNG","JPEG","WEBP"]) as im:
            if im.width*im.height>25000000:
                raise ValueError()
            if tool=="image-resizer":
                im.thumbnail((int(number("width",16,8192)),im.height))
            if ext=="jpg":
                im=im.convert("RGB")
            im.save(out,quality=65 if tool=="image-compressor" else 90,optimize=True)
        return out,dict(ext=ext,width=im.width,height=im.height)

    if tool=="subtitle-tools":
        if a.stat().st_size>500000 or ext not in ("srt","vtt"):
            raise ValueError()
        kind="webvtt" if a.read_text("utf-8-sig").startswith("WEBVTT") else "srt"
        meta={"ext":ext}
    else:
        meta=inspect(a)
        kind=meta["demux"]
    if tool=="original":
        if not meta["video"] or meta["ext"] not in ("mov","mp4","webm"):
            raise ValueError()
        return a,meta
    if tool=="video-metadata":
        out.write_text(json.dumps(meta,indent=2),encoding="utf8")
        return out,meta
    cmd=[FF,"-nostdin","-v","error","-xerror","-filter_threads","2"]
    def source(path, demux):
        return ["-threads","2","-protocol_whitelist","file","-f",demux,"-i",str(path)]
    cmd+=source(a,kind)
    args=[]
    if tool.endswith("-merger"):
        request.files["b"].save(b)
        second=inspect(b)
        if tool=="video-merger":
            if any(meta[k]!=second[k] for k in ("width","height","audio","codecs")):
                raise ValueError()
            cmd+=source(b,second["demux"])
            audio=meta["audio"]
            streams="[0:v][0:a][1:v][1:a]" if audio else "[0:v][1:v]"
            args=["-filter_complex",streams+"concat=n=2:v=1:a="+str(int(audio)),"-c:v","libx264","-c:a","aac"]
        else:
            cmd+=source(b,second["demux"])
            args=["-filter_complex","[0:a][1:a]concat=n=2:v=0:a=1","-vn"]
    elif tool.endswith("-cutter"):
        start=number("start",0,1800)
        args=["-ss",str(start),"-t",str(number("end",start+0.01,1800)-start)]
    elif tool=="video-to-gif":
        args=["-ss",str(number("start",0,1800)),"-t","10","-vf","fps=12,scale='min(iw,480)':-2"]
    elif tool=="thumbnail-downloader":
        args=["-ss",str(number("start",0,1800)),"-frames:v","1","-an"]
    elif tool=="video-resizer":
        args=["-vf",f"scale='min(iw,{int(number('width',16,8192))})':-2"]
    elif tool=="video-rotator":
        args=["-vf","transpose=1"]
    elif tool=="video-speed":
        speed=number("speed",0.5,2)
        args=["-vf",f"setpts=PTS/{speed}"]
        if meta["audio"]:
            args+=["-af",f"atempo={speed}"]
    elif tool=="volume-booster":
        args=["-af",f"volume={number('volume',0.1,4)}"]
    elif tool=="subtitle-downloader":
        args=["-map","0:s:0"]
    if ext in ("mp4","webm","mkv","gif","png","jpg","webp") and not meta.get("video"):
        raise ValueError()
    if ext in ("mp3","m4a","wav","aac","flac"):
        args+=["-vn"]
    if ext=="mp4":
        args+=["-c:v","libx264","-preset","veryfast","-crf","30" if tool=="video-compressor" else "22","-pix_fmt","yuv420p","-c:a","aac","-movflags","+faststart"]
    if ext=="webm":
        args+=["-c:v","libvpx-vp9","-deadline","realtime","-c:a","libopus"]
    subprocess.run(cmd+args+["-threads","2","-map_metadata","-1","-fs",str(LIMIT+1),str(out)],
                   check=True,timeout=95,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    if ext in ("mp4","webm","mkv","wav","flac","mp3","m4a"):
        meta=inspect(out)
    else:
        meta={"ext":ext}
    return out,meta


@app.post("/process")
def run():
    if not SECRET or not hmac.compare_digest(request.headers.get("X-Key",""),SECRET):
        return "",403
    ext=request.form["ext"]
    if ext not in "mp4 mov webm mkv mp3 m4a wav aac flac gif jpg png webp json vtt srt".split():
        return "",400
    try:
        folder=tempfile.TemporaryDirectory()
        try:
            out,meta=process(Path(folder.name),request.form["tool"],ext)
            if not 0<out.stat().st_size<=LIMIT:
                raise ValueError()
            def chunks():
                try:
                    with out.open("rb") as src:
                        while chunk:=src.read(65536):
                            yield chunk
                finally:
                    folder.cleanup()
            result=Response(chunks(),headers={"X-Meta":json.dumps(meta),"Content-Length":str(out.stat().st_size)},mimetype="application/octet-stream")
            result.call_on_close(folder.cleanup)
            return result
        except Exception:
            folder.cleanup()
            raise
    except Exception as error:
        app.logger.warning("Processing rejected: %s", type(error).__name__)
        return "Check the input format, duration, audio track and output size.",422

if __name__=="__main__":
    serve(app,host=os.getenv("MEDIA_BIND","127.0.0.1"),port=8791,threads=2,max_request_body_size=LIMIT+65536)
