#!/usr/bin/env python3
"""Verify beta engines, stable-byte isolation, pinned dependencies and source distributions."""
from pathlib import Path
import json,hashlib,zipfile
root=Path(__file__).resolve().parents[1];res=root/'src-tauri/resources'
manifest=json.loads((res/'beta-release-integrity.json').read_text())
for name,digest in manifest['stable'].items():assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,('Stable engine changed',name)
for name,digest in manifest.get('syncPreview',{}).items():
 classic=name.replace('-sync-preview.jar','.jar')
 assert classic in manifest['stable'] and hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,name
 with zipfile.ZipFile(res/name) as updated,zipfile.ZipFile(res/classic) as original:
  feature_mixins = ["OfficialSettingsMixin","OfficialCatalogMixin","OfficialHudMixin"]
  if "dev/unbox/client/PvpModules.class" in updated.namelist():feature_mixins.append("OfficialPvpCatalogMixin")
  shared_world = name == "unbox-client-26.3-sync-preview.jar"
  if shared_world:
   feature_mixins.extend(p.stem for p in (root/"client-mod/src/26.3/shared-world").glob("*Mixin.java") if p.stem!="SocialOwnerMixin")
  classic_icons = ["assets/unbox/textures/ui/viewmodel"+ext for ext in (".png", ".png.mcmeta")]
  for path in classic_icons:
   assert updated.read(path) == (root/"client-mod/src/main/resources"/path.replace("/viewmodel","/module-viewmodel")).read_bytes()
  def shared_sync(path):
   if path in classic_icons:return True
   if shared_world and (path=="dev/unbox/client/mixin/SocialOwnerMixin.class" or path.startswith("dev/unbox/client/SharedWorldSession") and path.endswith(".class")):return True
   if path == 'dev/unbox/client/OfficialFeatures.class' or path in {'dev/unbox/client/mixin/'+n+'.class' for n in feature_mixins}:return True
   if path in {'dev/unbox/client/ModOptions.class','dev/unbox/client/mixin/ViewmodelMixin.class','unbox.mixins.json'}:return True
   return path.startswith('dev/unbox/client/') and path.rsplit('/',1)[1].split('$')[0].split('.')[0] in {'EnvironmentManifest','EnvironmentSync','EnvironmentTransfer','ModrinthSync','ResumableModFile','SocialLogin'}
  cfg=json.loads(updated.read('unbox.mixins.json'));base=json.loads(original.read('unbox.mixins.json'))
  assert cfg['client'].count('ViewmodelMixin')==1 and 'dev/unbox/client/mixin/ViewmodelMixin.class' in updated.namelist()
  for name in feature_mixins:
   assert cfg['client'].count(name)==1 and 'dev/unbox/client/mixin/'+name+'.class' in updated.namelist()
   cfg['client'].remove(name)
  cfg['client'].remove('ViewmodelMixin')
  assert cfg==base and b'viewmodel' in updated.read('dev/unbox/client/ModOptions.class')
  assert {p:updated.read(p) for p in updated.namelist() if not shared_sync(p)}=={p:original.read(p) for p in original.namelist() if not shared_sync(p)},name
for name,digest in manifest['beta'].items():
 assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,name
 with zipfile.ZipFile(res/name) as z:
  assert not any('SilentAgent' in n or 'CustomerSync' in n for n in z.namelist()),name
for name,digest in manifest.get('friendWorlds',{}).items():
 assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,name
 with zipfile.ZipFile(res/name) as jar:
  assert {n for n in jar.namelist() if n.endswith('.class')}=={
   'dev/unbox/client/FpsFriendWorlds.class','dev/unbox/client/mixin/FpsFriendTabMixin.class'},name
for name,digest in manifest.get('compatibility',{}).items():
 assert hashlib.sha256((res/name).read_bytes()).hexdigest()==digest,name
for lock in ['beta-mods-1.21.11.json','beta-mods-1.20.1.json','neoforge-mods-1.20.1.json',
             'neoforge-mods-1.21.11.json','neoforge-mods-26.2.json','fabric-mods-1.16.5.json']:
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
 if name=='unbox-client-1.16.5-beta.jar':
  with zipfile.ZipFile(res/name) as jar:
   assert json.loads(jar.read('fabric.mod.json'))['depends']['minecraft']=='1.16.5'
   assert 'dev/unbox/client/LegacyMods$Home.class' in jar.namelist()
   assert jar.read('assets/unbox/textures/ui/logo.png') == (resources/'assets/unbox/textures/ui/logo.png').read_bytes()
  continue
 if name.startswith('unbox-client-') or name=='unpvp-forge-1.8.9.jar':
  with zipfile.ZipFile(res/name) as jar:
   assert jar.read(vectors)==(resources/vectors).read_bytes(),name
   for asset in assets:
    path=f'assets/unbox/textures/ui/module-{asset}.png'
    assert jar.read(path)==(resources/path).read_bytes(),(name,path)
    assert json.loads(jar.read(path+'.mcmeta'))['texture']['blur'],(name,path)
# The two loader-native ports must ship every UI asset in the matching Fabric build.
for version,descriptor in [('1.20.1','META-INF/mods.toml'),('1.21.11','META-INF/neoforge.mods.toml')]:
 with zipfile.ZipFile(res/f'unbox-client-{version}-beta.jar') as fabric, zipfile.ZipFile(res/f'unbox-client-neoforge-{version}-beta.jar') as neo:
  assert descriptor in neo.namelist() and 'fabric.mod.json' not in neo.namelist(),version
  for path in fabric.namelist():
   if path.startswith('assets/unbox/') and not path.endswith('/'):
    assert neo.read(path)==fabric.read(path),(version,path)
  if version=='1.20.1': assert json.loads(neo.read('pack.mcmeta'))['pack']['pack_format']==15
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
