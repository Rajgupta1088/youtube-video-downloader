import os,sys,io,subprocess,json
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
os.environ['MEDIA_SECRET']='test'
from media.service import app, FF, Image
Path('.local').mkdir(exist_ok=True)
src='.local/sample.mp4'
subprocess.run([FF,'-v','error','-y','-f','lavfi','-i','testsrc2=size=320x180:rate=24','-f','lavfi','-i','sine','-t','2','-c:v','libx264','-c:a','aac',src],check=True)
movie=Path(src).read_bytes()
image=io.BytesIO()
Image.new('RGB',(64,64),'blue').save(image,'PNG')
text=b'1\n00:00:00,000 --> 00:00:01,000\nHello\n\n'
Path('.local/t.srt').write_bytes(text)
subprocess.run([FF,'-v','error','-y','-i',src,'-i','.local/t.srt','-c','copy','.local/sub.mkv'],check=True)
catalog=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {tools} from './lib/catalog.mjs';console.log(JSON.stringify({...tools,original:['','','mp4']}))"]))
client=app.test_client()
def post(a,tool,ext):
    return client.post('/process',data=dict(tool=tool,ext=ext,a=(io.BytesIO(a),'a'),b=(io.BytesIO(movie),'b'),width='32',start='0',end='1',speed='2',volume='2'),headers={'X-Key':'test'})
fail=[]
for tool,settings in catalog.items():
    a=image.getvalue() if tool.startswith('image') else text if tool=='subtitle-tools' else Path('.local/sub.mkv').read_bytes() if tool=='subtitle-downloader' else movie
    for ext in settings[2].split():
        r=post(a,tool,ext)
        print(tool,ext,r.status_code,len(r.data))
        if r.status_code!=200 or len(r.data)<10:fail.append((tool,ext))
        elif ext in ['vtt','srt']:assert b'Hello' in r.data
        elif ext=='json':assert json.loads(r.data)['width']==320
        elif ext not in ['png','jpg','webp','gif']:
            path='.local/result.'+ext
            Path(path).write_bytes(r.data)
            subprocess.run([FF,'-v','error','-xerror','-i',path,'-f','null','-'],check=True)
        else:Image.open(io.BytesIO(r.data)).verify()
assert post(b'invalid','original','mp4').status_code==422
assert not fail,fail
