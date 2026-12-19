#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
version=${UNBOX_MINECRAFT_VERSION:-26.3}
python3 scripts/prepare-game-runtime.py "$version" --compile-only
python3 scripts/prepare-version-deps.py "$version" fabric
python3 scripts/prepare-voxlink.py "$version"
rm -rf client-mod/build/classes
mkdir -p client-mod/build/classes src-tauri/resources
sources=$(python3 scripts/prepare-version-sources.py "$version" fabric)
libraries=$(find ".cache/runtime-$version/libraries" -name '*.jar' -print | LC_ALL=C sort | paste -sd ':' -)
javac --release 25 -encoding UTF-8 -proc:none -classpath ".cache/voxlink/classes:.cache/client-${version}.jar:.cache/${version}/freelook.jar:.cache/${version}/e4mc.jar:.cache/${version}/e4mc-deps/*:.cache/${version}/fabric-api/*:$libraries" -d client-mod/build/classes "$sources"/*.java
python3 scripts/package-friend-worlds.py "$version" fabric client-mod/build/classes "src-tauri/resources/unbox-friends-$version-fabric.jar"
cp -R .cache/voxlink/classes/. client-mod/build/classes/
cp -R client-mod/src/main/resources/. client-mod/build/classes/
if [ "$version" = "26.3" ]; then cp -R client-mod/src/26.3/resources/. client-mod/build/classes/; fi
suffix="-$version-beta"
UNBOX_MINECRAFT_VERSION="$version" python3 -c 'import os,json,pathlib; p=pathlib.Path("client-mod/build/classes/fabric.mod.json"); v=json.loads(p.read_text()); v["depends"]["minecraft"]=os.environ["UNBOX_MINECRAFT_VERSION"]; p.write_text(json.dumps(v))'
jar --create --file "src-tauri/resources/unbox-client${suffix}.jar" -C client-mod/build/classes .
echo "Built src-tauri/resources/unbox-client${suffix}.jar"
