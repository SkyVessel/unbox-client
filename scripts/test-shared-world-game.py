"""Exercise the real Fabric integrated server inside a disposable Linux/Xvfb container.

Use an image with Java 25, Xvfb, xauth, libGL/Mesa, libgl1-mesa-dri and coreutils.
The ENOSPC scenario fills only the container's private 80 MiB tmpfs.
"""
import argparse
import gzip
import json
import shutil
import subprocess
import tempfile
import time
import uuid
import zipfile
import os
from pathlib import Path

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('scenario',choices=['close','expire','kill','wrong-owner','missing','enospc','address','checkpoint-change'])
parser.add_argument('--template',type=Path,default=root/'.cache/benchmarks/phase45-current')
parser.add_argument('--engine',default='unbox-client-26.3-beta.jar')
parser.add_argument('--image',default='unbox/storage-qa:mesa')
parser.add_argument('--context')
args=parser.parse_args()
docker=['docker']+(['--context',args.context] if args.context else [])
template=args.template.resolve()
world=template/'saves/Benchmark'
def owner(path):
    data=gzip.open(path/'level.dat').read()
    key=b'singleplayer_uuid'
    marker=b'\x0b'+len(key).to_bytes(2,'big')+key+b'\x00\x00\x00\x04'
    pos=data.index(marker)+len(marker)
    return str(uuid.UUID(bytes=data[pos:pos+16]))
original=owner(world)
guest=str(uuid.uuid4())
base=root/'.cache/shared-world-game'
base.mkdir(exist_ok=True)
game=Path(tempfile.mkdtemp(prefix=args.scenario+'-',dir=base))
session=game/'session'
session.mkdir()
shutil.copytree(template/'mods',game/'mods')
shutil.copy2(root/'src-tauri/resources'/args.engine,game/'mods/unbox-client.jar')
shutil.copy2(template/'options.txt',game/'options.txt')
runtime=root/'.cache/runtime-26.3'
meta=json.loads((runtime/'26.3.json').read_text())
loader=json.loads((runtime/'fabric-0.19.5.json').read_text())
libs=[]
for lib in meta['libraries']:
    allowed=not lib.get('rules')
    for rule in lib.get('rules',[]):
        platform=rule.get('os',{}).get('name','linux')
        if platform=='linux' and 'features' not in rule:
            allowed=rule['action']=='allow'
    if allowed and 'artifact' in lib.get('downloads',{}):
        libs.append(lib['downloads']['artifact']['path'])
for lib in loader['libraries']:
    group,name,v=lib['name'].split(':')
    libs.append(f'{group.replace(".","/")}/{name}/{v}/{name}-{v}.jar')
cp=':'.join('/libraries/'+p for p in libs)+':/client.jar'
if args.scenario in ('enospc','address','checkpoint-change'):
    probe={'address':'CorelessJoinProbe','enospc':'SharedSaveProbe','checkpoint-change':'CheckpointChangeProbe'}[args.scenario]
    classes=game/'probe';classes.mkdir()
    javac_cp=os.pathsep.join(map(str,[root/'.cache/client-26.3.jar',root/'src-tauri/resources'/args.engine,*[runtime/'libraries'/p for p in libs]]))
    subprocess.run(['javac','-proc:none','-cp',javac_cp,'-d',classes,root/'tests'/(probe+'.java')],check=True)
    with zipfile.ZipFile(game/'mods/save-qa.jar','w') as z:
        for path in classes.rglob('*.class'):z.write(path,path.relative_to(classes))
        z.writestr('fabric.mod.json',json.dumps({'schemaVersion':1,'id':'shared_save_qa','version':'1','mixins':['save-qa.mixins.json']}))
        z.writestr('save-qa.mixins.json',json.dumps({'required':True,'compatibilityLevel':'JAVA_25','package':'dev.unbox.qa','client':[probe],'injectors':{'defaultRequire':1}}))
ctl={'world':str(uuid.uuid4()),'ownerUuid':str(uuid.uuid4()) if args.scenario=='wrong-owner' else original,'epoch':3,'folder':'Shared','role':'host','members':[],'allowCheckpoint':True,'stop':False}
def atomic(name,obj):
    tmp=session/(name+'.tmp');tmp.write_text(json.dumps(obj));tmp.replace(session/name)
def update():
    ctl['leaseUntil']=int(time.time()*1000)+30000
    atomic('control.json',ctl)
    atomic('lease.json',{'epoch':3,'world':ctl['world'],'until':0 if expired else ctl['leaseUntil']})
expired=False
update()
print(str(game),flush=True)
name='unbox-shared-'+uuid.uuid4().hex[:10]
def inside(*cmd,**kwargs):
    return subprocess.run([*docker,'exec',name,*cmd],check=True,**kwargs)
def mounted(source,destination,readonly=True):
    return ['-v',str(source.resolve())+':'+destination+(':ro' if readonly else '')]
checkpoint=blocked=False
subprocess.run([*docker,'run','-d','--rm','--name',name,'--shm-size=256m','--tmpfs','/game/saves:size=80m',
    *mounted(game,'/game',False),*mounted(world,'/original'),*mounted(runtime/'assets','/assets'),
    *mounted(runtime/'libraries','/libraries'),*mounted(root/'.cache/client-26.3.jar','/client.jar'),
    args.image,'sleep','600'],check=True,stdout=subprocess.DEVNULL)
