"""Update the multiplayer browser on distributed clients, preserving their login gates."""
import argparse
import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
resources = root / "src-tauri/resources"
source = root / "client-mod/src/main/java/dev/unbox/client"
config = "unbox.mixins.json"
parser = argparse.ArgumentParser()
parser.add_argument("--mixin", type=Path, required=True)
parser.add_argument("--forge-work", type=Path, required=True, help="Prepared scripts/build-unpvp.py workspace")
args = parser.parse_args()
manifest_path = resources / "beta-release-integrity.json"
manifest = json.loads(manifest_path.read_text())


def run(*cmd):
    subprocess.run(list(map(str, cmd)), check=True)


def overlay(target, changes):
    tmp = target.with_suffix(".tmp")
    with ZipFile(target) as old, ZipFile(tmp, "w") as new:
        for entry in old.infolist():
            if entry.filename not in changes:
                new.writestr(entry, old.read(entry))
        for name, data in sorted(changes.items()):
            new.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
    tmp.replace(target)



with tempfile.TemporaryDirectory() as tmp:
    out = Path(tmp)
    name = "OfflineServerBrowserMixin"
    run("javac", "--release", 17, "-proc:none", "-cp", args.mixin, "-d", out, source / (name+".java"))
    for group in ("beta", "syncPreview"):
        for filename in manifest[group]:
            jar = resources/filename
            with ZipFile(jar) as z:
                if "dev/unbox/client/MultiplayerHubScreen.class" not in z.namelist():
                    continue
                cfg = json.loads(z.read(config))
                assert {"PrivateConnectionGateMixin","CorelessConnectMixin"}.intersection(cfg["client"]), filename
                if name not in cfg["client"]:
                    cfg["client"].append(name)
            path = "dev/unbox/client/mixin/"+name+".class"
            overlay(jar, {config: json.dumps(cfg,separators=(",",":")).encode(), path:(out/path).read_bytes()})
            manifest[group][filename] = hashlib.sha256(jar.read_bytes()).hexdigest()
    forge = args.forge_work
    cp = os.pathsep.join(map(str, [forge/"minecraft-forge-named.jar", forge/"unpvp-named.jar",resources/"unpvp-forge-1.8.9.jar", *sorted((forge/"libraries").rglob("*.jar"))]))
    legacy_out = out/"forge"
    run("javac", "--release", 8, "-proc:none", "-cp", cp, "-d", legacy_out,
        root/"client-mod/src/unpvp/java/dev/unbox/unpvp/MultiplayerScreen.java")
    run("jar", "cf", out/"named.jar", "-C", legacy_out, ".")
    run("java", "-cp", str(forge/"specialsource.jar")+os.pathsep+cp, "net.md_5.specialsource.SpecialSource",
        "-i", out/"named.jar", "-o", out/"mapped.jar", "-m", forge/"named-srg.srg", "--live", "-q")
    legacy = resources/"unpvp-forge-1.8.9.jar"
    with ZipFile(out/"mapped.jar") as z:
        overlay(legacy, {n:z.read(n) for n in z.namelist() if n.endswith(".class")})
    manifest["beta"][legacy.name] = hashlib.sha256(legacy.read_bytes()).hexdigest()
    manifest_path.write_text(json.dumps(manifest,indent=2)+"\n")
