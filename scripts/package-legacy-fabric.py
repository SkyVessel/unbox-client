"""Bundle the remapped 1.16.5 client and its separate macOS FPS window fix."""
import json
from pathlib import Path
from shutil import copyfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

root = Path(__file__).resolve().parents[1]
resources = root / "src-tauri/resources"
client = root / "client-mod/legacy-fabric/build/libs/unbox-client-1.16.5-1.0.jar"
copyfile(client, resources / "unbox-client-1.16.5-beta.jar")
with ZipFile(client) as source, ZipFile(resources / "unbox-window-1.16.5-fabric.jar", "w") as output:
    for name in sorted(source.namelist()):
        if (name.endswith(("LegacyWindowMixin.class", "refmap.json")) or name=="unbox-legacy.mixins.json"):
            output.writestr(ZipInfo(name), source.read(name), compress_type=ZIP_DEFLATED)
    descriptor = json.loads(source.read("fabric.mod.json"))
    descriptor.update(id="unbox_legacy_window", name="Unbox macOS Window Compatibility")
    descriptor["mixins"] = ["unbox-legacy.mixins.json"]
    del descriptor["entrypoints"], descriptor["depends"]["modmenu"]
    output.writestr(ZipInfo("fabric.mod.json"), json.dumps(descriptor), compress_type=ZIP_DEFLATED)
