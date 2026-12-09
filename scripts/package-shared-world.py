"""Compile the 26.3 Fabric shared-world bridge against the distributed game and engine."""
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
res = root / 'src-tauri/resources'
sources = sorted((root/'client-mod/src/26.3/shared-world').glob('*.java'))
mixins = [p.stem for p in sources if p.stem.endswith('Mixin') and p.stem != "SocialOwnerMixin"]
runtime = root/'.cache/runtime-26.3'
base = res/'unbox-client-26.3-beta.jar'
cp = os.pathsep.join(map(str, [base, root/'.cache/client-26.3.jar', *sorted((runtime/'libraries').rglob('*.jar'))]))
integrity = res/'beta-release-integrity.json'
with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp)
    subprocess.run(['javac','--release','25','-proc:none','-cp',cp,'-d',out,*sources],check=True)
    hashes = {}
    for group, jar in [('beta',base),('syncPreview',res/'unbox-client-26.3-sync-preview.jar')]:
        replacements = {p.relative_to(out).as_posix():p.read_bytes() for p in out.rglob('*.class')}
        with ZipFile(jar) as old, ZipFile(jar.with_suffix('.part'),'w') as new:
            config = json.loads(old.read('unbox.mixins.json'))
            config['client'] = [x for x in config['client'] if x not in mixins and x!='PrivateConnectionGateMixin'] + mixins
            replacements['unbox.mixins.json'] = json.dumps(config,separators=(',',':')).encode()
            for info in old.infolist():
                if info.filename not in replacements:
                    new.writestr(info,old.read(info))
            for name, content in sorted(replacements.items()):
                new.writestr(ZipInfo(name),content,compress_type=ZIP_DEFLATED)
        jar.with_suffix('.part').replace(jar)
        hashes[group,jar.name] = hashlib.sha256(jar.read_bytes()).hexdigest()
    manifest = json.loads(integrity.read_text())
    for (group,name),digest in hashes.items():
        manifest[group][name] = digest
    integrity.write_text(json.dumps(manifest,indent=2)+'\n')
