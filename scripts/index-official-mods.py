"""Index names and hard dependencies from the pinned JARs for the pre-launch mod list.

Pass a JSON object mapping each pinned SHA-1 to its local JAR path.
"""
import hashlib
import json
from pathlib import Path
import sys
import tomllib
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
out = {}
for digest, filename in json.loads(Path(sys.argv[1]).read_text()).items():
    path = Path(filename)
    assert hashlib.sha1(path.read_bytes()).hexdigest() == digest, path
    requires = set()
    name, mod_id = '', ''
    with ZipFile(path) as jar:
        for descriptor in ['META-INF/neoforge.mods.toml', 'META-INF/mods.toml']:
            if descriptor not in jar.namelist():
                continue
            meta = tomllib.loads(jar.read(descriptor).decode('utf-8-sig'))
            first = meta['mods'][0]
            name, mod_id = first.get('displayName', ''), first['modId']
            for edges in meta.get('dependencies', {}).values():
                for edge in edges:
                    if edge.get('type', 'required') == 'required' and edge.get('mandatory', True) and edge.get('side') != 'SERVER':
                        requires.add(edge['modId'])
        if 'fabric.mod.json' in jar.namelist():
            meta = json.loads(jar.read('fabric.mod.json').decode('utf-8-sig'), strict=False)
            name, mod_id = meta.get('name', ''), meta['id']
            requires.update(meta.get('depends', {}))
        elif 'mcmod.info' in jar.namelist():
            meta = json.loads(jar.read('mcmod.info').decode('utf-8-sig', errors='replace'), strict=False)
            mods = meta if isinstance(meta, list) else meta.get('modList', [])
            if mods:
                name, mod_id = mods[0].get('name',''), mods[0].get('modid','')
    out[digest] = {'title': name, 'id': mod_id, 'requires': sorted(requires)}
ids = {v['id'] for v in out.values()} | {'fabric', 'fabric-api'}
for item in out.values():
    item['requires'] = sorted(ids.intersection(item['requires']))
(root/'src-tauri/resources/official-mod-index.json').write_text(
    '{\n' + ',\n'.join('  '+json.dumps(key)+': '+json.dumps(value, ensure_ascii=False) for key,value in sorted(out.items()))+'\n}\n')
