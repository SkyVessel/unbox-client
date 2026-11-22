#!/usr/bin/env python3
"""Verify beta engines, stable-byte isolation, pinned dependencies and source distributions."""
from pathlib import Path
import json,hashlib,zipfile
root=Path(__file__).resolve().parents[1];res=root/'src-tauri/resources'
manifest=json.loads((res/'beta-release-integrity.json').read_text())
for name,digest in manifest['stable'].items():assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,('Stable engine changed',name)
for name,digest in manifest['beta'].items():
 assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,name
 with zipfile.ZipFile(res/name) as z:
  assert not any('SilentAgent' in n or 'CustomerSync' in n for n in z.namelist()),name
for name,digest in manifest.get('friendWorlds',{}).items():
 assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,name
 with zipfile.ZipFile(res/name) as jar:
  assert {n for n in jar.namelist() if n.endswith('.class')}=={
   'dev/unbox/client/FpsFriendWorlds.class','dev/unbox/client/mixin/FpsFriendTabMixin.class'},name
for lock in ['beta-mods-1.21.11.json','beta-mods-1.20.1.json']:
 for entry in json.loads((res/lock).read_text()):
  assert Path(entry['filename']).name==entry['filename']
  if 'resource' in entry:assert hashlib.sha512((res/entry['resource']).read_bytes()).hexdigest()==entry['sha512'],entry['filename']
  else:assert entry['url'].startswith('https://')
  assert len(entry['sha512'])==128
icons=json.loads((root/'design/mod-icons/manifest.json').read_text())
assets={item['asset'] for item in icons.values()}
resources=root/'client-mod/src/main/resources'
vectors='assets/unbox/ui/module-vectors.json'
for name in manifest['beta']:
 if name.startswith('unbox-client-') or name=='unpvp-forge-1.8.9.jar':
  with zipfile.ZipFile(res/name) as jar:
   assert jar.read(vectors)==(resources/vectors).read_bytes(),name
   for asset in assets:
    path=f'assets/unbox/textures/ui/module-{asset}.png'
    assert jar.read(path)==(resources/path).read_bytes(),(name,path)
    assert json.loads(jar.read(path+'.mcmeta'))['texture']['blur'],(name,path)
for loader in ['','neoforge-']:
 assert (res/f'unbox-client-{loader}26.3.jar').read_bytes()!=(res/f'unbox-client-{loader}26.3-beta.jar').read_bytes()
for name in ['look-behind-1.21.11','pvp-independent','patcher-performance','unpvp-network','clean-test']:
 with zipfile.ZipFile(res/(name+'-sources.zip')) as z:assert any(n.endswith('.java') for n in z.namelist())
with zipfile.ZipFile(res/'unbox-clean-test-1.8.9.jar') as z:
 names=z.namelist()
 classes=[n for n in names if n.endswith('.class')]
 assert classes and all(n.startswith('dev/unbox/cleantest/') for n in classes)
 for n in classes:
  data=z.read(n)
  for forbidden in [b'java/net/',b'io/netty/',b'Feedback',b'SocialBridge',b'PvpSettings']:
   assert forbidden not in data,(n,forbidden)
 cfg=json.loads(z.read('mixins.unbox-clean-test.json'))
 assert set(cfg['client'])=={'FullbrightMixin','ModelOcclusionMixin','ModelCullingOwnerMixin','ModelNamesAccess'}
 assert 'dev.unbox.cleantest.bootstrap.CleanBootstrap' in z.read('META-INF/MANIFEST.MF').decode()
print('Verified stable/full engines, Clean Test isolation, pinned dependencies and source archives')