try:
    if args.scenario not in ('missing','address'):
        inside('sh','-c','mkdir /game/saves/Shared && cp -a /original/. /game/saves/Shared/ && rm -f /game/saves/Shared/session.lock')
    if args.scenario=='checkpoint-change':
        inside('sh','-c','printf initial > /game/saves/Shared/checkpoint-probe.dat')
    with (game/'launch.log').open('w') as log:
        cmd=[*docker,'exec','-w','/game','-e','LIBGL_ALWAYS_SOFTWARE=1','-e','SDL_VIDEO_FORCE_EGL=1','-e','SDL_VIDEO_X11_FORCE_EGL=1','-e','SDL_VIDEODRIVER=x11','-e','SDL_AUDIODRIVER=dummy','-e','GALLIUM_DRIVER=llvmpipe','-e','LP_NUM_THREADS=2','-e','ALSOFT_DRIVERS=null',name,'xvfb-run','-a','-s','-screen 0 1280x720x24 -ac +extension GLX +render -noreset',
            'java','-Xms256m','-Xmx2048m','-XX:ActiveProcessorCount=3','-Djava.awt.headless=true',
            ('-Dunbox.accountKind=local' if args.scenario=='address' else '-Dunbox.sharedWorld=/game/session'),'--enable-native-access=ALL-UNNAMED','-cp',cp,loader['mainClass'],
            '--username','ReplacementHost','--uuid',guest.replace('-',''),'--accessToken','0','--version','26.3',
            '--gameDir','/game','--assetsDir','/assets','--assetIndex',meta['assetIndex']['id'],'--width','640','--height','480']
        proc=subprocess.Popen(cmd,stdout=log,stderr=subprocess.STDOUT)
        for _ in range(480):
            if proc.poll() is not None:break
            event_path=session/'event.json'
            if not checkpoint and event_path.exists():
                e=json.loads(event_path.read_text())
                assert e['event']=='checkpoint' and owner(session/e['checkpoint'])==original
                checkpoint=True
                if args.scenario=='enospc':
                    (game/'mutate-world').touch()
                    for _ in range(100):
                        if (game/'mutated').exists():break
                        update();time.sleep(.1)
                    assert (game/'mutated').exists(),'Probe did not modify the live world'
                    # World and player save files share this private, bounded filesystem.
                    inside('sh','-c','dd if=/dev/zero of=/game/saves/.fill bs=1M >/dev/null 2>&1 || true; test "$(df --output=avail /game/saves | tail -1 | xargs)" = 0')
                if args.scenario=='checkpoint-change':
                    assert (game/'change-injected').exists()
                    assert (session/e['checkpoint']/'checkpoint-probe.dat').read_text()=='initialupdated'
                    assert list(session.glob('checkpoint-*'))==[session/e['checkpoint']]
                    assert not (session/'save-status.json').exists(), 'The game paused for a changing checkpoint file'
                if args.scenario in ('close','enospc','checkpoint-change'):ctl['stop']=True
                if args.scenario=='expire':expired=True
                if args.scenario=='kill':inside('pkill','-KILL','-x','java')
            status=session/'save-status.json'
            if args.scenario=='enospc' and not blocked and status.exists() and json.loads(status.read_text())['blocked']:
                assert json.loads(event_path.read_text())['event']=='checkpoint'
                inside('pgrep','-x','java',stdout=subprocess.DEVNULL)
                blocked=True
                inside('rm','/game/saves/.fill')
                atomic('retry.json',{'at':int(time.time()*1000)})
            update()
            time.sleep(.5)
        proc.wait(timeout=1)
    if args.scenario=='address':
        assert proc.returncode==0,game/'launch.log'
        result=json.loads((game/'probe-result.json').read_text())
        assert result['op']=='coreless-join' and result['id'].startswith('w7/'),result
        print('PASS: offline browsing, public sign-in notice and Coreless address dispatch')
    event_path=session/'event.json'
    e=json.loads(event_path.read_text()) if event_path.exists() else {}
    assert (args.scenario in ('close','enospc','checkpoint-change'))==(e.get('event')=='closed'),(args.scenario,e)
    if args.scenario in ('close','expire','kill','enospc','checkpoint-change'):
        assert checkpoint,(game,proc.returncode)
        inside('sh','-c','test -s /game/saves/Shared/players/data/'+guest+'.dat')
        final=game/'final';final.mkdir()
        with (final/'level.dat').open('wb') as out: inside('cat','/game/saves/Shared/level.dat',stdout=out)
        assert owner(final)==original
    elif args.scenario=='missing':
        inside('test','!','-e','/game/saves/Shared')
    if args.scenario=='enospc':
        assert blocked and not json.loads((session/'save-status.json').read_text())['blocked']
        inside('sh','-c','cd /game && exec java -cp "$1" dev.unbox.qa.SavedContents /game/saves/Shared "$2"','sh','/game/mods/save-qa.jar:'+cp,guest)
    if args.scenario!='kill':assert proc.returncode==0
    print(json.dumps({'scenario':args.scenario,'event':e.get('event'),'code':proc.returncode,'blockedThenRecovered':blocked,'owner':original,'replacement':guest}))
finally:
    subprocess.run([*docker,'stop','-t','0',name],stdout=subprocess.DEVNULL)
