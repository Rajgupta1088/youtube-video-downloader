from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
import shutil
import imageio_ffmpeg
from flask import Flask, request, send_file
from waitress import serve
from yt_dlp import YoutubeDL

app = Flask(__name__, static_folder=None)
app.config.update(MAX_CONTENT_LENGTH=8192, TRUSTED_HOSTS=['localhost','127.0.0.1'])
root = Path(__file__).parent.resolve()
ff = root / '.tools' / 'ffmpeg.exe'
ff.parent.mkdir(exist_ok=True)
if not ff.exists():
    shutil.copyfile(imageio_ffmpeg.get_ffmpeg_exe(), ff)
sites = 'youtube.com youtu.be instagram.com facebook.com fb.watch tiktok.com pinterest.com pin.it reddit.com redd.it threads.net threads.com dailymotion.com dai.ly vimeo.com'.split()

@app.get('/')
def home():
    return send_file(root/'index.html')

@app.post('/<action>')
def media(action):
    if request.headers.get('X-Clip') != '1' or action not in ('preview','save'):
        return 'Invalid request', 400
    url = str(request.form.get('url','')).strip()
    try:
        p = urlsplit(url)
        if p.scheme != 'https' or p.port or p.username or not any(p.hostname == s or (p.hostname or '').endswith('.'+s) for s in sites):
            raise ValueError()
    except ValueError:
        return 'Enter an HTTPS video link from a supported site.', 400
    opts = dict(noplaylist=True, playlistend=1, quiet=True, noprogress=True, socket_timeout=18,
                retries=2, js_runtimes={'node':{}}, ffmpeg_location=str(ff),
                outtmpl='clip.%(ext)s', ignoreconfig=True)
    tmp = TemporaryDirectory()
    try:
        opts['paths'] = {'home':tmp.name}
        mode = request.form.get('mode','best')
        if mode == 'mp3':
            opts.update(format='ba/b',postprocessors=[dict(key='FFmpegExtractAudio',preferredcodec='mp3',preferredquality='192')])
        elif action == 'save':
            cap = '' if mode == 'best' else f'[height<={int(mode)}]'
            opts.update(format=f'bv[ext=mp4]{cap}+ba[ext=m4a]/b[ext=mp4]{cap}/bv{cap}+ba/b{cap}',
                        merge_output_format='mp4',postprocessors=[dict(key='FFmpegVideoConvertor',preferedformat='mp4')])
        with YoutubeDL(opts) as y:
            data = y.extract_info(url,download=action=='save')
        if action == 'preview':
            if data.get('entries') is not None or data.get('is_live'):
                return 'Please choose a single recorded video.',400
            heights = sorted({f['height'] for f in data.get('formats',[]) if f.get('height') and f.get('vcodec')!='none'}, reverse=True)
            return dict(title=data.get('title'),duration=data.get('duration_string'),image=data.get('thumbnail'),heights=heights,site=data.get('extractor_key'))
        file = Path(tmp.name)/('clip.mp3' if mode=='mp3' else 'clip.mp4')
        response = send_file(file,as_attachment=True,download_name='Clipnest'+file.suffix,conditional=False)
        response.direct_passthrough=False
        response.call_on_close(tmp.cleanup)
        tmp=None
        return response
    except Exception:
        app.logger.exception('Media extraction failed')
        return 'Could not access this video. Check the link or try another public video. The platform may require sign-in or restrict downloads.',422
    finally:
        if tmp:
            tmp.cleanup()

if __name__=='__main__':
    serve(app,host='127.0.0.1',port=8787,threads=6)

