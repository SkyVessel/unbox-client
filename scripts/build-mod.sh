#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
version=${UNBOX_MINECRAFT_VERSION:-26.1}
python3 scripts/prepare-sharing.py
python3 scripts/prepare-voxlink.py
rm -rf client-mod/build/classes
mkdir -p client-mod/build/classes src-tauri/resources
if [ "$version" = "26.3" ]; then
    python3 scripts/prepare-version-deps.py "$version" fabric
    sources=$(python3 scripts/prepare-version-sources.py "$version" fabric)
    libraries=$(find .cache/runtime-26.3/libraries -name '*.jar' -print | paste -sd ':' -)
    javac --release 25 -proc:none -classpath ".cache/voxlink/classes:.cache/client-${version}.jar:.cache/fabric-loader.jar:.cache/26.3/freelook.jar:.cache/26.3/e4mc.jar:.cache/26.3/e4mc-deps/*:.cache/26.3/fabric-api/*:$libraries" -d client-mod/build/classes "$sources"/*.java
else
    sources=$(python3 scripts/prepare-version-sources.py "$version" fabric)
    javac --release 25 -proc:none -classpath ".cache/voxlink/classes:.cache/client-${version}.jar:.cache/fabric-loader.jar:.cache/freelook.jar:.cache/e4mc.jar:.cache/e4mc-deps/*:.cache/libs/*:.cache/fabric-api/*" -d client-mod/build/classes "$sources"/*.java
fi
python3 scripts/package-friend-worlds.py "$version" fabric client-mod/build/classes "src-tauri/resources/unbox-friends-$version-fabric.jar"
cp -R .cache/voxlink/classes/. client-mod/build/classes/
cp -R client-mod/src/main/resources/. client-mod/build/classes/
if [ "$version" = "26.3" ]; then cp -R client-mod/src/26.3/resources/. client-mod/build/classes/; fi
suffix="-$version-beta"
UNBOX_MINECRAFT_VERSION="$version" python3 -c 'import os,json,pathlib; p=pathlib.Path("client-mod/build/classes/fabric.mod.json"); v=json.loads(p.read_text()); v["depends"]["minecraft"]=os.environ["UNBOX_MINECRAFT_VERSION"]; p.write_text(json.dumps(v))'
jar --create --file "src-tauri/resources/unbox-client${suffix}.jar" -C client-mod/build/classes .
echo "Built src-tauri/resources/unbox-client${suffix}.jar"
