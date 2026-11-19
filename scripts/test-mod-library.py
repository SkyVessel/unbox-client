#!/usr/bin/env python3
"""Native 26.1/26.1.2 menu regression against a read-only prepared runtime."""
import argparse,json,os,pathlib,shutil,subprocess,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser();p.add_argument('version',choices=['26.1','26.1.2']);p.add_argument('--runtime',type=pathlib.Path,required=True);p.add_argument('--name',required=True);p.add_argument('--fabric-api',type=pathlib.Path);p.add_argument('--loader',choices=['fabric','neoforge'],default='fabric');a=p.parse_args()
if pathlib.Path(a.name).name!=a.name:raise SystemExit('Use a single run name')
run=ROOT/'.cache/mod-library-tests'/a.name
if run.exists():raise SystemExit('Use a fresh run name')
(run/'mods').mkdir(parents=True)
suffix='-'+a.version+'-beta'
shutil.copy2(ROOT/f'src-tauri/resources/unbox-client{"-neoforge" if a.loader=="neoforge" else ""}{suffix}.jar',run/'mods/unbox-client.jar')
if a.loader=='fabric':
 for name in ['fabric-api.jar','freelook.jar','e4mc.jar']:shutil.copy2(a.fabric_api if name=='fabric-api.jar' and a.fabric_api else ROOT/'.cache'/name,run/'mods'/name)
 with zipfile.ZipFile(run/'mods/library-fixture.jar','w') as z:z.writestr('fabric.mod.json',json.dumps({'schemaVersion':1,'id':'unbox_library_fixture','name':'Library fixture','version':'1','description':'A user-added mod without settings.','environment':'client'}))
else:
 shutil.copy2(ROOT/'.cache/e4mc-neoforge.jar',run/'mods/e4mc.jar');(run/'config').mkdir();(run/'config/fml.toml').write_text('earlyWindowControl = false\n')
meta=json.loads((a.runtime/(a.version+'.json')).read_text());fabric=json.loads((a.runtime/'fabric-0.19.5.json').read_text());libs=[]
for lib in meta['libraries']:
 allowed=not lib.get('rules')
 for rule in lib.get('rules',[]):
  if rule.get('os',{}).get('name','osx')=='osx':allowed=rule['action']=='allow'
 if allowed and 'artifact' in lib.get('downloads',{}):libs.append(a.runtime/'libraries'/lib['downloads']['artifact']['path'])
for lib in fabric['libraries']:
 g,n,v=lib['name'].split(':');libs.append(a.runtime/'libraries'/g.replace('.','/')/n/v/(n+'-'+v+'.jar'))
libs.append(a.runtime/(a.version+'.jar'))
main=fabric['mainClass'];extra=[];flags=[]
if a.loader=='neoforge':
 nv={'26.1':'26.1.0.19-beta','26.1.2':'26.1.2.116'}[a.version];nr=ROOT/('.cache/neoforge/runtime' if a.version=='26.1' else '.cache/neoforge-'+a.version+'/runtime')
 neo=json.loads((nr/f'versions/neoforge-{nv}/neoforge-{nv}.json').read_text());replaced={':'.join(lib['name'].split(':')[:2]) for lib in neo['libraries']}
 libs=[a.runtime/'libraries'/lib['downloads']['artifact']['path'] for lib in meta['libraries'] if ':'.join(lib['name'].split(':')[:2]) not in replaced and 'artifact' in lib.get('downloads',{}) and (a.runtime/'libraries'/lib['downloads']['artifact']['path']).is_file()]
 libs += [nr/'libraries'/lib['downloads']['artifact']['path'] for lib in neo['libraries']]
 main=neo['mainClass'];extra=neo['arguments']['game'];flags=[arg.replace('${library_directory}',str(nr/'libraries')) for arg in neo['arguments']['jvm']]
missing=[str(p) for p in libs if not p.is_file()]
if missing:raise SystemExit('Prepared runtime missing: '+str(missing))
(run/'options.txt').write_text('guiScale:0\nmaxFps:120\nenableVsync:false\npauseOnLostFocus:false\nsoundCategory_master:0.0\nonboardAccessibility:false\n')
args=[shutil.which('java'),'-XstartOnFirstThread','-Djava.awt.headless=true','--enable-native-access=ALL-UNNAMED','-Xmx1536M','-Dunbox.modLibraryTest=true','-Dorg.lwjgl.system.SharedLibraryExtractPath='+str(run/'natives'),*flags,'-cp',os.pathsep.join(map(str,libs)),main,*extra,'--username','LibraryTest','--uuid','00000000000000000000000000000001','--accessToken','0','--version',a.version,'--gameDir',str(run),'--assetsDir',str(a.runtime/'assets'),'--assetIndex',meta['assetIndex']['id'],'--width','1280','--height','800']
with (run/'launch.log').open('w') as log:
 proc=subprocess.Popen(args,cwd=run,stdout=log,stderr=subprocess.STDOUT);(run/'pid').write_text(str(proc.pid))
 try:status=proc.wait(timeout=180)
 except subprocess.TimeoutExpired:proc.terminate();status=124
report=run/'mod-library-checks.json'
print(run,status,json.loads(report.read_text()) if report.exists() else 'No report')
if status or not report.exists() or not json.loads(report.read_text()).get('passed'):raise SystemExit(1)
