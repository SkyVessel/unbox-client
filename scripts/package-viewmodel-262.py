#!/usr/bin/env python3
"""Build the optional 26.2 client-only Viewmodel using Mojang's named game jar."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--classpath', required=True, help='Minecraft 26.2, its libraries and Mixin')
args = parser.parse_args()
source = root / 'client-mod/src'
with tempfile.TemporaryDirectory() as work:
    build = Path(work)
    # This release renamed the render method but retained the 26.1 transformation API.
    hook = (source / 'main/java/dev/unbox/client/ViewmodelMixin.java').read_text()
    hook = hook.replace('package dev.unbox.client.mixin;', 'package dev.unbox.viewmodel.mixin;\nimport dev.unbox.viewmodel.ViewmodelSettings;')
    hook = hook.replace('import dev.unbox.client.UnboxClient;', '').replace('import dev.unbox.client.ClientHud;', '')
    hook = hook.replace('"renderArmWithItem"', '"submitArmWithItem"')
    hook = hook.replace('UnboxClient.enabled("viewmodel")', 'ViewmodelSettings.flag("viewmodel",true)')
    hook = hook.replace('UnboxClient.number', 'ViewmodelSettings.number').replace('ClientHud.flag', 'ViewmodelSettings.flag')
    (build / 'ViewmodelMixin.java').write_text(hook)
    subprocess.run(['javac','--release','25','-proc:none','-cp',args.classpath,'-d',str(build),
                    str(build/'ViewmodelMixin.java'),str(source/'26.2/viewmodel/ViewmodelSettings.java')],check=True)
    defaults = '# Restart Minecraft after editing. Offsets are in hundredths of a block, angles in degrees.\nviewmodel=true\nviewmodel.separateHand=false\nviewmodel.separateOffhand=false\n'
    for section in ['item','empty','off']:
        for key, value in dict(x=0,y=-10,z=0,pitch=0,yaw=0,roll=0,scale=95).items():
            defaults += f'viewmodel.{section}.{key}={value}\n'
    mixin = 'unbox-viewmodel.mixins.json'
    for loader in ['fabric', 'neoforge']:
        jar = root / f'src-tauri/resources/unbox-viewmodel-26.2-{loader}.jar'
        with zipfile.ZipFile(jar, 'w', zipfile.ZIP_DEFLATED) as out:
            for path in sorted(build.rglob('*.class')):
                out.write(path, path.relative_to(build))
            out.write(source/'main/resources/assets/unbox/textures/ui/module-viewmodel.png', 'viewmodel.png')
            out.writestr('viewmodel-defaults.properties', defaults)
            out.writestr(mixin, json.dumps(dict(required=True, package='dev.unbox.viewmodel.mixin',compatibilityLevel='JAVA_25',client=['ViewmodelMixin'],injectors={'defaultRequire':1})))
            if loader == 'fabric':
                out.writestr('fabric.mod.json',json.dumps(dict(schemaVersion=1,id='unbox_viewmodel',version='1.0.0',name='Unbox Viewmodel',icon='viewmodel.png',environment='client',mixins=[mixin],depends=dict(minecraft='26.2',java='>=25'))))
            else:
                out.writestr('META-INF/neoforge.mods.toml', f'''modLoader="lowcodefml"
loaderVersion="[1,)"
license="All Rights Reserved"
[[mods]]
modId="unbox_viewmodel"
version="1.0.0"
displayName="Unbox Viewmodel"
logoFile="viewmodel.png"
[[mixins]]
config="{mixin}"
[[dependencies.unbox_viewmodel]]
modId="minecraft"
type="required"
versionRange="[26.2]"
side="CLIENT"
''')
