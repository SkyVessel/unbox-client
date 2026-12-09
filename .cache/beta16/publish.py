from pathlib import Path
import os,sys,hashlib,json,shutil,subprocess,zipfile,plistlib,base64,urllib.request,datetime
work=Path(__file__).resolve().parent
project=work.parent.parent
channel,action=sys.argv[1:3]
assert channel=='beta'
ver='0.2.28' if channel=='stable' else '0.2.29-beta.16'
src=work/'stable' if channel=='stable' else project
out=work/('publish-'+channel);out.mkdir(exist_ok=True)
tag='v'+ver
mac='Unbox.Client_'+ver+'_aarch64.app.tar.gz'
win='Unbox.Client_'+ver+'_windows-x64-setup.exe'
base='https://printoria.printoria-studio.workers.dev/unbox/releases/'
env=os.environ.copy()
for key in ['HTTPS_PROXY','HTTP_PROXY','ALL_PROXY','https_proxy','http_proxy','all_proxy']:env.pop(key,None)
def cmd(args,**kwargs):
 return subprocess.run([str(a) for a in args],env=env,check=True,**kwargs)
def sha(p):return hashlib.file_digest(p.open('rb'),'sha256').hexdigest()
def check_resources(folder):
 for f in (src/'src-tauri/resources').iterdir():
  if f.is_file() and not f.name.startswith('.'):assert (folder/f.name).is_file() and sha(folder/f.name)==sha(f),f.name
def verify_sig(f,sig):
 key=out/(f.name+'.pub');key.write_bytes(base64.b64decode(json.loads((src/'src-tauri/tauri.conf.json').read_text())['plugins']['updater']['pubkey']))
 assert key.read_bytes().strip()==(project.parent/'启动器/.cache/release-0.2.27/public-key.txt').read_bytes().strip()
 sigfile=out/(f.name+'.sigcheck');sigfile.write_bytes(base64.b64decode(sig))
 cmd([project.parent/'启动器/.cache/verify-release',key,sigfile,f])
def sign(f):
 with (out/(f.name+'.sign.log')).open('w') as log:
  cmd([src/'node_modules/.bin/tauri','signer','sign','-f',Path.home()/'.config/unbox/updater.key','--app-version',ver,f],cwd=src,stdout=log,stderr=subprocess.STDOUT)
 verify_sig(f,(out/(f.name+'.sig')).read_text())
def data(url):
 req=urllib.request.Request(url,headers={'User-Agent':'tauri-plugin-updater/2.13.2'})
 return urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=120)
def put(file,key):
 print('Upload',key,flush=True)
 cmd([Path.home()/'.npm/_npx/32026684e21afda6/node_modules/.bin/wrangler','r2','object','put','printoria-files/unbox/releases/'+key,'--file',file,'--content-type','application/json' if key.endswith('.json') else 'application/octet-stream','--remote'],cwd=work,stdout=subprocess.DEVNULL)
if action=='mac':
 build=(project if channel=='stable' else src)/'src-tauri/target/release/bundle/macos/Unbox Client.app'
 meta=plistlib.loads((build/'Contents/Info.plist').read_bytes());assert meta['CFBundleShortVersionString']==ver
 check_resources(build/'Contents/Resources/resources')
 cmd(['codesign','--force','--deep','--sign','-',build]);cmd(['codesign','--verify','--deep','--strict',build])
 cmd(['tar','--no-mac-metadata','-czf',out/mac,'-C',build.parent,build.name])
 sign(out/mac)
elif action=='win':
 exe=next((src/'src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis').glob('Unbox Client_'+ver+'_x64-setup.exe'))
 shutil.copy2(exe,out/win)
 extracted=out/'extracted'
 cmd(['7zz','x','-y','-o'+str(extracted),out/win],stdout=subprocess.DEVNULL)
 binary,=extracted.rglob('unbox-client.exe');cmd(['python3',src/'scripts/verify-windows-gui.py',binary])
 check_resources(next(extracted.rglob('social-config.json')).parent)
 sign(out/win)
elif action in ('stage-win','stage-mac'):
 asset=win if action=='stage-win' else mac
 verify_sig(out/asset,(out/(asset+'.sig')).read_text())
 for n in (asset,asset+'.sig'):
  try:
   with data(base+tag+'/'+n) as previous:assert hashlib.file_digest(previous,'sha256').hexdigest()==sha(out/n)
  except urllib.error.HTTPError as e:
   if e.code!=404:raise
   put(out/n,tag+'/'+n)
elif action=='versioned':
 notes={'stable':'Adds Receive Beta updates in Settings → Updates. Off by default. Choose when to install a preview.','beta':'Create and save capes on this device. Equipping uploads only the worn cape. Verified Minecraft accounts can equip capes and use their assets without an Unbox account.'}[channel]
 m={'version':ver,'notes':notes,'pub_date':datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00','Z'),'platforms':{}}
 for plat,n in [('darwin-aarch64',mac),('windows-x86_64',win)]:
  sig=(out/(n+'.sig')).read_text().strip();verify_sig(out/n,sig)
  m['platforms'][plat]={'signature':sig,'url':base+tag+'/'+n}
 if (out/'latest.json').exists():m['pub_date']=json.loads((out/'latest.json').read_text())['pub_date']
 (out/'latest.json').write_text(json.dumps(m,indent=2)+'\n')
 names=[mac,win,mac+'.sig',win+'.sig','latest.json']
 (out/'SHA256SUMS.txt').write_text(''.join(f'{sha(out/n)}  {n}\n' for n in names))
 for n in names+['SHA256SUMS.txt']:
  try:
   with data(base+tag+'/'+n) as f:existing=hashlib.file_digest(f,'sha256').hexdigest()
   assert existing==sha(out/n),f'Versioned object already exists: {n}'
  except urllib.error.HTTPError as e:
   if e.code!=404:raise
   put(out/n,tag+'/'+n)
 with data(base+tag+'/latest.json') as f:assert json.load(f)==m
 for plat,n in [('darwin-aarch64',mac),('windows-x86_64',win)]:
  with data(m['platforms'][plat]['url']) as response,(out/('verified-'+n)).open('wb') as f:shutil.copyfileobj(response,f)
  assert sha(out/n)==sha(out/('verified-'+n))
  verify_sig(out/('verified-'+n),m['platforms'][plat]['signature'])
 (out/'verified.json').write_text(json.dumps({n:sha(out/n) for n in names}))
elif action=='activate':
 for n,h in json.loads((out/'verified.json').read_text()).items():assert sha(out/n)==h
 pointer='latest.json' if channel=='stable' else 'beta.json'
 if channel=='stable':
  with data(base+'beta.json') as response:assert json.load(response)['version']=='0.2.29-beta.10'
 try:
  with data(base+pointer) as response:current=json.load(response)
  assert current['version']==('0.2.27' if channel=='stable' else '0.2.29-beta.15') or current==json.loads((out/'latest.json').read_text()),'Unexpected feed version'
  (out/'before.json').write_text(json.dumps(current,indent=2))
 except urllib.error.HTTPError as e:
  if channel!='beta' or e.code!=404:raise
 put(out/'latest.json',pointer)
 with data(base+pointer) as response:assert json.load(response)==json.loads((out/'latest.json').read_text())
 print('Verified live:',base+pointer,ver)
