"""Compile against Unbox's prepared 26.x vanilla and mixin libraries."""
import argparse
import json
import shutil
import os
import subprocess
import tempfile
from pathlib import Path

mod = Path(__file__).resolve().parent
args = argparse.ArgumentParser()
args.add_argument("cache", type=Path, help="Unbox .cache containing client-26.*.jar and libs/")
args.add_argument("--target", default="26.1", choices=["26.1", "26.1.2", "26.2", "26.3"])
opts = args.parse_args()
cache = opts.cache.resolve()
client = cache / f"client-{opts.target}.jar"
if not client.is_file():
    client = cache / "release-version-ports/runtime" / (opts.target+".jar")
deps = [client, cache / "libs/*", cache / "fabric-loader.jar"]
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["javac", "--release", "25", "-proc:none", "-cp", os.pathsep.join(map(str,deps)),
                    "-d", tmp, *map(str,sorted((mod/"src").rglob("*.java")))], check=True)
    metadata=mod/"resources"
    name="unbox-capes.jar"
    if opts.target=="26.2":
        name="unbox-capes-26.2.jar"
        metadata=Path(tmp)/"metadata"
        shutil.copytree(mod/"resources",metadata)
        fabric=metadata/"fabric.mod.json"
        descriptor=json.loads(fabric.read_text())
        descriptor["depends"]["minecraft"]="26.2"
        fabric.write_text(json.dumps(descriptor,indent=2))
        neo=metadata/"META-INF/neoforge.mods.toml"
        neo.write_text(neo.read_text().replace("[26.1],[26.1.2],[26.3]","[26.2]"))
    out=mod.parent/"service/downloads"/name
    subprocess.run(["jar","--create","--file",str(out),"-C",tmp,"dev",
                    "-C",str(metadata),"."],check=True)
    shutil.copyfile(out,mod.parents[1]/"src-tauri/resources"/name)
