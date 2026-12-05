"""Build the render-only cape modules using Unbox's normal mapped Minecraft caches."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

mod=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--runtime',type=Path,required=True,help='Unbox .cache with libs/')
parser.add_argument('--forge189',type=Path,required=True,help='scripts/build-unpvp.py prepared workspace')
parser.add_argument('--forge120-map',type=Path,required=True,help='Forge 1.20.1 moddev/artifacts/intermediateToNamed.srg')
parser.add_argument('--gradle-cache',type=Path,default=Path.home()/'.gradle/caches')
opt=parser.parse_args()
resources=mod.parents[1]/'src-tauri/resources'
loom=opt.gradle_cache/'fabric-loom'
modules=opt.gradle_cache/'modules-2/files-2.1'
def dep(path):
    return sorted((modules/path).rglob('*.jar'))[-1]
tr=[dep('net.fabricmc/tiny-remapper'),dep('net.fabricmc/mapping-io')]+[dep('org.ow2.asm/'+name) for name in ['asm','asm-tree','asm-commons','asm-analysis','asm-util']]
def run(*args):subprocess.run([str(a) for a in args],check=True)
def cp(*paths):return os.pathsep.join(str(p) for p in paths)
def pack(path,classes,files):
    with ZipFile(path,'w',ZIP_DEFLATED) as z:
        for c in sorted(classes.rglob('*.class')):z.write(c,c.relative_to(classes))
        for name,data in files.items():z.writestr(name,data)
def jsontext(value):return json.dumps(value,separators=(',',':'))
def mapped_method(mapping,owner,method):
    active=False
    for line in mapping.read_text().splitlines():
        parts=line.split('\t')
        if parts[0]=='c':active=parts[-1]==owner
        if active and parts[:2]==['','m'] and parts[-1]==method:return parts[-2]
    raise ValueError((owner,method))
def build(tmp,version,loader):
    work=tmp/(version+loader);src=work/'src';src.mkdir(parents=True);classes=work/'classes';classes.mkdir()
    target=resources/f'unbox-capes-{version}-{loader}.jar'
    common=mod/'legacy/common/CapeCache.java';forge=opt.forge189
    if version=='1.8.9':
        libs=cp(forge/'minecraft-forge-named.jar',*sorted((forge/'libraries').rglob('*.jar')))
        run('javac','--release','8','-proc:none','-cp',libs,'-d',classes,common,*sorted((mod/'legacy/forge189').glob('*.java')))
        meta={'META-INF/MANIFEST.MF':'Manifest-Version: 1.0\r\nFMLCorePlugin: dev.unbox.capes.bootstrap.CapesCore\r\n\r\n',
              'mcmod.info':jsontext([{'modid':'unbox_capes','name':'Unbox Capes','version':'0.1.0','mcversion':version,'clientSideOnly':True}])}
        pack(work/'named.jar',classes,meta)
        run('java','-cp',cp(forge/'specialsource.jar',libs),'net.md_5.specialsource.SpecialSource','-i',work/'named.jar','-o',target,'-m',forge/'named-srg.srg','--live','-q')
        return
    mc=next((loom/'minecraftMaven/net/minecraft/minecraft-merged').glob(version+'-*/*.jar'))
    mapping=next((loom/version).glob('loom.*/mappings.tiny'))
    modern=version=='1.21.11'
    level=21 if modern else (8 if version=='1.16.5' else 17)
    inputs=[mod/'src/dev/unbox/capes/CapeTextures.java',*[(mod/'src/dev/unbox/capes/mixin')/(m+'.java') for m in ['ClientTickMixin','PlayerCapeMixin']]] if modern else [common, *sorted((mod/'legacy/player').glob('*.java'))]
    methods={'tick':('net/minecraft/client/Minecraft','tick'),'getSkin':('net/minecraft/client/multiplayer/PlayerInfo','getSkin')} if modern else {'getCloakTextureLocation':('net/minecraft/client/player/AbstractClientPlayer','getCloakTextureLocation')}
    replacements={n:mapped_method(mapping,*pair) for n,pair in methods.items()} if loader=='fabric' else {'getCloakTextureLocation':'m_108561_'} if not modern else {}
    for f in inputs:
        text=f.read_text()
        for name,mapped in replacements.items():text=text.replace('method="'+name+'"','method={"'+name+'","'+mapped+'"},remap=false')
        (src/f.name).write_text(text)
    run('javac','--release',level,'-proc:none','-cp',cp(mc,opt.runtime/'libs/*',opt.runtime/'fabric-loader.jar'),'-d',classes,*sorted(src.glob('*.java')))
    cfg={'required':True,'package':'dev.unbox.capes.mixin','compatibilityLevel':'JAVA_'+str(level),'client':['ClientTickMixin','PlayerCapeMixin'] if modern else ['PlayerCapeMixin'],'injectors':{'defaultRequire':1}}
    if level==8:cfg['compatibilityLevel']='JAVA_8'
    meta={'unbox_capes.mixins.json':jsontext(cfg)}
    if loader=='fabric':
        meta['fabric.mod.json']=jsontext({'schemaVersion':1,'id':'unbox_capes','version':'0.1.0','name':'Unbox Capes','environment':'client','depends':{'minecraft':version,'fabricloader':'>=0.14.0'},'mixins':['unbox_capes.mixins.json']})
    else:
        key='META-INF/neoforge.mods.toml' if modern else 'META-INF/mods.toml'
        toml='modLoader="lowcodefml"\nloaderVersion="'+('[1,)' if modern else '[47,)')+'"\nlicense="All Rights Reserved"\n[[mods]]\nmodId="unbox_capes"\nversion="0.1.0"\ndisplayName="Unbox Capes"\n'
        meta[key]=toml+('[[mixins]]\nconfig="unbox_capes.mixins.json"\n' if modern else '')
        if not modern:meta['META-INF/MANIFEST.MF']='Manifest-Version: 1.0\r\nMixinConfigs: unbox_capes.mixins.json\r\n\r\n'
    pack(work/'named.jar',classes,meta)
    if loader=='fabric':
        run('java','-cp',cp(*tr),'net.fabricmc.tinyremapper.Main',work/'named.jar',work/'mapped.jar',mapping,'named','intermediary',mc,'--ignoreConflicts')
        target.write_bytes((work/'mapped.jar').read_bytes())
    elif modern:target.write_bytes((work/'named.jar').read_bytes())
    else:
        run('java','-cp',cp(forge/'specialsource.jar',mc,opt.runtime/'libs/*'),'net.md_5.specialsource.SpecialSource','-i',work/'named.jar','-o',target,'-m',opt.forge120_map,'-r','--live','-q')

def update_bundle(game,loader):
    jar=resources/f'unbox-capes-{game}-{loader}.jar'
    with ZipFile(jar) as archive:
        files={n:archive.read(n) for n in archive.namelist() if not n.endswith('/')}
    with ZipFile(jar,'w') as archive:
        for name in sorted(files):
            archive.writestr(ZipInfo(name),files[name],compress_type=ZIP_DEFLATED)
    data=jar.read_bytes()
    destination=mod.parent/'service/downloads'/jar.name
    destination.write_bytes(data)
    pack={'1.8.9':'unpvp-performance','1.16.5':'fabric-mods-1.16.5'}.get(game,
          ('beta-mods-' if loader=='fabric' else 'neoforge-mods-')+game)
    manifest=resources/(pack+'.json')
    body=json.loads(manifest.read_text())
    entries=body['mods'] if isinstance(body,dict) else body
    entry=next(e for e in entries if e.get('resource')==jar.name)
    old=entry['sha1']
    entry.update(sha1=hashlib.sha1(data).hexdigest(),sha512=hashlib.sha512(data).hexdigest(),size=len(data))
    manifest.write_text(json.dumps(body,indent=2,ensure_ascii=False)+'\n')
    index=resources/'official-mod-index.json'
    index.write_text(index.read_text().replace('"'+old+'"','"'+entry['sha1']+'"'))

with tempfile.TemporaryDirectory() as temp:
    for game,loaders in [('1.8.9',['forge']),('1.16.5',['fabric']),('1.20.1',['fabric','neoforge']),('1.21.11',['fabric','neoforge'])]:
        for loader in loaders:
            build(Path(temp),game,loader)
            update_bundle(game,loader)
