#!/usr/bin/env python3
"""Build a menu-only Forge fixture, using the already prepared 1.8.9 toolchain."""
from pathlib import Path
import json,os,subprocess,zipfile
ROOT=Path(__file__).resolve().parents[1]
build=ROOT/'.cache/unpvp-build';out=ROOT/'.cache/mod-library-fixture-189';classes=out/'classes';classes.mkdir(parents=True,exist_ok=True)
named=build/'minecraft-forge-named.jar';special=build/'specialsource.jar';mapping=build/'named-srg.srg'
if not all(p.is_file() for p in [named,special,mapping]):raise SystemExit('Run scripts/build-unpvp.py first')
cp=os.pathsep.join(map(str,[named,*sorted((build/'libraries').rglob('*.jar'))]))
subprocess.run(['javac','--release','8','-cp',cp,'-d',str(classes),str(ROOT/'tests/fixtures/mod-library-189/LibraryFixture.java')],check=True)
(classes/'mcmod.info').write_text(json.dumps([dict(modid='unbox_library_fixture',name='Library fixture',version='1',mcversion='1.8.9',description='A user-added mod with Forge configuration and a real save callback.',logoFile='logo.png')]))
(classes/'logo.png').write_bytes((ROOT/'client-mod/src/main/resources/assets/unbox/textures/ui/mods.png').read_bytes())
with zipfile.ZipFile(out/'fixture-named.jar','w',zipfile.ZIP_DEFLATED) as z:
 for p in classes.rglob('*'):
  if p.is_file():z.write(p,p.relative_to(classes))
(out/'mods').mkdir(exist_ok=True)
subprocess.run(['java','-cp',str(special)+os.pathsep+cp,'net.md_5.specialsource.SpecialSource','-i',str(out/'fixture-named.jar'),'-o',str(out/'mods/fixture.jar'),'-m',str(mapping),'--live','-q'],check=True)
print(out/'mods/fixture.jar')
