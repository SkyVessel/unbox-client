"""Package the FPS-only multiplayer entry point from target-mapped client classes."""
import argparse
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

parser = argparse.ArgumentParser()
parser.add_argument("version")
parser.add_argument("loader", choices=("fabric", "neoforge"))
parser.add_argument("classes", type=Path, help="Compiled directory or a remapped Fabric JAR")
parser.add_argument("output", type=Path)
args = parser.parse_args()
names = ("dev/unbox/client/FpsFriendWorlds.class", "dev/unbox/client/mixin/FpsFriendTabMixin.class")
config = {"required": True, "minVersion": "0.8", "package": "dev.unbox.client.mixin",
          "client": ["FpsFriendTabMixin"], "injectors": {"defaultRequire": 1}}
with ZipFile(args.output, "w", ZIP_DEFLATED) as dest:
    dest.write(Path(__file__).resolve().parents[1] / 'LICENSE', 'META-INF/LICENSE-Unbox.txt')
    if args.classes.is_dir():
        for name in names:
            dest.write(args.classes / name, name)
    else:
        with ZipFile(args.classes) as source:
            for name in names:
                dest.writestr(name, source.read(name))
            refmap = "unbox.refmap.json"
            original = json.loads(source.read(refmap))
            mixin = "dev/unbox/client/mixin/FpsFriendTabMixin"
            config["refmap"] = "unbox-friends.refmap.json"
            keep = lambda values: {k: v for k, v in values.items() if k == mixin}
            mapping = {"mappings": keep(original["mappings"]),
                       "data": {k: keep(v) for k, v in original.get("data", {}).items()}}
            if not mapping["mappings"]:
                raise ValueError("Missing multiplayer mixin mapping")
            dest.writestr(config["refmap"], json.dumps(mapping))
    dest.writestr("unbox-friends.mixins.json", json.dumps(config))
    if args.loader == "neoforge" and args.version == "1.20.1":
        dest.writestr("META-INF/MANIFEST.MF", "Manifest-Version: 1.0\r\nMixinConfigs: unbox-friends.mixins.json\r\n\r\n")
        dest.writestr("META-INF/mods.toml", 'modLoader="lowcodefml"\nloaderVersion="[47,)"\nlicense="GPL-3.0-only"\n[[mods]]\nmodId="unbox_friend_worlds"\nversion="1.0.0"\ndisplayName="Unbox Friend Worlds"\n')
    elif args.loader == "fabric":
        dest.writestr("fabric.mod.json", json.dumps({"schemaVersion": 1, "id": "unbox_friend_worlds", "license": "GPL-3.0-only",
            "version": "1.0.0", "name": "Unbox Friend Worlds", "environment": "client",
            "mixins": ["unbox-friends.mixins.json"], "depends": {"minecraft": args.version}}))
    else:
        dest.writestr("META-INF/neoforge.mods.toml", f'''modLoader="lowcodefml"
loaderVersion="[1,)"
license="GPL-3.0-only"
[[mods]]
modId="unbox_friend_worlds"
version="1.0.0"
displayName="Unbox Friend Worlds"
[[mixins]]
config="unbox-friends.mixins.json"
[[dependencies.unbox_friend_worlds]]
modId="minecraft"
type="required"
versionRange="[{args.version}]"
side="CLIENT"
''')
