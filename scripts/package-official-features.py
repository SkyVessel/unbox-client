"""Add launcher selection support to the existing, version-matched client engines."""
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
mixins = ["OfficialSettingsMixin", "OfficialCatalogMixin", "OfficialHudMixin"]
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
    helper = source / "OfficialFeatures.java"
    base = resources / "unbox-client-1.20.1-beta.jar"
    run("javac", "--release", 8, "-d", out, helper)
    run("javac", "--release", 17, "-proc:none", "-cp", os.pathsep.join(map(str, (args.mixin, base, out))),
        "-d", out, *[source / (name + ".java") for name in mixins + ["OfficialPvpCatalogMixin"]])
    modern = sorted(p for p in resources.glob("unbox-client*.jar")
                    if (p.name in manifest["syncPreview"] or p.name in manifest["beta"]) and "1.16.5" not in p.name)
    indexes = {}
    rows = subprocess.check_output(["java", root/"scripts/OfficialCatalogIndex.java", *modern], text=True)
    for row in rows.splitlines():
        jar, *features = row.split("\t")
        indexes[jar] = dict(feature.split("=", 1) for feature in features)

    for jar in modern:
        with ZipFile(jar) as z:
            include = list(mixins)
            if "dev/unbox/client/PvpModules.class" in z.namelist():
                include.append("OfficialPvpCatalogMixin")
            cfg = json.loads(z.read(config))
            cfg["client"] = [m for m in cfg["client"] if m not in include] + include
        changes = {config: json.dumps(cfg, separators=(",", ":")).encode()}
        if jar.name in manifest["syncPreview"]:
            for suffix in [".png", ".png.mcmeta"]:
                path = "assets/unbox/textures/ui/"
                changes[path+"viewmodel"+suffix] = (root/"client-mod/src/main/resources"/path/("module-viewmodel"+suffix)).read_bytes()
        for name in ["OfficialFeatures"] + ["mixin/" + n for n in include]:
            name = "dev/unbox/client/" + name + ".class"
            changes[name] = (out/name).read_bytes()
        overlay(jar, changes)

    # Preserve the existing legacy artwork and variant-specific classes.
    legacy = resources / "unbox-client-1.16.5-beta.jar"
    with ZipFile(root/"client-mod/legacy-fabric/build/libs/unbox-client-1.16.5-1.0.jar") as z:
        changes = {n: z.read(n) for n in z.namelist() if n.endswith(".class") and
                   ("/LegacyMods" in n or n.endswith("/OfficialFeatures.class"))}
    assert "dev/unbox/client/OfficialFeatures.class" in changes
    overlay(legacy, changes)
    indexes[legacy.name] = {"fps":"FPS", "coordinates":"Coordinates"}

    forge = args.forge_work
    cp = os.pathsep.join(map(str, [forge/"minecraft-forge-named.jar", forge/"unpvp-named.jar", *sorted((forge/"libraries").rglob("*.jar"))]))
    legacy_out = out/"forge"
    run("javac", "--release", 8, "-proc:none", "-cp", cp, "-d", legacy_out, helper,
        root/"client-mod/src/unpvp/java/dev/unbox/unpvp/UiState.java")
    run("jar", "cf", out/"named.jar", "-C", legacy_out, ".")
    run("java", "-cp", str(forge/"specialsource.jar")+os.pathsep+cp, "net.md_5.specialsource.SpecialSource",
        "-i", out/"named.jar", "-o", out/"mapped.jar", "-m", forge/"named-srg.srg", "--live", "-q")
    legacy = resources/"unpvp-forge-1.8.9.jar"
    with ZipFile(out/"mapped.jar") as z:
        overlay(legacy, {n:z.read(n) for n in z.namelist() if n.endswith(".class")})
    with ZipFile(legacy) as z:
        indexes[legacy.name] = {m["id"]:m["title"] for m in json.loads(z.read("assets/unbox/ui/catalog.json"))}
    for jar in indexes:
        group = "syncPreview" if jar in manifest["syncPreview"] else "beta"
        manifest[group][jar] = hashlib.sha256((resources/jar).read_bytes()).hexdigest()
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    # Most engines share exactly the same catalogue.
    catalogs = []
    engines = {}
    for name, entries in indexes.items():
        entries.pop("performance", None)  # A settings page, not an independent feature.
        if entries not in catalogs:
            catalogs.append(entries)
        engines[name] = catalogs.index(entries)
    (resources/"official-feature-index.json").write_text(json.dumps({"engines":engines,"catalogs":catalogs}, indent=2)+"\n")
